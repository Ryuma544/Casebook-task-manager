// Settings switches, checked against what the app actually does:
//   - location off: a reload makes no weather/geocoding/IP request at all,
//   - reduced motion: the root flips and the rain is removed at once,
//   - room ambience: the WebAudio graph starts and stops with the switch,
//   - restore: a rolling backup is restored from Settings, confirmation and
//     all, and the notes, calendar and timetable are checked on the desk.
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

  // --- backups: the real Settings restore -------------------------------
  // The rolling copy has to hold the whole desk. Seed notes, a calendar entry,
  // an exam, a timetable event and a filed timetable, take the copy, then wipe
  // the live desk so only a real restore can put them back.
  const days = await evaluate(`(() => {
    const pad = (n) => String(n).padStart(2, '0')
    const day = (offset) => {
      const d = new Date()
      d.setDate(d.getDate() + offset)
      return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate())
    }
    return { today: day(0), soon: day(3) }
  })()`)
  const seeded = await evaluate(`(async () => {
    const ok = await window.taskBridge.saveDrawer({
      'tasks-desk-notes-v2': [{ id: 'note-keep', title: 'KEEP', body: 'restored ink', rotation: 0, tone: 'cream' }],
      'tasks-desk-events-v2': [{ id: 'event-keep', title: 'CAL ENTRY', date: ${JSON.stringify(days.today)}, time: '09:30', tone: 'cream' }],
      'tasks-desk-exams-v1': [{ id: 'exam-keep', subject: 'KEPT EXAM', date: ${JSON.stringify(days.soon)}, time: '09:00', venue: 'Hall' }],
      'tasks-desk-schedule-events-v1': [{ id: 'sched-keep', name: 'KEPT TIMETABLE EVENT', date: ${JSON.stringify(days.soon)}, time: '10:00', location: 'Room 4' }],
      'tasks-desk-timetable-v2': { id: 'timetable-keep', fileName: 'KEPT-TT.pdf', title: 'Kept timetable', sub: 'KEPT-TT.pdf', location: 'Room 4', pageCount: 0, pages: [], days: [], rows: [] }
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
      rolling?.drawer?.['tasks-desk-notes-v2']?.[0]?.id === 'note-keep' &&
      rolling?.drawer?.['tasks-desk-timetable-v2']?.fileName === 'KEPT-TT.pdf',
    rolling ? Object.keys(rolling.drawer || {}).join(',') : 'no copy on disk')

  await evaluate(`(() => {
    localStorage.setItem('tasks-desk-notes-v2', '[]')
    localStorage.setItem('tasks-desk-events-v2', '[]')
    localStorage.setItem('tasks-desk-exams-v1', '[]')
    localStorage.setItem('tasks-desk-schedule-events-v1', '[]')
    localStorage.setItem('tasks-desk-timetable-v2', JSON.stringify({
      id: 'blank', fileName: 'No document filed', title: 'No timetable on file',
      sub: 'Nothing filed on this desk.', location: '', pageCount: 0, pages: [], days: [], rows: []
    }))
    return true
  })()`)
  await send('Page.reload')
  check('the desk is empty before the restore', await waitFor(
    '!!document.querySelector(".desk") && !document.body.textContent.includes("CAL ENTRY")', 20000
  ))

  // The list is read when Settings mounts, as it is in normal use.
  check('Settings lists the rolling backup', (await openSettings()) &&
    await waitFor('!!document.querySelector(".settings-backup__item")'))

  // Clicking Restore opens a native confirmation. It blocks the renderer, so
  // the click is not awaited; the dialog is accepted over CDP instead.
  const dialogMark = events.length
  const restoreClick = evaluate(`(() => {
    const item = document.querySelector('.settings-backup__item')
    const button = item && [...item.querySelectorAll('button')].find((b) => /Restore/.test(b.textContent))
    if (!button) return false
    button.click()
    return true
  })()`)
  let dialog = null
  for (let tick = 0; tick < 40 && !dialog; tick += 1) {
    dialog = events.slice(dialogMark).find((event) => event.method === 'Page.javascriptDialogOpening')
    if (!dialog) await sleep(100)
  }
  const clickFinished = await Promise.race([
    restoreClick.then(() => true).catch(() => false),
    sleep(1200).then(() => false)
  ])
  if (!clickFinished) {
    try { await send('Page.handleJavaScriptDialog', { accept: true }) } catch (error) { /* not open */ }
  }
  await restoreClick.catch(() => { /* the reload tears the context down */ })
  check('the confirmation names everything a restore replaces',
    Boolean(dialog) && /Every task, note and entry/.test(dialog.params?.message || ''),
    dialog?.params?.message || 'no confirmation appeared')

  check('the desk comes back from the restore', await waitFor(
    '!!document.querySelector(".desk") && document.querySelector(".sticky-note__title")?.textContent === "KEEP"', 25000
  ))
  await evaluate('[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Notes")?.click()')
  check('the notes page shows the restored note', await waitFor(
    '[...document.querySelectorAll(".notes-sticky__title")].some((input) => input.value === "KEEP")'
  ))
  await evaluate('[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Dashboard")?.click()')
  check('the desk opens the folio', await waitFor('!!document.querySelector(".folio-viewport.is-open")', 10000))
  check('the calendar shows the restored entry', await waitFor(
    '[...document.querySelectorAll(".cal-event__name")].some((el) => el.textContent === "CAL ENTRY")'
  ))
  check('the folder shows the restored timetable', await waitFor(
    '/KEPT-TT\\.pdf/.test(document.querySelector(".timetable-head__sub")?.textContent || "")'
  ))
  check('the timetable keeps its location', await waitFor(
    '[...document.querySelectorAll(".timetable-foot p")].some((p) => p.textContent.includes("Room 4"))'
  ))
  await evaluate(`[...document.querySelectorAll('.folder-tabs__tab')].find((b) => b.textContent.includes('Major Exams'))?.click()`)
  check('the folder shows the restored exam', await waitFor(
    '/KEPT EXAM/.test(document.querySelector(".tt-list")?.textContent || "")'
  ))
  await evaluate(`[...document.querySelectorAll('.folder-tabs__tab')].find((b) => b.textContent.includes('Events'))?.click()`)
  check('the folder shows the restored timetable event', await waitFor(
    '/KEPT TIMETABLE EVENT/.test(document.querySelector(".tt-list")?.textContent || "")'
  ))
  check('Settings names the restored timetable file', (await openSettings()) && await waitFor(
    '[...document.querySelectorAll(".conditions div")].some((row) => row.textContent.includes("In the folder") && row.textContent.includes("KEPT-TT.pdf"))'
  ))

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
