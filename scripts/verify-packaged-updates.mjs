// Restart-and-install against the packaged app, with the feed baked into
// app.asar at build time and a harmless stub installer.
//
//   CASEBOOK_UPDATE_URL=http://127.0.0.1:9455/ npm run dist:win
//   npm run verify:packaged-updates
//
// The packaged app intentionally ignores CASEBOOK_USER_DATA. Electron does
// honour --user-data-dir for app.getPath('userData'), so this run gives the
// package a throwaway profile and never touches the real desk.

import { spawn } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { buildStub } from './update-stub.mjs'

const FEED = 'http://127.0.0.1:9455/'
const PORT = 9455
const CDP_PORT = 9237
const root = path.resolve(import.meta.dirname, '..')
const exe = path.join(root, 'release', 'win-unpacked', 'Casebook.exe')
const configFile = path.join(root, 'dist', 'update-config.json')
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'casebook-packaged-update-'))
const profile = path.join(tempDir, 'profile')
const stubLog = path.join(tempDir, 'installed.log')
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const results = []

function check(name, ok, detail = '') {
  results.push({ name, ok })
  console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (detail ? ' — ' + detail : ''))
}

const stubExe = buildStub(tempDir)
const payload = fs.readFileSync(stubExe)
const sha256 = crypto.createHash('sha256').update(payload).digest('hex')
const installerName = 'Casebook-Test-9.9.9.exe'
let bakedChannel = 'stable'
const manifest = { version: '9.9.9', file: installerName, sha256, size: payload.length, notes: 'Packaged stub release' }

let manifestRequests = 0
let downloads = 0
const server = http.createServer((request, response) => {
  if (request.url === '/latest.json') {
    manifestRequests += 1
    response.writeHead(200, { 'content-type': 'application/json' })
    response.end(JSON.stringify(manifest))
    return
  }
  if (request.url === '/' + installerName) {
    downloads += 1
    response.writeHead(200, { 'content-type': 'application/octet-stream' })
    response.end(payload)
    return
  }
  response.writeHead(404)
  response.end('not found')
})

let app = null
let ws = null

try {
  check('the packaged app exists', fs.existsSync(exe), exe)
  if (!fs.existsSync(exe)) throw new Error('build the packaged app first')

  const config = JSON.parse(fs.readFileSync(configFile, 'utf8'))
  const baked = config.url
  bakedChannel = config.channel || 'stable'
  manifest.channel = bakedChannel
  check('the release config baked the stub feed', baked === FEED, baked || '(empty)')
  check('the release config named its channel', Boolean(bakedChannel), bakedChannel)
  if (baked !== FEED) throw new Error('rebuild with CASEBOOK_UPDATE_URL=' + FEED)

  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(PORT, '127.0.0.1', resolve)
  })
  fs.mkdirSync(profile, { recursive: true })

  const env = {
    ...process.env,
    CASEBOOK_STUB_LOG: stubLog
  }
  delete env.CASEBOOK_UPDATE_URL
  delete env.CASEBOOK_USER_DATA

  app = spawn(exe, [`--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${profile}`], {
    cwd: path.dirname(exe),
    env,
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
      const response = await fetch(`http://127.0.0.1:${CDP_PORT}/json`)
      page = (await response.json()).find((item) => item.type === 'page')
    } catch (error) { /* still booting */ }
    if (!page) await sleep(250)
  }
  if (!page) throw new Error('the packaged app never opened a page\n' + output)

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
      expression, awaitPromise: true, returnByValue: true, userGesture: true
    })
    if (reply.exceptionDetails) throw new Error(reply.exceptionDetails.text)
    return reply.result?.value
  }
  const waitFor = async (expression, timeout = 15000) => {
    const end = Date.now() + timeout
    while (Date.now() < end) {
      try { if (await evaluate(expression)) return true } catch (error) { /* navigating */ }
      await sleep(200)
    }
    return false
  }

  check('the packaged desk renders', await waitFor('!!document.querySelector(".desk")'))
  await evaluate('[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Settings")?.click()')
  check('Settings opens in the packaged app', await waitFor('/Check for updates/.test(document.body.textContent)'))

  const status = await evaluate('window.taskBridge.updatesStatus()')
  check('the packaged updater read the baked feed', status?.feed === FEED, status?.feed || '(none)')
  check('the packaged updater is configured', status?.state !== 'unconfigured', status?.state || '')

  await evaluate('[...document.querySelectorAll("button")].find((b) => /check for updates/i.test(b.textContent))?.click()')
  let ready = null
  for (let i = 0; i < 60; i += 1) {
    ready = await evaluate('window.taskBridge.updatesStatus()')
    if (ready?.state === 'ready' || ready?.state === 'error') break
    await sleep(250)
  }
  check('the stub feed answered the packaged app', manifestRequests > 0, String(manifestRequests))
  check('the packaged download is ready', ready?.state === 'ready',
    ready ? ready.state + (ready.error ? ': ' + ready.error : '') : 'no status')
  check('the packaged app kept the release notes', ready?.notes === 'Packaged stub release', ready?.notes || '')
  check('the installer landed under the isolated profile',
    Boolean(ready?.installerPath) &&
      path.resolve(ready.installerPath).startsWith(path.resolve(profile) + path.sep),
    ready?.installerPath || '')
  check('the packaged download matches the stub hash',
    Boolean(ready?.installerPath) && fs.existsSync(ready.installerPath) &&
      crypto.createHash('sha256').update(fs.readFileSync(ready.installerPath)).digest('hex') === sha256,
    String(downloads) + ' download(s)')

  check('the packaged desk offers the restart', await waitFor('/Restart and install/.test(document.body.textContent)'))
  fs.rmSync(stubLog, { force: true })
  await Promise.race([
    evaluate('[...document.querySelectorAll("button")].find((b) => /restart and install/i.test(b.textContent))?.click()')
      .catch(() => null),
    sleep(3000)
  ])

  let logText = ''
  const logDeadline = Date.now() + 20000
  while (Date.now() < logDeadline && !logText) {
    try { logText = fs.readFileSync(stubLog, 'utf8') } catch (error) { /* not yet */ }
    if (!logText) await sleep(250)
  }
  check('the packaged app launched the stub installer', Boolean(logText), logText.trim())
  check('the packaged app used the silent upgrade flags',
    /^args=\/S --updated$/m.test(logText), logText.trim())

  let exited = false
  const exitDeadline = Date.now() + 15000
  while (Date.now() < exitDeadline) {
    if (app.exitCode !== null) { exited = true; break }
    await sleep(250)
  }
  check('the packaged app quit for the installer', exited, 'exitCode=' + app.exitCode)
  check('the packaged app exited cleanly', app.exitCode === 0, 'exitCode=' + app.exitCode)

  const snapshotRoot = path.join(profile, 'Casebook', 'pre-update')
  let snapshots = []
  try { snapshots = fs.readdirSync(snapshotRoot) } catch (error) { /* reported below */ }
  check('the packaged app snapshotted its desk first', snapshots.length > 0, snapshotRoot)

  const packagedLog = path.join(profile, 'Casebook', 'casebook.log')
  let updateLines = ''
  try {
    updateLines = fs.readFileSync(packagedLog, 'utf8').split('\n')
      .filter((line) => /\[update\]/.test(line)).join('\n')
  } catch (error) { /* reported below */ }
  check('the packaged shell logged the update pipeline',
    /checking/.test(updateLines) && /downloaded 9\.9\.9/.test(updateLines), updateLines.trim())

  const failures = results.filter((item) => !item.ok)
  console.log('\n' + (results.length - failures.length) + '/' + results.length + ' checks passed')
  if (failures.length) {
    console.log('failed: ' + failures.map((item) => item.name).join('; '))
    console.log('\n--- app output ---\n' + output)
    process.exitCode = 1
  }
} catch (error) {
  console.error('VERIFY ERROR', error?.message || error)
  process.exitCode = 1
} finally {
  try { ws?.close() } catch (error) { /* already closed */ }
  if (app && app.exitCode === null) {
    app.kill()
    await sleep(600)
    spawn('taskkill', ['/PID', String(app.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true })
    await sleep(1000)
  }
  await new Promise((resolve) => server.close(resolve))
  await sleep(2000)
  try {
    fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 250 })
  } catch (error) {
    console.log('Could not remove ' + tempDir + ': ' + error.message)
  }
}
