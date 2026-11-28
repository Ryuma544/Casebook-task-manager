// Idle cost of the running desk, measured through Chromium's own counters.
// Launch the built app with a throwaway profile, let it settle, then compare
// cumulative task time and heap over ten quiet seconds.
//
//   npm run build && npm run measure:idle

import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import electronPath from 'electron'

const PORT = 9238
const root = path.resolve(import.meta.dirname, '..')
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'casebook-idle-'))
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

let app = null
let ws = null

try {
  app = spawn(electronPath, ['.', `--remote-debugging-port=${PORT}`], {
    cwd: root,
    env: { ...process.env, CASEBOOK_USER_DATA: tempDir },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true
  })
  let output = ''
  app.stdout.on('data', (chunk) => { output += chunk })
  app.stderr.on('data', (chunk) => { output += chunk })

  let page = null
  const deadline = Date.now() + 30000
  while (Date.now() < deadline && !page) {
    try {
      const response = await fetch(`http://127.0.0.1:${PORT}/json`)
      page = (await response.json()).find((item) => item.type === 'page')
    } catch (error) { /* still booting */ }
    if (!page) await sleep(250)
  }
  if (!page) throw new Error('the app never opened a page\n' + output)

  ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject })
  let nextId = 1
  const pending = new Map()
  ws.onmessage = (event) => {
    const message = JSON.parse(event.data)
    const waiter = pending.get(message.id)
    if (!waiter) return
    pending.delete(message.id)
    if (message.error) waiter.reject(new Error(message.error.message))
    else waiter.resolve(message.result)
  }
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = nextId++
    pending.set(id, { resolve, reject })
    ws.send(JSON.stringify({ id, method, params }))
  })

  await send('Performance.enable')
  await sleep(5000) // let the scene, audio and first paint settle
  const read = async () => {
    const metrics = (await send('Performance.getMetrics')).metrics
    const value = (name) => metrics.find((metric) => metric.name === name)?.value || 0
    return {
      at: Date.now(),
      task: value('TaskDuration') * 1000,
      script: value('ScriptDuration') * 1000,
      layout: value('LayoutDuration') * 1000,
      heap: value('JSHeapUsedSize')
    }
  }

  const before = await read()
  await sleep(10000)
  const after = await read()
  const wall = after.at - before.at
  const cpuPercent = ((after.task - before.task) / wall) * 100
  const scriptPercent = ((after.script - before.script) / wall) * 100

  console.log('Idle sample over ' + Math.round(wall / 1000) + 's')
  console.log('Renderer CPU: ' + cpuPercent.toFixed(1) + '% (script ' + scriptPercent.toFixed(1) + '%)')
  console.log('Layout time: ' + (after.layout - before.layout).toFixed(0) + 'ms')
  console.log('JS heap: ' + (after.heap / 1024 / 1024).toFixed(1) + ' MiB')
  console.log('Processes: Electron main + renderer; audio only while ambience is on.')
} catch (error) {
  console.error('MEASURE ERROR', error?.message || error)
  process.exitCode = 1
} finally {
  try { ws?.close() } catch (error) { /* already closed */ }
  if (app) {
    app.kill()
    await sleep(600)
    spawn('taskkill', ['/PID', String(app.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true })
    await sleep(800)
  }
  fs.rmSync(tempDir, { recursive: true, force: true })
}
