// Update mechanism, end to end, against a loopback generic feed:
//   manifest fetched, version compared, installer streamed and SHA-256 checked,
//   status shown in Settings. It deliberately does not press "Restart and
//   install", because that would launch a real installer.
//
//   npm run build && npm run verify:updates

import { spawn } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import electronPath from 'electron'

const PORT = 9235
const root = path.resolve(import.meta.dirname, '..')
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'casebook-update-'))
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const results = []

function check(name, ok, detail = '') {
  results.push({ name, ok })
  console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (detail ? ' — ' + detail : ''))
}

// A tiny stand-in installer: enough bytes to exercise streaming and the hash.
const payload = crypto.randomBytes(96 * 1024)
const sha256 = crypto.createHash('sha256').update(payload).digest('hex')
const installerName = 'Casebook-Test-9.9.9.exe'
const manifest = {
  version: '9.9.9',
  file: installerName,
  sha256,
  size: payload.length,
  notes: 'Local feed fixture'
}

let served = 0
const server = http.createServer((request, response) => {
  if (request.url === '/latest.json') {
    response.writeHead(200, { 'content-type': 'application/json' })
    response.end(JSON.stringify(manifest))
    return
  }
  if (request.url === '/' + installerName) {
    served += 1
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
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const feed = 'http://127.0.0.1:' + server.address().port + '/'
  console.log('Local feed: ' + feed)

  app = spawn(electronPath, ['.', '--test-hooks', `--remote-debugging-port=${PORT}`], {
    cwd: root,
    env: { ...process.env, CASEBOOK_USER_DATA: tempDir, CASEBOOK_UPDATE_URL: feed },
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

  check('the desk renders', await waitFor('!!document.querySelector(".desk")'))
  await evaluate('[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Settings")?.click()')
  check('Settings shows the update block', await waitFor('/Check for updates/.test(document.body.textContent)'))
  check('the running version is named', await waitFor('/Version 1\\.0\\.0/.test(document.body.textContent)'))
  check('the feed is configured, not unavailable',
    (await evaluate('window.taskBridge.updatesStatus()'))?.state !== 'unconfigured')
  check('the feed URL is the loopback one', (await evaluate(
    'window.taskBridge.updatesStatus()'
  ))?.feed === feed)

  // Nothing is clicked here: the automatic check runs 30 seconds after the
  // shell is ready, so reaching `ready` is proof the timer works.
  const started = Date.now()
  let status = null
  while (Date.now() - started < 45000) {
    status = await evaluate('window.taskBridge.updatesStatus()')
    if (status?.state === 'ready' || status?.state === 'error') break
    await sleep(250)
  }
  check('the background check reaches ready', status?.state === 'ready',
    status ? status.state + ' after ' + Math.round((Date.now() - started) / 1000) + 's' +
      (status.error ? ': ' + status.error : '') : 'no status')
  check('the newer version was found', status?.latest === '9.9.9', status?.latest || '')
  check('the installer was fetched once', served === 1, String(served))
  check('progress finished at 100', status?.progress === 100, String(status?.progress))

  const downloaded = status?.installerPath || ''
  const exists = Boolean(downloaded) && fs.existsSync(downloaded)
  check('the installer landed in the updates folder',
    exists && path.dirname(downloaded) === path.join(tempDir, 'updates'), downloaded)

  if (exists) {
    const bytes = fs.readFileSync(downloaded)
    const digest = crypto.createHash('sha256').update(bytes).digest('hex')
    check('the downloaded bytes match the manifest hash',
      bytes.length === payload.length && digest === sha256,
      bytes.length + ' bytes')
  }

  check('the desk offers the restart', await waitFor('/Restart and install/.test(document.body.textContent)'))
  check('the desk names the downloaded version',
    /9\.9\.9/.test(await evaluate('document.body.textContent || ""')))

  // A corrupt feed must be refused, not installed.
  const badManifest = { ...manifest, sha256: 'b'.repeat(64) }
  server.removeAllListeners('request')
  server.on('request', (request, response) => {
    if (request.url === '/latest.json') {
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(JSON.stringify(badManifest))
      return
    }
    served += 1
    response.writeHead(200, { 'content-type': 'application/octet-stream' })
    response.end(payload)
  })
  // The manual button has to work too. By now the updater is idle again, so
  // the bad manifest is read and the hash is rejected.
  await sleep(500)
  await evaluate('[...document.querySelectorAll("button")].find((b) => /check for updates/i.test(b.textContent))?.click()')
  let second = null
  for (let i = 0; i < 40; i += 1) {
    second = await evaluate('window.taskBridge.updatesStatus()')
    if (second?.state === 'error' || second?.state === 'ready') break
    await sleep(250)
  }
  check('the manual check reads the new feed', served >= 2, String(served))
  check('a mismatched hash is refused', second?.state === 'error',
    second ? second.state + ': ' + (second.error || '') : 'no status')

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
  if (app) {
    app.kill()
    await sleep(600)
    spawn('taskkill', ['/PID', String(app.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true })
    await sleep(1000)
  }
  await new Promise((resolve) => server.close(resolve))
  fs.rmSync(tempDir, { recursive: true, force: true })
}
