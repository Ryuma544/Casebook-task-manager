// The upgrade path, driven end to end on one data folder:
//   - seed a desk with tasks, calendar events and notes,
//   - launch the built app and let it save what it loaded,
//   - quit, bump the version in package.json, build that newer version, and
//     launch it against the same CASEBOOK_USER_DATA folder,
//   - the tasks, the calendar events and the notes must come back unchanged,
//     and the one-off rewrites must not run a second time.
//
// Launches the built app with --test-hooks against a throwaway data folder, so
// nothing here touches the reader's real desk.
//   npm run build && npm run verify:upgrade

import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import electronPath from 'electron'

const root = path.resolve(import.meta.dirname, '..')
const pkgPath = path.join(root, 'package.json')
const pkgText = fs.readFileSync(pkgPath, 'utf8')
const pkg = JSON.parse(pkgText)
const [major, minor, patch] = String(pkg.version).split('.').map(Number)
const nextVersion = [major, minor, (Number.isFinite(patch) ? patch : 0) + 1].join('.')
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'casebook-upgrade-'))
const dataFile = path.join(tempDir, 'data.json')
const drawerFile = path.join(tempDir, 'drawer.json')
const logs = []
const results = []
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function check(name, ok, detail = '') {
  results.push({ name, ok })
  console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (detail ? ' — ' + detail : ''))
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (error) {
    return null
  }
}

async function readJsonWhen(file, predicate, timeout = 20000) {
  const end = Date.now() + timeout
  while (Date.now() < end) {
    const parsed = readJson(file)
    if (parsed && predicate(parsed)) return parsed
    await sleep(150)
  }
  return null
}

// --- the desk the reader already has ---------------------------------------

const now = Date.now()
const today = new Date(now)
today.setHours(0, 0, 0, 0)
const at = (hours, minutes) => {
  const d = new Date(today)
  d.setHours(hours, minutes, 0, 0)
  return d.getTime()
}

const seedTasks = [
  {
    id: 'upgrade-task-1',
    title: 'Photograph the west stair',
    note: 'Flash off, tripod on the landing',
    dueAt: now + 3 * 3600000,
    done: false,
    doneAt: null,
    snoozeUntil: 0,
    notifiedFor: null,
    tags: ['scene'],
    priority: 'high',
    repeat: null,
    remindBefore: 15,
    urgent: true,
    subtasksOpen: true,
    subtasks: [
      { id: 'upgrade-step-1', title: 'Charge the camera', done: true, doneAt: now - 3600000 },
      { id: 'upgrade-step-2', title: 'Label the contact sheet', done: false, doneAt: null }
    ],
    createdAt: now - 7200000,
    updatedAt: now
  },
  {
    id: 'upgrade-task-2',
    title: 'File the ink analysis',
    note: '',
    dueAt: now + 26 * 3600000,
    done: false,
    doneAt: null,
    snoozeUntil: 0,
    notifiedFor: null,
    tags: ['lab'],
    priority: 'none',
    repeat: null,
    remindBefore: null,
    urgent: false,
    subtasksOpen: true,
    subtasks: [],
    createdAt: now - 3600000,
    updatedAt: now
  },
  {
    id: 'upgrade-task-3',
    title: 'Chase the archive key',
    note: 'Ask the porter',
    dueAt: now - 40 * 60000,
    done: true,
    doneAt: now - 30 * 60000,
    snoozeUntil: 0,
    notifiedFor: null,
    tags: [],
    priority: 'none',
    repeat: null,
    remindBefore: null,
    urgent: false,
    subtasksOpen: true,
    subtasks: [],
    createdAt: now - 9000000,
    updatedAt: now - 30 * 60000
  }
]

// Calendar entries carry their day as a timestamp, anchored to the time.
const seedEvents = [
  { id: 'upgrade-event-1', title: 'Deposition review', time: '09:30', urgent: true, tone: 'cream', date: at(9, 30) },
  { id: 'upgrade-event-2', title: 'Evidence handover', time: '14:00', urgent: false, tone: 'manila', date: at(14, 0) }
]

// Both of these are wordings the first build shipped; a later launch must not
// rewrite them a second time.
const seedNotes = [
  { id: 'upgrade-note-1', title: 'REMEMBER', body: "Don't wait for opportunity.\nCreate it.", rotation: 3.5, tone: 'manila' },
  { id: 'upgrade-note-2', title: 'KEEP IN MIND', body: 'The quiet hour\nis the productive hour.', rotation: 0, tone: 'cream' }
]

fs.writeFileSync(dataFile, JSON.stringify({
  tasks: seedTasks,
  settings: { hour12: false, notifications: true },
  meta: {},
  pdfs: []
}))

// --- driving the app -------------------------------------------------------

function launch(port) {
  const proc = spawn(electronPath, ['.', '--test-hooks', `--remote-debugging-port=${port}`], {
    cwd: root,
    env: { ...process.env, CASEBOOK_USER_DATA: tempDir },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true
  })
  let output = ''
  proc.stdout.on('data', (chunk) => { output += chunk })
  proc.stderr.on('data', (chunk) => { output += chunk })
  const log = () => output
  logs.push(log)
  return { proc, log }
}

async function waitForPage(port) {
  const deadline = Date.now() + 30000
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json`)
      const page = (await response.json()).find((item) => item.type === 'page')
      if (page) return page
    } catch (error) { /* still booting */ }
    await sleep(100)
  }
  return null
}

async function connect(page) {
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject })

  let nextId = 1
  const pending = new Map()
  ws.onmessage = (event) => {
    const message = JSON.parse(event.data)
    const waiter = message.id ? pending.get(message.id) : null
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
  // A quit closes the socket with calls still in flight; they must fail rather
  // than hang the driver.
  ws.onclose = () => {
    for (const waiter of pending.values()) waiter.reject(new Error('the debug session closed'))
    pending.clear()
  }
  const evaluate = async (expression) => {
    const reply = await send('Runtime.evaluate', {
      expression, awaitPromise: true, returnByValue: true, userGesture: true
    })
    if (reply.exceptionDetails) throw new Error(reply.exceptionDetails.text)
    return reply.result?.value
  }
  const waitFor = async (expression, timeout = 20000) => {
    const end = Date.now() + timeout
    while (Date.now() < end) {
      try { if (await evaluate(expression)) return true } catch (error) { /* navigating */ }
      await sleep(200)
    }
    return false
  }
  await send('Page.enable')
  return { ws, send, evaluate, waitFor }
}

async function stop(app) {
  // Quit the way the tray does: only a clean shutdown commits the renderer's
  // localStorage to the profile, and the next launch is meant to read it back.
  try {
    await app.session?.evaluate('window.taskBridge.testHook("quit")')
  } catch (error) { /* the socket goes with the app */ }
  const end = Date.now() + 15000
  while (Date.now() < end && app.child.exitCode === null) await sleep(200)
  try { app.session?.ws.close() } catch (error) { /* already closed */ }
  app.session = null
  if (app.child.exitCode === null) {
    app.child.kill()
    await sleep(700)
    spawn('taskkill', ['/PID', String(app.child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true })
    await sleep(1200)
  }
}

async function open(port) {
  const launched = launch(port)
  const page = await waitForPage(port)
  if (!page) throw new Error('the app never opened a page\n' + launched.log())
  const session = await connect(page)
  if (!await session.waitFor('!!document.querySelector(".desk")', 30000)) {
    throw new Error('the desk never rendered\n' + launched.log())
  }
  return { child: launched.proc, session, log: launched.log }
}

async function version(session) {
  const info = await session.evaluate('window.taskBridge.diagnostics()')
  return /Casebook (\S+) on/.exec(info?.text || '')?.[1] || ''
}

const same = (left, right) => JSON.stringify(left) === JSON.stringify(right)
const titles = (items) => (Array.isArray(items) ? items.map((item) => item.title || item.id) : [])

let first = null
let second = null
let versionBefore = ''

try {
  // --- the build the reader is on now -------------------------------------
  first = await open(9241)
  versionBefore = await version(first.session)
  check('the installed build reports its version', versionBefore === pkg.version,
    'app ' + (versionBefore || '?') + ', package ' + pkg.version)
  await first.session.evaluate(
    '[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Dashboard")?.click()'
  )
  check('the installed build shows the task on file', await first.session.waitFor(
    'document.body.textContent.includes("Photograph the west stair")'
  ))

  // The calendar and the notes are written the way the desk writes them, then
  // a reload makes the app read them back through its own load path.
  await first.session.evaluate(`(() => {
    localStorage.setItem('tasks-desk-events-v2', ${JSON.stringify(JSON.stringify(seedEvents))})
    localStorage.setItem('tasks-desk-notes-v2', ${JSON.stringify(JSON.stringify(seedNotes))})
    return true
  })()`)
  await first.session.send('Page.reload')
  await first.session.waitFor('!!document.querySelector(".desk")', 30000)

  const firstDrawer = await readJsonWhen(drawerFile, (drawer) => (
    drawer?.['tasks-desk-events-v2']?.length === seedEvents.length &&
    drawer?.['tasks-desk-notes-v2']?.length === seedNotes.length
  ))
  check('this session saved the calendar and notes for the next launch', Boolean(firstDrawer),
    firstDrawer ? 'drawer.json written' : 'no drawer.json')
  check('the tasks are in data.json', same(readJson(dataFile)?.tasks, seedTasks))

  await stop(first)
  first = null

  // --- the newer build ----------------------------------------------------
  fs.writeFileSync(pkgPath, JSON.stringify({ ...pkg, version: nextVersion }, null, 2) + '\n')
  const build = spawnSync(process.execPath, [path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'), 'build'], {
    cwd: root, stdio: 'ignore', windowsHide: true
  })
  check('version ' + nextVersion + ' builds', build.status === 0, 'exit ' + build.status)

  // --- the same folder, opened by the newer build -------------------------
  second = await open(9242)
  const afterVersion = await version(second.session)
  check('the newer build is the one running', afterVersion === nextVersion,
    'app ' + (afterVersion || '?') + ', expected ' + nextVersion)

  const keptTasks = await readJsonWhen(dataFile, (data) => Array.isArray(data.tasks) && data.tasks.length > 0)
  check('every task came back unchanged', same(keptTasks?.tasks, seedTasks),
    titles(keptTasks?.tasks).join(', ') || 'no tasks')

  const keptEvents = await second.session.evaluate(
    'JSON.parse(localStorage.getItem("tasks-desk-events-v2") || "null")'
  )
  check('every calendar event came back unchanged', same(keptEvents, seedEvents),
    titles(keptEvents).join(', ') || 'no events')

  const keptNotes = await second.session.evaluate(
    'JSON.parse(localStorage.getItem("tasks-desk-notes-v2") || "null")'
  )
  check('the notes are not reworded a second time', same(keptNotes, seedNotes),
    titles(keptNotes).join(', ') || 'no notes')

  // The drawer is written from the running desk's own state, so it proves what
  // this build actually loaded, not just what is on disk.
  const loadedDrawer = await readJsonWhen(drawerFile, (drawer) => (
    drawer?.['tasks-desk-events-v2']?.length === seedEvents.length
  ))
  check('the newer desk loaded the calendar it found',
    same(loadedDrawer?.['tasks-desk-events-v2'], seedEvents) &&
    same(loadedDrawer?.['tasks-desk-notes-v2'], seedNotes))

  const migrations = await second.session.evaluate(
    'JSON.parse(localStorage.getItem("tasks-desk-migrations-v1") || "[]")'
  )
  check('both one-off rewrites are recorded as done',
    Array.isArray(migrations) &&
    migrations.includes('clear-demo-seeds') &&
    migrations.includes('refresh-legacy-notes'),
    Array.isArray(migrations) ? migrations.join(', ') : 'none')

  await second.session.evaluate(
    '[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Dashboard")?.click()'
  )
  check('the desk shows the task on screen', await second.session.waitFor(
    'document.body.textContent.includes("Photograph the west stair")'
  ))
} catch (error) {
  console.error('VERIFY ERROR', error?.message || error)
  process.exitCode = 1
} finally {
  if (first) await stop(first)
  if (second) await stop(second)
  fs.writeFileSync(pkgPath, pkgText)
  fs.rmSync(tempDir, { recursive: true, force: true })
}

const failed = results.filter((item) => !item.ok)
console.log('\n' + (results.length - failed.length) + '/' + results.length + ' checks passed')
if (failed.length) {
  console.log('failed: ' + failed.map((item) => item.name).join('; '))
  console.log('\n--- app output ---\n' + logs.map((read) => read()).join('\n'))
  process.exitCode = 1
}
