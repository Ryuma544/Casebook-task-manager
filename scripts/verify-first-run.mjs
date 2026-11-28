// First-run migration, driven end to end:
//   - seed the desk's browser drawer with tasks,
//   - close the app, delete data.json, keep the profile and install-id,
//   - relaunch: the boot path must not have created data.json, so the mount
//     save still has a missing file to migrate the drawer from,
//   - then the file must hold the seeded tasks and the desk must show them.
//
// The early-file check reads boot state captured in main after every boot-time
// writer ran, so it does not depend on when this driver polls the folder.
//
// Launches the built app with --test-hooks against a throwaway data folder.
//   npm run build && npm run verify:first-run

import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import electronPath from 'electron'

const root = path.resolve(import.meta.dirname, '..')
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'casebook-first-run-'))
const dataFile = path.join(tempDir, 'data.json')
const installIdFile = path.join(tempDir, 'install-id')
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const results = []

function check(name, ok, detail = '') {
  results.push({ name, ok })
  console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (detail ? ' — ' + detail : ''))
}

const SEEDED_TASKS = [
  { id: 'migrate-1', title: 'MIGRATE ONE', done: false, dueAt: null, subtasks: [] },
  { id: 'migrate-2', title: 'MIGRATE TWO', done: false, dueAt: null, subtasks: [] }
]

// Poll the file until it holds what is expected, so a slow disk or a slow mount
// save is waited out instead of read once and raced.
async function readDataWhen(predicate, timeout = 20000) {
  const end = Date.now() + timeout
  while (Date.now() < end) {
    try {
      const parsed = JSON.parse(fs.readFileSync(dataFile, 'utf8'))
      if (predicate(parsed)) return parsed
    } catch (error) { /* not written yet */ }
    await sleep(100)
  }
  return null
}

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
  return { proc, log: () => output }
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
  await send('Page.enable')
  return { ws, send, evaluate, waitFor }
}

let app = null
let session = null
let page = null
let installId = ''

try {
  // --- first launch: put a desk in the browser drawer ---------------------
  app = launch(9235)
  page = await waitForPage(9235)
  if (!page) throw new Error('the app never opened a page\n' + app.log())
  session = await connect(page)
  check('the desk renders', await session.waitFor('!!document.querySelector(".desk")', 25000))
  check('the install id has its own file', fs.existsSync(installIdFile))

  const drawerCount = await session.evaluate(`(() => {
    localStorage.setItem('tasks-desk-tasks-v2', ${JSON.stringify(JSON.stringify(SEEDED_TASKS))})
    return JSON.parse(localStorage.getItem('tasks-desk-tasks-v2')).length
  })()`)
  check('the browser drawer holds the tasks', drawerCount === 2, String(drawerCount))
  const firstData = await readDataWhen((data) => Array.isArray(data.tasks), 10000)
  check('the first launch has an empty data.json',
    Array.isArray(firstData?.tasks) && firstData.tasks.length === 0,
    firstData ? firstData.tasks.length + ' tasks' : 'no data.json')

  // A reload makes Chromium commit the drawer through the profile before the
  // quit. Whether it reached disk is proved by the relaunch below.
  await session.send('Page.reload')
  await session.waitFor('!!document.querySelector(".desk")', 25000)
  installId = fs.readFileSync(installIdFile, 'utf8').trim()
  await sleep(800)
} finally {
  try { session?.ws.close() } catch (error) { /* already closed */ }
  session = null
  if (app) {
    app.proc.kill()
    await sleep(600)
    spawn('taskkill', ['/PID', String(app.proc.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true })
    await sleep(1200)
    app = null
  }
}

// The next launch must look like a first run to the desk, but keep the profile
// (the drawer) and the sidecar that the staged-rollout id lives in.
for (const name of ['data.json', 'data.json.tmp', 'data.json.bak', 'data.json.bak.1', 'data.json.bak.2']) {
  fs.rmSync(path.join(tempDir, name), { force: true })
}
check('data.json is gone before the relaunch', !fs.existsSync(dataFile))

try {
  // --- second launch: migrate, and never create the file early ------------
  app = launch(9236)
  page = await waitForPage(9236)
  if (!page) throw new Error('the app never opened a page on the relaunch\n' + app.log())
  session = await connect(page)

  // The flag is recorded in main before the renderer's first read is served;
  // wait out the rare window where the hook exists but the flag is not set yet.
  let boot = null
  for (let tick = 0; tick < 20; tick += 1) {
    boot = await session.evaluate('window.taskBridge.testHook("bootState")')
    if (typeof boot?.dataFileAtBoot === 'boolean') break
    await sleep(100)
  }
  check('the boot path leaves no data.json behind', boot?.dataFileAtBoot === false,
    boot ? 'dataFileAtBoot=' + boot.dataFileAtBoot : 'no boot state')
  check('the desk comes back after the relaunch', await session.waitFor('!!document.querySelector(".desk")', 25000))

  const migrated = await readDataWhen(
    (data) => Array.isArray(data.tasks) && data.tasks.some((task) => task.id === 'migrate-1')
  )
  check('the drawer was written to data.json after the mount', Boolean(migrated))
  check('both seeded tasks survived the migration',
    migrated?.tasks?.map((task) => task.id).sort().join(',') === 'migrate-1,migrate-2',
    migrated ? migrated.tasks.map((task) => task.id).join(',') : 'no file')

  await session.evaluate(
    '[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Dashboard")?.click()'
  )
  check('the desk shows the migrated tasks', await session.waitFor(
    'document.body.textContent.includes("MIGRATE ONE") && document.body.textContent.includes("MIGRATE TWO")'
  ))
  check('the browser copy is left intact', (await session.evaluate(
    'JSON.parse(localStorage.getItem("tasks-desk-tasks-v2") || "[]").length'
  )) === 2)
  check('the install id is unchanged', fs.readFileSync(installIdFile, 'utf8').trim() === installId)

  const failures = results.filter((item) => !item.ok)
  console.log('\n' + (results.length - failures.length) + '/' + results.length + ' checks passed')
  if (failures.length) {
    console.log('failed: ' + failures.map((item) => item.name).join('; '))
    console.log('\n--- app output ---\n' + app.log())
    process.exitCode = 1
  }
} catch (error) {
  console.error('VERIFY ERROR', error?.message || error)
  process.exitCode = 1
} finally {
  try { session?.ws.close() } catch (error) { /* already closed */ }
  if (app) {
    app.proc.kill()
    await sleep(600)
    spawn('taskkill', ['/PID', String(app.proc.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true })
    await sleep(1000)
  }
  fs.rmSync(tempDir, { recursive: true, force: true })
}
