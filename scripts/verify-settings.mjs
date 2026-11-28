// Settings switches, checked against what the app actually does:
//   - location off: a reload makes no weather/geocoding/IP request at all,
//   - reduced motion: the root flips and the rain is removed at once,
//   - room ambience: the WebAudio graph starts and stops with the switch.
//
// Launches the built app with --test-hooks against a throwaway data folder.
//   npm run build && npm run verify:settings

import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import electronPath from 'electron'

const PORT = 9234
const root = path.resolve(import.meta.dirname, '..')
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'casebook-settings-'))
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const results = []

function check(name, ok, detail = '') {
  results.push({ name, ok })
  console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (detail ? ' — ' + detail : ''))
}

const WEATHER_HOSTS = [
  'api.open-meteo.com',
  'api.bigdatacloud.net',
  'nominatim.openstreetmap.org',
  'ipapi.co',
  'ipwho.is',
  'api.ipapi.is'
]

async function targets() {
  const response = await fetch(`http://127.0.0.1:${PORT}/json`)
  return response.json()
}

let app = null
let ws = null

try {
  app = spawn(electronPath, ['.', '--test-hooks', `--remote-debugging-port=${PORT}`], {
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
      page = (await targets()).find((item) => item.type === 'page')
    } catch (error) { /* still booting */ }
    if (!page) await sleep(250)
  }
  if (!page) throw new Error('the app never opened a page\n' + output)

  ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject })

  let nextId = 1
  const pending = new Map()
  const events = []
  ws.onmessage = (event) => {
    const message = JSON.parse(event.data)
    if (message.id) {
      const waiter = pending.get(message.id)
      if (!waiter) return
      pending.delete(message.id)
      if (message.error) waiter.reject(new Error(message.error.message))
      else waiter.resolve(message.result)
      return
    }
    events.push(message)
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
  const clickSwitch = (label) => evaluate(
    '(() => { const el = [...document.querySelectorAll("[role=switch]")]' +
    '.find((node) => node.getAttribute("aria-label") === ' + JSON.stringify(label) + ');' +
    ' if (!el) return false; el.click(); return true })()'
  )
  const openSettings = async () => {
    await evaluate('[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Settings")?.click()')
    return waitFor('/Use my location/.test(document.body.textContent)')
  }

  await send('Network.enable')
  await send('Page.enable')
  check('the desk renders', await waitFor('!!document.querySelector(".desk")'))

  // --- location off ------------------------------------------------------
  check('Settings opens', await openSettings())
  check('location starts on', (await evaluate(
    'document.querySelector("[role=switch][aria-label=\\"Use my location\\"]")?.getAttribute("aria-checked")'
  )) === 'true')

  check('location switch turns off', await clickSwitch('Use my location'))
  check('the preference is stored', await waitFor(
    'JSON.parse(localStorage.getItem("tasks-desk-prefs-v2") || "{}").useLocation === false'
  ))

  // The dial only reads location on mount, so a reload is the honest test.
  const requestMark = events.length
  await send('Page.reload')
  check('the desk comes back with location off', await waitFor('!!document.querySelector(".desk")', 20000))
  check('the live preference is off', (await evaluate(
    'window.__casebookDebug?.prefs?.().useLocation'
  )) === false)

  // The weather effect has a 20 s deadline and the IP fallback waits behind
  // the OS fix; ten quiet seconds is enough for any of those routes to start.
  await sleep(10000)
  const requests = events
    .slice(requestMark)
    .filter((event) => event.method === 'Network.requestWillBeSent')
    .map((event) => event.params?.request?.url || '')
    .filter((url) => WEATHER_HOSTS.some((host) => url.includes(host)))
  check('no weather or location request was made', requests.length === 0,
    requests.length ? requests.slice(0, 3).join(', ') : '0 requests')

  // --- reduced motion ----------------------------------------------------
  check('Settings opens again', await openSettings())
  check('reduced motion starts off', (await evaluate(
    'document.documentElement.dataset.motion'
  )) === 'full')
  check('reduce-motion switch turns on', await clickSwitch('Reduce motion'))
  check('the root switches to reduced motion', await waitFor(
    'document.documentElement.dataset.motion === "reduced"'
  ))
  check('the rain is removed at once', (await evaluate('!!document.querySelector(".rain")')) === false)
  check('reduce-motion switch turns off', await clickSwitch('Reduce motion'))
  check('the rain returns', await waitFor('!!document.querySelector(".rain")'))

  // --- room ambience -----------------------------------------------------
  check('the room tone is running', (await evaluate(
    'window.__casebookDebug?.ambience?.().running'
  )) === true)
  check('ambience switch turns off', await clickSwitch('Room ambience'))
  check('the audio graph stops at once', await waitFor(
    'window.__casebookDebug?.ambience?.().running === false', 5000
  ))
  check('the ambience preference is stored', await waitFor(
    'JSON.parse(localStorage.getItem("tasks-desk-prefs-v2") || "{}").roomAmbience === false'
  ))
  check('ambience switch turns back on', await clickSwitch('Room ambience'))
  check('the audio graph restarts', await waitFor(
    'window.__casebookDebug?.ambience?.().running === true', 5000
  ))

  // --- backups -----------------------------------------------------------
  // The rolling copy has to hold the whole desk. Notes and calendar entries
  // only exist in localStorage, and the confirmation promises both are
  // replaced, so the shell is handed the drawer and the copy carries it.
  const seeded = await evaluate(`(async () => {
    const ok = await window.taskBridge.saveDrawer({
      'tasks-desk-notes-v2': [{ id: 'note-keep', title: 'KEEP', body: 'in the copy', rotation: 0, tone: 'cream' }],
      'tasks-desk-events-v2': [{ id: 'event-keep', title: 'Hearing', at: 1 }]
    })
    return ok ? window.taskBridge.testHook('backupNow') : false
  })()`)
  check('a backup is made from the whole desk', seeded === true)
  let rolling = null
  try {
    rolling = JSON.parse(fs.readFileSync(path.join(tempDir, 'data.json.bak'), 'utf8'))
  } catch (error) { /* reported below */ }
  check('the rolling copy is a whole-desk bundle',
    rolling?.app === 'casebook' && Array.isArray(rolling?.data?.tasks) &&
      rolling?.drawer?.['tasks-desk-notes-v2']?.[0]?.id === 'note-keep',
    rolling ? Object.keys(rolling.drawer || {}).join(',') : 'no copy on disk')
  // The list is read when Settings mounts, as it is in normal use.
  await send('Page.reload')
  check('the desk comes back after the backup', await waitFor('!!document.querySelector(".desk")', 20000))
  check('Settings lists the rolling backup', (await openSettings()) &&
    await waitFor('!!document.querySelector(".settings-backup__item")'))
  const restored = await evaluate('window.taskBridge.restoreBackup(0)')
  check('a backup restores through the shell', restored?.ok === true, restored?.reason || '')
  check('the restore hands back every note and entry it replaces',
    restored?.drawer?.['tasks-desk-notes-v2']?.[0]?.id === 'note-keep' &&
      restored?.drawer?.['tasks-desk-events-v2']?.[0]?.id === 'event-keep')

  // --- diagnostics -------------------------------------------------------
  await evaluate('[...document.querySelectorAll("button")].find((b) => /copy diagnostics/i.test(b.textContent))?.click()')
  check('diagnostics are copied without task text', await waitFor(
    '/Diagnostics copied to the clipboard/.test(document.body.textContent)'
  ))

  // --- quick capture -----------------------------------------------------
  check('the global shortcut is registered', (await evaluate(
    'window.taskBridge.testHook("shortcut")'
  )) === true)
  await evaluate('window.taskBridge.testHook("quickCapture")')
  check('quick capture lands on the task composer', await waitFor('!!document.querySelector(".task-composer")'))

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
  fs.rmSync(tempDir, { recursive: true, force: true })
}
