// Real NSIS rehearsal: install into a throwaway folder, boot the installed
// app with a throwaway profile, then uninstall. This deliberately refuses to
// run on a machine that already has Casebook installed, and needs
// CASEBOOK_INSTALL_REHEARSAL=1 so it can never be triggered by a test sweep.
//
// Run it in a disposable Windows VM ideally; the host guard is a safety net,
// not a sandbox.
//
//   CASEBOOK_INSTALL_REHEARSAL=1 npm run rehearse:installer

import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const installer = path.join(root, 'release', 'Casebook Setup 1.0.0.exe')
const installed = path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Casebook')
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'casebook-install-'))
const profile = path.join(tempDir, 'profile')
const target = path.join(tempDir, 'app')
const PORT = 9239
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const results = []

function check(name, ok, detail = '') {
  results.push({ name, ok })
  console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (detail ? ' — ' + detail : ''))
}

let app = null
let ws = null

try {
  if (process.env.CASEBOOK_INSTALL_REHEARSAL !== '1') {
    throw new Error('set CASEBOOK_INSTALL_REHEARSAL=1 to install into a disposable VM')
  }
  if (process.platform !== 'win32') throw new Error('the installer is Windows-only')
  check('the installer exists', fs.existsSync(installer), installer)
  if (!fs.existsSync(installer)) throw new Error('build the installer first')
  check('no existing per-user install to disturb', !fs.existsSync(installed), installed)
  if (fs.existsSync(installed)) throw new Error('Casebook is already installed; use a clean VM')
  fs.mkdirSync(target, { recursive: true })
  fs.mkdirSync(profile, { recursive: true })

  // NSIS wants /D= last, with no quotes around it.
  const install = spawnSync(installer, ['/S', `/D=${target}`], {
    timeout: 180000,
    windowsHide: true
  })
  check('the installer exits cleanly', install.status === 0, 'exit ' + install.status)
  const exe = path.join(target, 'Casebook.exe')
  check('the installed app is on disk', fs.existsSync(exe), exe)
  check('the installed payload is an archive', fs.existsSync(path.join(target, 'resources', 'app.asar')))

  if (fs.existsSync(exe)) {
    app = spawn(exe, [`--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`], {
      cwd: target,
      env: { ...process.env },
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
    check('the installed app opens a window', Boolean(page), output.slice(-300))
    if (page) {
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
      const evaluate = async (expression) => {
        const reply = await send('Runtime.evaluate', {
          expression, awaitPromise: true, returnByValue: true
        })
        return reply.result?.value
      }
      let rendered = false
      for (let i = 0; i < 75 && !rendered; i += 1) {
        try { rendered = await evaluate('!!document.querySelector(".desk")') } catch (error) { /* booting */ }
        if (!rendered) await sleep(200)
      }
      check('the installed renderer paints the desk', rendered)
      try { ws.close() } catch (error) { /* already closed */ }
      ws = null
      app.kill()
      await sleep(800)
      spawn('taskkill', ['/PID', String(app.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true })
      await sleep(800)
    }
  }

  const uninstaller = path.join(target, 'Uninstall Casebook.exe')
  check('the uninstaller was created', fs.existsSync(uninstaller), uninstaller)
  if (fs.existsSync(uninstaller)) {
    const removal = spawnSync(uninstaller, ['/S'], { timeout: 120000, windowsHide: true })
    check('the uninstaller exits cleanly', removal.status === 0, 'exit ' + removal.status)
    for (let i = 0; i < 20 && fs.existsSync(exe); i += 1) await sleep(500)
    check('the installed app was removed', !fs.existsSync(exe), exe)
  }

  const failures = results.filter((item) => !item.ok)
  console.log('\n' + (results.length - failures.length) + '/' + results.length + ' checks passed')
  if (failures.length) process.exitCode = 1
} catch (error) {
  console.error('REHEARSAL ERROR', error?.message || error)
  process.exitCode = 1
} finally {
  try { ws?.close() } catch (error) { /* already closed */ }
  if (app && app.exitCode === null) {
    app.kill()
    await sleep(500)
  }
  await sleep(500)
  try {
    fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 250 })
  } catch (error) {
    console.log('Could not remove ' + tempDir + ': ' + error.message)
  }
}
