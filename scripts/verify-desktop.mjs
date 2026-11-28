// End-to-end check for the desktop paths that a normal test cannot reach:
// a clicked toast, the tray pause, filing a PDF, and the export/restore file
// dialogs.
//
// It launches the built app with --test-hooks against a throwaway data folder,
// so nothing here touches the reader's real desk. The hooks do exactly what the
// OS would have done (click the toast, pick the menu item, choose the file);
// the code under test is the app's own.
//
//   npm run build && npm run verify:desktop

import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import electronPath from 'electron'
import { buildOnePagePdf } from './pdf-fixture.mjs'

const PORT = 9231
const root = path.resolve(import.meta.dirname, '..')
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'casebook-verify-'))
const dataFile = path.join(tempDir, 'data.json')
const copyFile = path.join(tempDir, 'copy.json')
const pdfFile = path.join(tempDir, 'timetable.pdf')
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const results = []

function check(name, ok, detail = '') {
  results.push({ name, ok })
  console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (detail ? ' — ' + detail : ''))
}

function readData() {
  return JSON.parse(fs.readFileSync(dataFile, 'utf8'))
}

const now = Date.now()
const seed = {
  tasks: [
    {
      id: 'missed-1', title: 'File the courier statement', note: '', dueAt: now - 18 * 60000,
      done: false, doneAt: null, snoozeUntil: 0, notifiedFor: null, tags: [], priority: 'none',
      repeat: null, remindBefore: null, urgent: true, subtasksOpen: true,
      subtasks: [
        { id: 's1', title: 'Photograph the envelope', done: true, doneAt: now - 600000 },
        { id: 's2', title: 'Sign the log', done: false, doneAt: null }
      ],
      createdAt: now - 3 * 3600000, updatedAt: now
    },
    {
      id: 'missed-2', title: 'Chase the archive key', note: '', dueAt: now - 9 * 60000,
      done: false, doneAt: null, snoozeUntil: 0, notifiedFor: null, tags: [], priority: 'none',
      repeat: null, remindBefore: null, urgent: false, subtasks: [], subtasksOpen: true,
      createdAt: now - 3 * 3600000, updatedAt: now
    },
    {
      id: 'today-1', title: 'Interview the concierge', note: '', dueAt: now + 95 * 60000,
      done: false, doneAt: null, snoozeUntil: 0, notifiedFor: null, tags: [], priority: 'none',
      repeat: null, remindBefore: null, urgent: true, subtasks: [], subtasksOpen: true,
      createdAt: now - 3600000, updatedAt: now
    }
  ],
  settings: { hour12: false, notifications: true },
  meta: {},
  pdfs: []
}
fs.writeFileSync(dataFile, JSON.stringify(seed))
fs.writeFileSync(pdfFile, buildOnePagePdf('Timetable'))

async function targets() {
  const response = await fetch(`http://127.0.0.1:${PORT}/json`)
  return response.json()
}

// A stale debug session would answer on the port and every check would land in
// the wrong window.
async function portAnswering() {
  try {
    await fetch(`http://127.0.0.1:${PORT}/json`)
    return true
  } catch (error) {
    return false
  }
}

async function evaluate(expression) {
  const list = await targets()
  const page = list.find((item) => item.type === 'page')
  if (!page) throw new Error('no page target')
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject })
  ws.send(JSON.stringify({
    id: 1,
    method: 'Runtime.evaluate',
    params: { expression, awaitPromise: true, returnByValue: true, userGesture: true }
  }))
  const reply = await new Promise((resolve) => {
    ws.onmessage = (event) => {
      const message = JSON.parse(event.data)
      if (message.id === 1) resolve(message)
    }
  })
  ws.close()
  const result = reply.result
  if (result?.exceptionDetails) {
    throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text)
  }
  return result?.result?.value
}

// The page reloads itself after a restore, so a call can land on a dead context.
async function attempt(expression, tries = 6) {
  let last
  for (let i = 0; i < tries; i++) {
    try { return await evaluate(expression) } catch (error) {
      last = error
      await sleep(400)
    }
  }
  throw last
}

// Chrome DevTools Protocol, for the one thing Runtime.evaluate cannot do: hand
// a real file to a file input the way the OS file picker would.
async function cdp(method, params = {}) {
  const list = await targets()
  const page = list.find((item) => item.type === 'page')
  if (!page) throw new Error('no page target')
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject })
  ws.send(JSON.stringify({ id: 2, method, params }))
  const reply = await new Promise((resolve) => {
    ws.onmessage = (event) => {
      const message = JSON.parse(event.data)
      if (message.id === 2) resolve(message)
    }
  })
  ws.close()
  if (reply.error) throw new Error(method + ': ' + reply.error.message)
  return reply.result
}

async function setFileInput(selector, file) {
  // DOM node ids belong to one debugger session, so enable, query and set must
  // share a single socket. A new connection per call would lose the node.
  const list = await targets()
  const page = list.find((item) => item.type === 'page')
  if (!page) throw new Error('no page target')
  const ws = new WebSocket(page.webSocketDebuggerUrl)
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

  try {
    await send('DOM.enable')
    const { root } = await send('DOM.getDocument', { depth: -1 })
    const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector })
    if (!nodeId) throw new Error('no file input matched ' + selector)
    await send('DOM.setFileInputFiles', { nodeId, files: [file] })
  } finally {
    ws.close()
  }
}

async function waitFor(expression, timeout = 12000) {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    try { if (await evaluate(expression)) return true } catch (error) { /* loading */ }
    await sleep(200)
  }
  return false
}

async function launch(extra = []) {
  const child = spawn(electronPath, ['.', ...extra, `--remote-debugging-port=${PORT}`], {
    cwd: root,
    // Both launches (with and without the flag) read this, so neither can
    // reach the reader's real desk. A packaged build ignores it.
    env: { ...process.env, CASEBOOK_USER_DATA: tempDir },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true
  })
  let output = ''
  child.stdout.on('data', (chunk) => { output += chunk })
  child.stderr.on('data', (chunk) => { output += chunk })

  const deadline = Date.now() + 30000
  let ready = false
  while (Date.now() < deadline) {
    try {
      const list = await targets()
      if (list.some((item) => item.type === 'page')) { ready = true; break }
    } catch (error) { /* still booting */ }
    await sleep(250)
  }
  if (!ready) throw new Error('the app never opened a debuggable page\n' + output)

  const painted = await waitFor('!!document.querySelector(".desk")', 15000)
  if (!painted) throw new Error('the desk never rendered\n' + output)

  return {
    output: () => output,
    async stop() {
      child.kill()
      await sleep(600)
      spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true })
      await sleep(1200)
    }
  }
}

function menuLabels(state) {
  return Array.isArray(state?.labels) ? state.labels.join(' | ') : ''
}

let app = null
try {
  if (await portAnswering()) {
    throw new Error(`port ${PORT} already answers — close the app or driver that owns it and run again`)
  }

  // 1. The debug surface must not exist in a normal launch.
  app = await launch()
  const exposed = await evaluate('typeof window.taskBridge.testHook')
  check('no test hook without the flag', exposed === 'undefined', 'typeof = ' + exposed)
  await app.stop()
  // That launch mounted the desk and acknowledged the missed lines, so the
  // file now carries notifiedFor. Put the fixture back before the real run.
  fs.writeFileSync(dataFile, JSON.stringify(seed))

  // 2. The real run, with the driver enabled.
  app = await launch(['--test-hooks'])
  check('test hook available with the flag', (await evaluate('typeof window.taskBridge.testHook')) === 'function')

  // --- a clicked toast: open the line, then Done -------------------------
  check('the room offers the casebook', await waitFor(
    '!![...document.querySelectorAll("button")].find(b => /open casebook/i.test(b.textContent))'
  ))
  await attempt('[...document.querySelectorAll("button")].find(b => /open casebook/i.test(b.textContent))?.click()')
  check('catch-up strip lists the missed line', await waitFor(
    '/File the courier statement/.test(document.querySelector(".missed-strip")?.textContent || "")'
  ))

  await attempt('window.taskBridge.testHook("openTask", { taskId: "missed-1", title: "File the courier statement" })')
  check('clicked toast opens the reminder card', await waitFor('!!document.querySelector(".reminder-alert")'))
  check('card names the line', await attempt(
    '/File the courier statement/.test(document.querySelector(".reminder-alert")?.textContent || "")'
  ))
  check('the row is scrolled to and marked', await waitFor(
    '!!document.querySelector(".task-row[data-task-id=\\"missed-1\\"].is-found")'
  ))

  await attempt('[...document.querySelectorAll(".reminder-alert__actions button")].find(b => /done/i.test(b.textContent))?.click()')
  check('Done closes the card', await waitFor('!document.querySelector(".reminder-alert")', 4000))
  await sleep(600) // the desk saves asynchronously; give the write a moment
  const afterDone = readData().tasks.find((task) => task.id === 'missed-1')
  check('Done files the line in data.json', afterDone?.done === true && afterDone?.doneAt > 0)
  check('Done keeps the steps and the flag', afterDone?.subtasks?.length === 2 && afterDone?.urgent === true)

  // --- a clicked toast: open the line, then Snooze ------------------------
  await attempt('window.taskBridge.testHook("openTask", { taskId: "missed-2", title: "Chase the archive key" })')
  await waitFor('!!document.querySelector(".reminder-alert")')
  const before = Date.now()
  await attempt('[...document.querySelectorAll(".reminder-alert__actions button")].find(b => /15 min/i.test(b.textContent))?.click()')
  check('Snooze closes the card', await waitFor('!document.querySelector(".reminder-alert")', 4000))
  await sleep(600)
  const snoozed = readData().tasks.find((task) => task.id === 'missed-2')
  const snoozeMinutes = snoozed?.snoozeUntil ? Math.round((snoozed.snoozeUntil - before) / 60000) : 0
  check('Snooze moves the alarm 15 minutes out', snoozeMinutes === 15, 'moved ' + snoozeMinutes + ' min')

  // --- the tray pause ----------------------------------------------------
  await attempt('window.taskBridge.testHook("pause", { minutes: 60 })')
  const paused = await attempt('window.taskBridge.testHook("tray")')
  check('tray pauses the schedule', paused?.scheduled === 0 && paused?.pausedUntil > Date.now())
  check('tray offers to resume', /Resume reminders/.test(menuLabels(paused)), menuLabels(paused))

  await attempt('window.taskBridge.testHook("resume")')
  const resumed = await attempt('window.taskBridge.testHook("tray")')
  check('resume re-arms and restores the menu', resumed?.pausedUntil === 0 &&
    /Pause reminders for 1 hour/.test(menuLabels(resumed)), menuLabels(resumed))

  // --- file a real PDF through the folder's own input -------------------
  check('the folder offers a file input', await waitFor(
    '!!document.querySelector(".evidence-folder input[type=file]")'
  ))
  await setFileInput('.evidence-folder input[type=file]', pdfFile)
  check('filing a PDF draws its page', await waitFor(
    '/Filed 1 page/.test(document.querySelector(".timetable-head__week")?.textContent || "")', 45000
  ))
  const drawn = await attempt('(document.querySelector(".timetable-page img") || {}).src || ""')
  check('the drawn page is an image', String(drawn).startsWith('data:image/jpeg'), String(drawn).slice(0, 24))

  const filed = await attempt('JSON.parse(localStorage.getItem("tasks-desk-timetable-v2") || "null")')
  check('the summary is stored without the page images',
    !!filed && /^upload-/.test(filed.id) && filed.pageCount === 1 && !('pages' in filed),
    filed ? filed.id : 'no summary')

  if (filed?.id) {
    const cached = await attempt('window.taskBridge.readPages(' + JSON.stringify(filed.id) + ')')
    check('the drawn pages are cached for the next launch',
      Array.isArray(cached) && cached.length === 1 &&
      String(cached[0]?.src || '').startsWith('data:image/jpeg'))
  }

  const pdfFiles = fs.readdirSync(path.join(tempDir, 'pdfs'))
  check('the original PDF and its page cache are on disk',
    pdfFiles.some((name) => name.endsWith('.pdf')) && pdfFiles.some((name) => name.endsWith('.pages.json')),
    pdfFiles.join(', '))
  check('data.json carries the schema version', readData().meta?.schemaVersion === 1)
  check('the launch kept a rolling backup', fs.existsSync(dataFile + '.bak'))

  // --- the desk's own countdown ----------------------------------------
  // A real run of the timekeeper: open it, pick the shortest preset, press
  // Start, and wait the minute out. Nothing here calls notify directly — the
  // Stopwatch's own completion path has to raise the notification. The watch
  // lives in the room, so step back to it first.
  await attempt('[...document.querySelectorAll("button")].find(b => b.textContent.trim() === "Desk")?.click()')
  check('the room is on screen', await waitFor('!!document.querySelector(".room-hud")'))
  check('the timekeeper is on the desk', await waitFor(
    '!![...document.querySelectorAll("button")].find(b => /^timekeeper$/i.test(b.textContent))'
  ))
  await attempt('[...document.querySelectorAll("button")].find(b => /^timekeeper$/i.test(b.textContent))?.click()')
  check('the watch comes out', await waitFor('!!document.querySelector(".room-popover")'))
  await attempt('[...document.querySelectorAll(".timekeeper-plate__row")].find(b => /timer/i.test(b.textContent))?.click()')
  check('the timer panel opens', await waitFor('!!document.querySelector(".timekeeper")'))
  await waitFor('!![...document.querySelectorAll(".timekeeper__preset")].find(b => /1 min/i.test(b.textContent))')

  const beforeRun = await attempt('window.taskBridge.testHook("notifications")')
  check('no timer notification before the countdown runs',
    !(Array.isArray(beforeRun) && beforeRun.some((item) => item.title === 'Timer finished')))

  await attempt('[...document.querySelectorAll(".timekeeper__preset")].find(b => /1 min/i.test(b.textContent))?.click()')
  check('the preset sets a minute', await waitFor(
    '/^(01:00|00:59)$/.test(document.querySelector(".timekeeper__readout")?.textContent || "")', 5000
  ))
  await attempt('[...document.querySelectorAll(".timekeeper__btn--main")][0]?.click()')
  check('the countdown starts', await waitFor(
    '/^00:[0-5]\\d$/.test(document.querySelector(".timekeeper__readout")?.textContent || "")', 5000
  ))

  const countStart = Date.now()
  let rung = false
  while (Date.now() - countStart < 95000) {
    const list = await attempt('window.taskBridge.testHook("notifications")')
    if (Array.isArray(list) && list.some((item) => item.title === 'Timer finished')) {
      rung = true
      break
    }
    await sleep(1500)
  }
  check('the desk countdown raises its own notification when it runs out', rung,
    Math.round((Date.now() - countStart) / 1000) + 's after Start')
  check('the panel says the time is up', await attempt('!!document.querySelector(".timekeeper__done")'))

  // --- export, then restore ---------------------------------------------
  await attempt('window.taskBridge.testHook("dialogPath", { path: ' + JSON.stringify(copyFile) + ' })')
  await attempt('[...document.querySelectorAll("button")].find(b => b.textContent.trim() === "Settings")?.click()')
  await waitFor('/Save a copy/.test(document.body.textContent)')
  await attempt('[...document.querySelectorAll("button")].find(b => /save a copy/i.test(b.textContent))?.click()')
  await sleep(900)

  let copy = null
  try { copy = JSON.parse(fs.readFileSync(copyFile, 'utf8')) } catch (error) { /* reported below */ }
  check('Save a copy writes a Casebook bundle', copy?.app === 'casebook' && Array.isArray(copy?.data?.tasks),
    copy ? copy.data.tasks.length + ' tasks' : 'no file')
  check('the bundle carries the browser drawer too',
    !!copy?.drawer && Object.keys(copy.drawer).length > 0,
    copy?.drawer ? Object.keys(copy.drawer).length + ' keys' : '')

  // Change the desk after the copy, so a restore has something to undo.
  const tampered = readData()
  tampered.tasks.push({
    id: 'bogus-1', title: 'Bogus line', dueAt: Date.now() + 3600000, done: false,
    createdAt: Date.now(), updatedAt: Date.now()
  })
  fs.writeFileSync(dataFile, JSON.stringify(tampered))

  await attempt('window.confirm = () => true')
  await attempt('[...document.querySelectorAll("button")].find(b => /restore a copy/i.test(b.textContent))?.click()')
  await sleep(3000)

  const restored = readData()
  check('Restore replaces the desk with the copy',
    restored.tasks.length === seed.tasks.length &&
    !restored.tasks.some((task) => task.id === 'bogus-1'),
    restored.tasks.length + ' tasks')
  check('Restore brings back the tasks that were filed',
    restored.tasks.find((task) => task.id === 'missed-1')?.done === true)

  const failures = results.filter((item) => !item.ok)
  console.log('\n' + (results.length - failures.length) + '/' + results.length + ' checks passed')
  if (failures.length) {
    console.log('failed: ' + failures.map((item) => item.name).join('; '))
    if (app) console.log('\n--- app output ---\n' + app.output())
    process.exitCode = 1
  }
} catch (error) {
  console.error('VERIFY ERROR', error?.message || error)
  if (app) console.error('--- app output ---\n' + app.output())
  process.exitCode = 1
} finally {
  if (app) await app.stop()
  fs.rmSync(tempDir, { recursive: true, force: true })
}
