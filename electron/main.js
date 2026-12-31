// Electron main process. The scheduler lives here, not in the renderer, so
// reminders fire with the window closed. Data is one JSON document in
// userData, written atomically; PDFs are separate files.

import { app, BrowserWindow, Tray, Menu, Notification, ipcMain, dialog, shell, nativeImage, screen, session, powerMonitor, globalShortcut, clipboard } from 'electron'
import path from 'node:path'
import fs from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { buildSchedule, missedTasks, MAX_SCHEDULED } from '../src/reminders/plan.js'
import { normalizeTask } from '../src/model.js'
import { fmtFull } from '../src/dates.js'
import {
  acknowledgeMissed, applyTaskAction, mergeData, migrateData, openTaskPayload
} from './reminder-ops.js'
import { createUpdater } from './updater.js'
import { normalizeFeedUrl } from './update-feed.js'
import { chooseInstallId, rolloutBucket } from './install-id.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const isDev = process.argv.includes('--dev')
const isWarmup = process.argv.includes('--warmup')
// A normal launch never passes this, and a shipped (packaged) build never
// honours it: the flag turns on the driver in scripts/verify-desktop.mjs, which
// can finish, snooze and write files. `!app.isPackaged` means a stray
// `Casebook.exe --test-hooks` cannot open that door in a release.
const testHooks = process.argv.includes('--test-hooks') && !app.isPackaged

// The app is "Casebook". Data now lives in its own folder; on first run after
// the rename, copy the old "Tasks" folder across so existing cases are not lost.
app.setName('Casebook')

// A throwaway data folder for the verification run, so it never touches the
// reader's real desk. Only an unpackaged build (dev, or the driver) reads it:
// a shipped Casebook always uses its own folder, whatever its environment says.
const userDataOverride = !app.isPackaged && process.env.CASEBOOK_USER_DATA
  ? process.env.CASEBOOK_USER_DATA
  : ''
let casebookData = userDataOverride || path.join(app.getPath('userData'), 'Casebook')
let fsCpSync = null
try {
  const legacyData = path.join(app.getPath('userData'), 'Tasks')
  if (fs.existsSync(legacyData)) {
    fs.cpSync(legacyData, casebookData, { recursive: true, force: false, errorOnExist: false })
  }
} catch (error) {
  console.warn('Could not migrate legacy Tasks data:', error.message)
}

app.setPath('userData', casebookData)

let win = null
let tray = null
let isQuitting = false
let timers = new Map()
let scheduled = []
let pausedUntil = 0
let missedAtBoot = []
let lastArmKey = ''
let logPath = ''
let notifyLogPath = ''
let testDialogPath = null
let dataPath = ''
let pdfDir = ''
let firstShow = true
// Whether the boot path left a data.json behind, read by the first-run driver.
// A missing file is what tells the desk to migrate the browser's drawer, so a
// boot-time writer here would strand those tasks.
let bootDataFile = null
let lastCasebookReplay = 0
let updater = null
let updateBootTimer = null
let updateInterval = null
// What the schedule was built for, so a routine save cannot re-arm the clock.
let updateScheduleEnabled = null

/* --------------------------------------------------------------------------
   Data (atomic writes)
   -------------------------------------------------------------------------- */

function dataDir() {
  return app.getPath('userData')
}

function readData() {
  try {
    const raw = fs.readFileSync(dataPath, 'utf8')
    return migrateData(JSON.parse(raw))
  } catch (error) {
    return { tasks: [], settings: {}, meta: {}, pdfs: [] }
  }
}

// A data.json we cannot parse is not an empty desk. Its bytes are moved to a
// sidecar file before anything else touches the path, so a save can never
// replace the user's tasks with defaults.
//   null  -> the file is readable, or absent: safe to write.
//   path  -> the file was unreadable and is now kept at `path`.
//   false -> the file is unreadable and could not be preserved: do not write.
function quarantineUnreadableData() {
  let raw
  try {
    raw = fs.readFileSync(dataPath, 'utf8')
  } catch (error) {
    // No file yet is the one read failure that is safe to write over. A lock,
    // a permission problem or a vanished drive is not: the bytes are still
    // there, so no save may replace them with an empty desk.
    return error?.code === 'ENOENT' ? null : false
  }
  try {
    JSON.parse(raw)
    return null
  } catch (error) {
    /* unreadable: fall through and set it aside */
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const target = dataPath + '.corrupt-' + stamp
  try {
    fs.renameSync(dataPath, target)
  } catch (error) {
    try {
      fs.writeFileSync(target, raw)
      fs.unlinkSync(dataPath)
    } catch (inner) {
          logLine('[data] unreadable data.json could not be set aside: ' + inner.message)
      return false
    }
  }
  logLine('[data] unreadable data.json kept as ' + path.basename(target))
  return target
}

// null means "no file yet", which the renderer uses to migrate a desk that
// was saved in the browser's localStorage before the file existed. An
// unreadable file is treated the same way, but only after its bytes are kept:
// the mount save then starts a fresh file instead of overwriting the old one.
function readDataIfPresent() {
  if (quarantineUnreadableData() === false) return null
  try {
    if (!fs.existsSync(dataPath)) return null
  } catch (error) {
    return null
  }
  return readData()
}

// A small log beside the data file, so "why didn't it fire?" can be answered
// on a machine where the console is not open. Rotated once at 256 KB.
// The only source of a test file path: the dev hook. Null in every normal
// launch, so both file handlers below fall through to the real dialog.
function testFileTarget() {
  return testHooks ? testDialogPath : null
}

// A test path may only point inside the OS temp folder or this app's own data
// folder, so even a mistyped hook cannot write over something else.
function withinTestArea(target) {
  try {
    const resolved = path.resolve(target)
    return [app.getPath('temp'), dataDir()].some((root) => {
      const base = path.resolve(root)
      return resolved === base || resolved.startsWith(base + path.sep)
    })
  } catch (error) {
    return false
  }
}

function logLine(message) {
  console.log(message)
  if (!logPath) return
  try {
    if (fs.existsSync(logPath) && fs.statSync(logPath).size > 256 * 1024) {
      fs.renameSync(logPath, logPath + '.old')
    }
    fs.appendFileSync(logPath, new Date().toISOString() + ' ' + message + '\n')
  } catch (error) {
    /* logging must never break the app */
  }
}

// Renderer errors are written beside the reminder log. Capped so a loop in a
// drawing routine cannot fill the disk or drown the lines that matter.
let rendererLogWindow = 0
let rendererLogCount = 0

function logRenderer(level, message) {
  const now = Date.now()
  if (now - rendererLogWindow > 60000) {
    rendererLogWindow = now
    rendererLogCount = 0
  }
  if (rendererLogCount >= 60) return false
  rendererLogCount += 1
  const text = typeof message === 'string' ? message.slice(0, 2000) : String(message ?? '').slice(0, 2000)
  logLine('[renderer:' + String(level || 'error').slice(0, 16) + '] ' + text)
  return true
}

// The verification driver needs to know a notification was raised without the
// OS painting it. Only written when the app runs with --test-hooks.
function recordNotification(payload) {
  if (!testHooks || !notifyLogPath) return
  try {
    fs.appendFileSync(notifyLogPath, JSON.stringify({ at: Date.now(), ...payload }) + '\n')
  } catch (error) {
    /* the record is a convenience, not the app */
  }
}

// Rolling copies of the last good desk, refreshed at each launch: data.json.bak
// is the most recent launch, .bak.1 the one before it and .bak.2 the one before
// that. The atomic write protects against a torn file, not against a bad edit
// or a reset, so a few generations are kept instead of one.
const BACKUP_GENERATIONS = 2

function backupPath(generation) {
  return generation === 0 ? dataPath + '.bak' : dataPath + '.bak.' + generation
}

// The drawer is written to its own small file as it arrives, so a launch-time
// rotation still has the notes and calendar that belonged to last session.
function drawerPath() {
  return path.join(dataDir(), 'drawer.json')
}

function readDrawerFile() {
  try {
    const parsed = JSON.parse(fs.readFileSync(drawerPath(), 'utf8'))
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null
  } catch (error) {
    return null
  }
}

function saveDrawerSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) return false
  let raw
  try {
    raw = JSON.stringify(snapshot)
  } catch (error) {
    return false
  }
  // The drawer carries a timetable summary, never PDF bytes; anything this
  // large is not a desk drawer.
  if (raw.length > 4 * 1024 * 1024) return false
  try {
    fs.mkdirSync(dataDir(), { recursive: true })
    const tmp = drawerPath() + '.tmp'
    fs.writeFileSync(tmp, raw)
    fs.renameSync(tmp, drawerPath())
  } catch (error) {
    /* the desk sends the whole drawer again on its next change */
  }
  return true
}

// A copy written by this build is a whole-desk bundle: data.json plus the
// drawer. A copy from an earlier build is a bare data.json.
function readBackupFile(file) {
  let parsed
  try {
    parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (error) {
    return null
  }
  if (parsed && parsed.app === 'casebook' && parsed.data && typeof parsed.data === 'object') {
    return {
      data: parsed.data,
      drawer: parsed.drawer && typeof parsed.drawer === 'object' && !Array.isArray(parsed.drawer)
        ? parsed.drawer
        : null
    }
  }
  if (parsed && Array.isArray(parsed.tasks)) return { data: parsed, drawer: null }
  return null
}

function writeRollingBackup() {
  const data = readDataIfPresent()
  if (!data) return false
  const bundle = {
    app: 'casebook',
    version: 1,
    at: Date.now(),
    data,
    drawer: readDrawerFile() || {}
  }
  fs.mkdirSync(dataDir(), { recursive: true })
  const tmp = backupPath(0) + '.tmp'
  fs.writeFileSync(tmp, JSON.stringify(bundle))
  fs.renameSync(tmp, backupPath(0))
  return true
}

function keepLaunchCopy() {
  try {
    if (!fs.existsSync(dataPath)) return
    JSON.parse(fs.readFileSync(dataPath, 'utf8'))
    for (let generation = BACKUP_GENERATIONS; generation >= 1; generation -= 1) {
      const from = backupPath(generation - 1)
      const to = backupPath(generation)
      try {
        if (fs.existsSync(from)) fs.renameSync(from, to)
      } catch (error) {
        /* an unwritable old copy must not stop the new one */
      }
    }
    writeRollingBackup()
  } catch (error) {
    /* the unreadable case is handled by the quarantine below */
  }
}

function writeData(data) {
  // Belt and braces: any write path (a task edit, a notification action) must
  // also refuse to clobber a file that stopped parsing since the last read.
  if (quarantineUnreadableData() === false) return false
  fs.mkdirSync(dataDir(), { recursive: true })
  const tmp = dataPath + '.tmp'
  const fd = fs.openSync(tmp, 'w')
  try {
    // Every write carries the schema version, so a copy always says which
    // shape it was written in.
    fs.writeFileSync(fd, JSON.stringify(migrateData(data)))
    fs.fsyncSync(fd)
  } finally {
    fs.closeSync(fd)
  }
  fs.renameSync(tmp, dataPath)
  return true
}

function pdfPath(id) {
  return path.join(pdfDir, String(id).replace(/[^a-zA-Z0-9_-]/g, '') + '.pdf')
}

// The drawn page images are kept beside the original PDF. Opening the folder
// then costs one small file read instead of parsing and painting the PDF again on every launch.
function pagesPath(id) {
  return path.join(pdfDir, String(id).replace(/[^a-zA-Z0-9_-]/g, '') + '.pages.json')
}

/* --------------------------------------------------------------------------
   Scheduler
   -------------------------------------------------------------------------- */

function clearTimers() {
  for (const timer of timers.values()) clearTimeout(timer)
  timers.clear()
}

function setReminders(list) {
  clearTimers()
  scheduled = (Array.isArray(list) ? list : []).slice(0, MAX_SCHEDULED)
  const now = Date.now()
  for (const reminder of scheduled) {
    const delay = reminder.at - now
    if (delay < 0 || delay > 2147483647) continue
    const timer = setTimeout(() => {
      timers.delete(reminder.id)
      fireReminder(reminder)
    }, delay)
    timers.set(reminder.id, timer)
  }
  updateTray()
}

// Safe to call often: sleep, wake, focus and clock changes all land here, and
// only a change in what is armed writes a new line to the log.
function rescheduleFromDisk() {
  const data = readData()
  const tasks = data.tasks.map(normalizeTask).filter(Boolean)
  if (pausedUntil > Date.now()) {
    setReminders([])
    const pausedKey = 'paused:' + pausedUntil
    if (pausedKey !== lastArmKey) {
      lastArmKey = pausedKey
      logLine('[reminders] paused until ' + new Date(pausedUntil).toISOString())
    }
    return
  }
  pausedUntil = 0
  // The desk's Settings copy says the bell tolls when a line falls due, so a
  // task with no lead of its own alarms at the due time instead of inheriting
  // the planner's 5-minute default (which would drop tasks due sooner than that).
  const settings = { ...data.settings, defaultLead: 0 }
  setReminders(buildSchedule(tasks, { now: Date.now(), settings }))
  const next = scheduled[0]
  const key = scheduled.length + '|' + (next ? next.at + ':' + next.taskId : '')
  if (key === lastArmKey) return
  lastArmKey = key
  logLine('[reminders] ' + scheduled.length + ' armed' +
    (next ? ', next in ' + Math.max(0, Math.round((next.at - Date.now()) / 1000)) + 's: ' + next.title : ''))
}

let pauseTimer = null

function pauseReminders(minutes) {
  pausedUntil = Date.now() + minutes * 60000
  lastArmKey = ''
  if (pauseTimer) clearTimeout(pauseTimer)
  // The pause has to end by itself; a tray menu is not a place to leave a
  // switch that silently swallows a day of reminders.
  pauseTimer = setTimeout(() => { pauseTimer = null; resumeReminders() }, minutes * 60000)
  rescheduleFromDisk()
  updateTray()
}

function resumeReminders() {
  if (pauseTimer) {
    clearTimeout(pauseTimer)
    pauseTimer = null
  }
  pausedUntil = 0
  lastArmKey = ''
  rescheduleFromDisk()
  updateTray()
}

function fireReminder(reminder) {
  if (!Notification.isSupported()) return
  // The Reminders switch in Settings has to reach the scheduler, or the toggle
  // would only ever change a number in the data file.
  const data = readData()
  if (data.settings.notifications === false) return
  if (pausedUntil > Date.now()) return
  logLine('[reminders] fired ' + JSON.stringify(reminder.title) + ' for ' + new Date(reminder.at).toISOString())
  recordNotification({ kind: 'reminder', title: reminder.title, taskId: reminder.taskId, at: reminder.at })
  // A snoozed task that fires now must lose its snooze, or the next plan
  // rebuilds the same (already past) alarm and it never moves again.
  const snoozed = data.tasks.find((task) => task.id === reminder.taskId && task.snoozeUntil > 0)
  if (snoozed) {
    snoozed.snoozeUntil = 0
    writeData(data)
  }
  const notification = new Notification({
    title: reminder.title,
    body: reminder.body,
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    actions: [
      { type: 'button', text: 'Done' },
      { type: 'button', text: 'Snooze' }
    ],
    closeButtonText: 'Dismiss',
    timeoutType: 'never',
    silent: true
  })

  notification.on('action', (_event, index) => {
    applyAction(index === 0 ? 'done' : 'snooze', reminder.taskId)
  })
  notification.on('click', () => {
    showWindow()
    // The desk decides what "open" means; it needs the line, not just a window.
    send(openTaskPayload(reminder))
  })
  notification.show()
  rescheduleFromDisk()
}

function applyAction(action, taskId) {
  if (!taskId) return
  const data = applyTaskAction(readData(), action, taskId, Date.now())
  if (!data) return

  writeData(data)
  rescheduleFromDisk()
  // The renderer holds an in-memory copy; ask it to reload from disk.
  send({ type: 'resume', tasksChanged: true })
}

/* --------------------------------------------------------------------------
   Updates
   -------------------------------------------------------------------------- */

function normalizeUpdateChannel(value) {
  const channel = String(value || 'stable').trim().toLowerCase()
  return /^[a-z0-9-]{1,32}$/.test(channel) ? channel : 'stable'
}

// A packaged build reads the feed and channel its release was built with; a
// development run may point at a local feed through the environment.
function readUpdateConfig() {
  const fromEnv = normalizeFeedUrl(process.env.CASEBOOK_UPDATE_URL)
  if (fromEnv) {
    return { url: fromEnv, channel: normalizeUpdateChannel(process.env.CASEBOOK_UPDATE_CHANNEL) }
  }
  // Written into dist by scripts/write-update-config.mjs at release time and
  // packaged inside app.asar with the rest of the renderer.
  const candidates = [
    path.join(__dirname, '..', 'dist', 'update-config.json'),
    path.join(process.resourcesPath || '', 'update-config.json')
  ]
  for (const file of candidates) {
    try {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
      return {
        url: normalizeFeedUrl(parsed?.url),
        channel: normalizeUpdateChannel(parsed?.channel)
      }
    } catch (error) {
      /* no feed configured is a normal state */
    }
  }
  return { url: null, channel: 'stable' }
}

// A stable bucket keeps a staged rollout from changing under one install. The
// id is kept in its own file while data.json is still absent: this runs before
// the renderer mounts, and writing an empty data.json here would make the desk
// skip migrating tasks saved in the browser's localStorage.
function installIdPath() {
  return path.join(dataDir(), 'install-id')
}

function readInstallId() {
  try {
    return fs.readFileSync(installIdPath(), 'utf8').trim()
  } catch (error) {
    return ''
  }
}

function writeInstallId(id) {
  try {
    fs.mkdirSync(dataDir(), { recursive: true })
    const tmp = installIdPath() + '.tmp'
    fs.writeFileSync(tmp, id + '\n')
    fs.renameSync(tmp, installIdPath())
  } catch (error) {
    /* this session keeps the id it chose; the next launch tries again */
  }
}

function updateRolloutBucket() {
  try {
    const stored = readInstallId()
    const id = chooseInstallId(stored)
    if (id !== stored) writeInstallId(id)
    return rolloutBucket(id)
  } catch (error) {
    return 0
  }
}

function updateSnapshot() {
  return updater?.snapshot() || {
    state: 'unconfigured',
    version: app.getVersion(),
    feed: '',
    latest: null,
    progress: 0,
    installerPath: '',
    error: ''
  }
}

// Only a ready update gets a tray action; checking and downloading report in
// Settings, where there is room to say what is happening.
function updateTrayItems() {
  if (!updater?.configured) return []
  const current = updater.snapshot()
  if (current.state === 'ready') {
    return [{
      label: 'Restart to install update ' + current.latest,
      click: () => installUpdate()
    }]
  }
  return [{
    label: current.state === 'downloading' ? 'Downloading update ' + current.progress + '%' : 'Check for updates',
    enabled: current.state !== 'downloading',
    click: () => { updater.check() }
  }]
}

function notifyUpdateReady(status) {
  if (!Notification.isSupported()) return
  if (readData().settings.notifications === false) return
  const notification = new Notification({
    title: 'Casebook update ready',
    body: 'Version ' + status.latest + ' is downloaded. Open the desk to restart.',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    silent: true
  })
  notification.on('click', () => {
    showWindow()
    send({ type: 'update:status', ...status })
  })
  notification.show()
}

function setupUpdater() {
  updateScheduleEnabled = null
  const config = readUpdateConfig()
  updater = createUpdater({
    feedUrl: config.url,
    channel: config.channel,
    rolloutBucket: updateRolloutBucket(),
    isSkipped: (version) => readData().settings.skippedUpdateVersion === version,
    downloadDir: path.join(app.getPath('userData'), 'updates'),
    log: (line) => logLine(line),
    onStatus: (status) => {
      send({ type: 'update:status', ...status })
      updateTray()
    },
    onReady: notifyUpdateReady
  })
  updateTray()
  scheduleUpdateChecks()
}

// The installer is the one irreplaceable step. Keep the small data file and
// its rolling copies beside the download before letting it run.
function snapshotBeforeUpdate() {
  const status = updater?.snapshot()
  if (status?.state !== 'ready') return ''
  try {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    const dir = path.join(dataDir(), 'pre-update', stamp)
    fs.mkdirSync(dir, { recursive: true })
    const sources = [[path.basename(dataPath), dataPath]]
    for (let generation = 0; generation <= BACKUP_GENERATIONS; generation += 1) {
      sources.push([path.basename(backupPath(generation)), backupPath(generation)])
    }
    for (const [name, source] of sources) {
      if (fs.existsSync(source)) fs.copyFileSync(source, path.join(dir, name))
    }
    fs.writeFileSync(path.join(dir, 'snapshot.json'), JSON.stringify({
      at: Date.now(), from: app.getVersion(), to: status.latest || ''
    }, null, 2) + '\n')
    logLine('[update] pre-install snapshot ' + dir)
    return dir
  } catch (error) {
    logLine('[update] pre-install snapshot failed: ' + error.message)
    return ''
  }
}

function installUpdate() {
  if (!updater?.configured) return { ok: false, reason: 'Updates are not set up.' }
  snapshotBeforeUpdate()
  return updater.install()
}

// Automatic checks respect the Settings switch. A manual check always works.
// The desk saves its tasks often; only a change in the switch may rebuild the
// schedule, or every save would push the first check another 30 seconds away.
function scheduleUpdateChecks() {
  if (!updater?.configured) return
  const enabled = readData().settings.autoUpdate !== false
  if (updateScheduleEnabled === enabled) return
  updateScheduleEnabled = enabled

  if (updateBootTimer) {
    clearTimeout(updateBootTimer)
    updateBootTimer = null
  }
  if (updateInterval) {
    clearInterval(updateInterval)
    updateInterval = null
  }
  if (!enabled) return
  updateBootTimer = setTimeout(() => {
    updateBootTimer = null
    updater.check()
  }, 30000)
  updateInterval = setInterval(() => updater.check(), 6 * 60 * 60 * 1000)
}

function backupInfo() {
  const list = []
  for (let generation = 0; generation <= BACKUP_GENERATIONS; generation += 1) {
    const file = backupPath(generation)
    try {
      const stat = fs.statSync(file)
      list.push({
        generation,
        name: path.basename(file),
        at: stat.mtimeMs,
        size: stat.size
      })
    } catch (error) {
      /* that generation has not been written yet */
    }
  }
  return list
}

function restoreBackup(generation) {
  const index = Number(generation)
  if (!Number.isInteger(index) || index < 0 || index > BACKUP_GENERATIONS) {
    return { ok: false, reason: 'That backup does not exist.' }
  }
  const file = backupPath(index)
  const copy = readBackupFile(file)
  if (!copy) return { ok: false, reason: 'That backup could not be read.' }
  if (!Array.isArray(copy.data.tasks)) {
    return { ok: false, reason: 'That backup is not a Casebook data file.' }
  }
  try {
    if (fs.existsSync(dataPath)) {
      const current = readDataIfPresent()
      if (current) {
        fs.writeFileSync(dataPath + '.before-restore', JSON.stringify({
          app: 'casebook', version: 1, at: Date.now(), data: current,
          drawer: readDrawerFile() || {}
        }))
      }
    }
  } catch (error) {
    /* a failed safety copy must not stop the requested restore */
  }
  if (!writeData(migrateData(copy.data))) {
    return { ok: false, reason: 'The current file is unreadable, so nothing was replaced.' }
  }
  rescheduleFromDisk()
  send({ type: 'resume', tasksChanged: true })
  logLine('[data] restored backup ' + path.basename(file))
  // The drawer can only be written by the desk. It is handed back with the
  // restored file so the notes, calendar and timetable the confirmation
  // names are put back too, not just the tasks in data.json.
  return { ok: true, drawer: copy.drawer }
}

// A short, task-free description for support. Task titles, notes and PDFs are
// deliberately absent; only counts and settings cross the boundary.
function diagnosticsText() {
  const data = readData()
  const status = updateSnapshot()
  const settings = data.settings || {}
  const tasks = data.tasks || []
  const open = tasks.filter((task) => !task.done && !task.deleted).length
  const done = tasks.filter((task) => task.done && !task.deleted).length
  let tail = ''
  try {
    tail = fs.readFileSync(logPath, 'utf8').slice(-4000)
  } catch (error) {
    tail = '(no log yet)'
  }
  const flags = [
    'notifications=' + (settings.notifications !== false),
    'sound=' + (settings.sound !== false),
    'useLocation=' + (settings.useLocation !== false),
    'reduceMotion=' + Boolean(settings.reduceMotion),
    'autoUpdate=' + (settings.autoUpdate !== false)
  ].join(' ')
  return [
    'Casebook ' + app.getVersion() + ' on ' + process.platform + ' ' + process.arch,
    'Electron ' + process.versions.electron + ', Chromium ' + process.versions.chrome,
    'Update: ' + status.state + ' | latest=' + (status.latest || '-') +
      ' | channel=' + readUpdateConfig().channel + ' | feed=' + (status.feed || 'none'),
    'Update id bucket: ' + updateRolloutBucket(),
    'Preferences: ' + flags,
    'Desk: ' + open + ' open, ' + done + ' filed, ' + tasks.length + ' total',
    'Reminders: ' + scheduled.length + ' armed' + (pausedUntil > Date.now() ? ', paused' : ''),
    '',
    'Recent log:',
    tail.trim()
  ].join('\n')
}

function registerQuickCapture() {
  if (process.platform !== 'win32') return
  const shortcut = 'CommandOrControl+Alt+C'
  try {
    const ok = globalShortcut.register(shortcut, () => {
      showWindow()
      send({ type: 'quick-add' })
    })
    logLine(ok
      ? '[shortcut] quick capture registered on ' + shortcut
      : '[shortcut] ' + shortcut + ' is already used by another application')
  } catch (error) {
    logLine('[shortcut] could not register: ' + error.message)
  }
}

/* --------------------------------------------------------------------------
   Window, tray
   -------------------------------------------------------------------------- */

function createWindow() {
  // The desk is drawn for a 1440×900 canvas. Open as large as the display
  // comfortably allows, and never smaller than the compact layout.
  const workArea = screen.getPrimaryDisplay().workAreaSize
  const width = Math.min(1440, Math.max(1100, workArea.width - 80))
  const height = Math.min(900, Math.max(720, workArea.height - 80))

  win = new BrowserWindow({
    width,
    height,
    minWidth: 1024,
    minHeight: 700,
    center: true,
    backgroundColor: '#0B0E11',
    title: 'Casebook',
    frame: false,
    thickFrame: true,
    hasShadow: true,
    autoHideMenuBar: true,
    show: false,
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // Tells the preload it may expose the driver's bridge. Normal runs
      // append nothing, so window.taskBridge has no testHook at all.
      additionalArguments: testHooks ? ['--casebook-test-hooks'] : []
    }
  })

  // The window only ever shows the local app. Any attempt to navigate away or
  // to open a second window is denied; plain web links go to the OS browser.
  const appUrl = isDev
    ? 'http://localhost:5173'
    : pathToFileURL(path.join(__dirname, '..', 'dist', 'index.html')).href

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })

  // A window coming back into view is a cheap moment to re-arm: the machine
  // may have slept while the window was hidden.
  win.on('focus', () => rescheduleFromDisk())

  win.webContents.on('will-navigate', (event, url) => {
    const allowed =
      url === appUrl ||
      url.startsWith(appUrl + '#') ||
      url.startsWith(appUrl + '?') ||
      (isDev && url.startsWith(appUrl + '/'))
    if (!allowed) event.preventDefault()
  })

  if (isDev) {
    win.loadURL('http://localhost:5173' + (isWarmup ? '?warmup=1' : ''))
  } else {
    win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'), isWarmup ? { query: { warmup: '1' } } : undefined)
  }

  if (isWarmup) {
    // The installer starts the app once, hidden, so Windows scans and caches
    // the Electron binary before the reader's first real launch. Quit as soon
    // as the renderer has painted; the timer is a safety net.
    const finish = () => {
      isQuitting = true
      app.quit()
    }
    win.once('ready-to-show', finish)
    setTimeout(finish, 20000)
  } else {
    win.once('ready-to-show', () => win.show())
  }

  win.on('close', (event) => {
    if (isQuitting) return
    event.preventDefault()
    win.hide()
  })

  win.on('focus', () => send({ type: 'resume' }))
  win.on('maximize', () => send({ type: 'window:maximized', value: true }))
  win.on('unmaximize', () => send({ type: 'window:maximized', value: false }))

  // The desk's room tone belongs to a window the reader can see. Minimising or
  // hiding to the tray tells the renderer to stop it; showing or restoring
  // tells it to pick the room back up.
  win.on('hide', () => send({ type: 'window:visible', value: false }))
  win.on('minimize', () => send({ type: 'window:visible', value: false }))
  win.on('show', () => send({ type: 'window:visible', value: true }))
  win.on('restore', () => send({ type: 'window:visible', value: true }))

  // Every road back to the desk goes through one of these: a hidden window is
  // shown again, or a minimised one is restored straight from the taskbar (which
  // never calls showWindow). The cover is replayed for both.
  win.on('show', () => {
    if (firstShow) {
      firstShow = false
      return
    }
    replayCasebook()
  })
  win.on('restore', replayCasebook)
}

function replayCasebook() {
  const now = Date.now()
  if (now - lastCasebookReplay < 600) return
  lastCasebookReplay = now
  send({ type: 'casebook:reopen' })
}

function showWindow() {
  if (!win || win.isDestroyed()) {
    createWindow()
    return
  }
  // Bringing the window back from the tray (or from a second launch) counts as
  // opening the app again, so the casebook is shut and swung open once more.
  // Minimised windows announce themselves through the 'restore' event instead.
  const reopening = !win.isVisible() && !win.isMinimized()
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
  if (reopening) replayCasebook()
}

function send(payload) {
  if (win && !win.isDestroyed()) win.webContents.send('action', payload)
}

// Kept separate from the Tray so the labels can be read back without a mouse.
function trayMenuTemplate() {
  const paused = pausedUntil > Date.now()
  const next = scheduled[0]
  const updateItems = updateTrayItems()
  const pausedLabel = 'Paused until ' + new Date(pausedUntil).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  return [
    { label: 'Open Casebook', click: showWindow },
    { type: 'separator' },
    {
      label: paused ? pausedLabel : next ? 'Next: ' + next.title : 'Nothing scheduled',
      enabled: false
    },
    { label: paused ? '' : next ? fmtFull(next.at, true) : '', enabled: false },
    { type: 'separator' },
    {
      label: paused ? 'Resume reminders' : 'Pause reminders for 1 hour',
      click: () => (pausedUntil > Date.now() ? resumeReminders() : pauseReminders(60))
    },
    { type: 'separator' },
    ...(updateItems.length ? [...updateItems, { type: 'separator' }] : []),
    {
      label: 'Quit',
      click: () => {
        isQuitting = true
        app.quit()
      }
    }
  ]
}

function updateTray() {
  if (!tray) return
  const next = scheduled[0]
  const paused = pausedUntil > Date.now()
  const pausedLabel = 'Paused until ' + new Date(pausedUntil).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  tray.setToolTip(paused
    ? 'Casebook — reminders ' + pausedLabel.toLowerCase()
    : next
      ? 'Casebook — next: ' + next.title + ' · ' + fmtFull(next.at, true)
      : 'Casebook — nothing scheduled')
  tray.setContextMenu(Menu.buildFromTemplate(trayMenuTemplate()))
}

function createTray() {
  const iconPath = path.join(__dirname, 'tray.png')
  const image = fs.existsSync(iconPath) ? nativeImage.createFromPath(iconPath) : nativeImage.createEmpty()
  tray = new Tray(image)
  tray.on('click', showWindow)
  updateTray()
}

/* --------------------------------------------------------------------------
   IPC
   -------------------------------------------------------------------------- */

// Every IPC call must come from the app's own top-level frame. The preload is
// the only intended caller; this keeps any other frame or injected script from
// driving file writes, PDF deletion or window controls.
function isTrustedSender(event) {
  if (!win || win.isDestroyed()) return false
  if (event.sender !== win.webContents) return false
  const frame = event.senderFrame
  // parent is null only for the top-level frame; subframes are not trusted.
  return !!frame && frame.parent === null
}

function handle(channel, listener) {
  ipcMain.handle(channel, (event, ...args) => {
    if (!isTrustedSender(event)) return null
    return listener(event, ...args)
  })
}

function registerIpc() {
  handle('data:load', () => readData())
  handle('data:backups', () => backupInfo())
  handle('data:drawer', (_event, snapshot) => saveDrawerSnapshot(snapshot))
  handle('data:restoreBackup', (_event, generation) => restoreBackup(generation))
  handle('app:diagnostics', () => {
    const text = diagnosticsText()
    clipboard.writeText(text)
    return { ok: true, text }
  })

  // The renderer's boot read. Synchronous on purpose: the desk renders from a
  // synchronous snapshot, and this is one small local file.
  ipcMain.on('data:loadSync', (event) => {
    event.returnValue = isTrustedSender(event) ? readDataIfPresent() : null
  })

  // The desk saves the tasks it owns. Anything else in the file (pdfs, meta)
  // is preserved, and the scheduler is rebuilt from whatever just landed.
  handle('data:save', (_event, patch) => {
    const saved = writeData(mergeData(readData(), patch))
    rescheduleFromDisk()
    // Only the update switch can change the update schedule. Every other save
    // leaves the timers alone, so the background check is never pushed back.
    if (patch && patch.settings && Object.prototype.hasOwnProperty.call(patch.settings, 'autoUpdate')) {
      scheduleUpdateChecks()
    }
    return saved
  })

  handle('pdf:read', (_event, id) => {
    try { return fs.readFileSync(pdfPath(id)) } catch (error) { return null }
  })
  handle('pdf:write', (_event, id, bytes) => {
    fs.mkdirSync(pdfDir, { recursive: true })
    fs.writeFileSync(pdfPath(id), Buffer.from(bytes))
    return true
  })
  handle('pdf:delete', (_event, id) => {
    try { fs.unlinkSync(pdfPath(id)) } catch (error) { /* already gone */ }
    try { fs.unlinkSync(pagesPath(id)) } catch (error) { /* already gone */ }
    return true
  })

  handle('pages:read', (_event, id) => {
    try {
      const pages = JSON.parse(fs.readFileSync(pagesPath(id), 'utf8'))
      return Array.isArray(pages) && pages.length ? pages : null
    } catch (error) {
      return null
    }
  })
  handle('pages:write', (_event, id, pages) => {
    if (!Array.isArray(pages) || !pages.length) return false
    fs.mkdirSync(pdfDir, { recursive: true })
    fs.writeFileSync(pagesPath(id), JSON.stringify(pages))
    return true
  })
  handle('pages:delete', (_event, id) => {
    try { fs.unlinkSync(pagesPath(id)) } catch (error) { /* already gone */ }
    return true
  })

  handle('reminders:set', (_event, list) => {
    setReminders(list)
    return true
  })
  handle('reminders:cancel', (_event, id) => {
    const timer = timers.get(id)
    if (timer) {
      clearTimeout(timer)
      timers.delete(id)
    }
    return true
  })
  handle('reminders:cancelAll', () => {
    clearTimers()
    return true
  })

  // Lines that fell due while the app was closed, read once at launch.
  handle('reminders:missed', () => missedAtBoot)
  handle('reminders:acknowledge', (_event, ids) => {
    const list = Array.isArray(ids) ? ids : []
    if (!list.length) return true
    const data = readData()
    data.tasks = acknowledgeMissed(data.tasks, list)
    missedAtBoot = []
    writeData(data)
    rescheduleFromDisk()
    // The renderer's copy lacks the new notifiedFor stamps; hand it the file.
    send({ type: 'resume', tasksChanged: true })
    return true
  })

  handle('app:openLog', () => {
    if (!logPath) return false
    shell.openPath(logPath)
    return true
  })

  // The renderer cannot write files, but it can describe a crash; the log is
  // the one place a reader can look after the window has gone.
  handle('app:log', (_event, level, message) => logRenderer(level, message))

  handle('updates:status', () => updateSnapshot())
  handle('updates:check', () => (updater ? updater.check() : updateSnapshot()))
  handle('updates:install', () => installUpdate())
  handle('updates:skip', () => {
    const current = updater?.snapshot()
    if (!current?.latest) return current || updateSnapshot()
    const data = readData()
    data.settings = { ...data.settings, skippedUpdateVersion: current.latest }
    writeData(data)
    return updater.skip()
  })

  // The driver's side of the app: a toast click, a tray menu item and a file
  // dialog, minus the OS in front of them. Registered only for --test-hooks,
  // and every call still passes the same sender check as the rest of the IPC.
  if (testHooks) {
    handle('debug:testHook', (_event, name, args) => {
      switch (name) {
        case 'openTask':
          // Exactly what notification.on('click') posts.
          send(openTaskPayload({ taskId: args?.taskId, title: args?.title || '' }))
          return true
        case 'pause':
          pauseReminders(Number(args?.minutes) || 60)
          return true
        case 'resume':
          resumeReminders()
          return true
        case 'tray':
          return {
            pausedUntil: pausedUntil > Date.now() ? pausedUntil : 0,
            scheduled: scheduled.length,
            labels: trayMenuTemplate().map((item) => item.label).filter(Boolean)
          }
        case 'dialogPath': {
          const requested = typeof args?.path === 'string' && args.path ? path.resolve(args.path) : null
          testDialogPath = requested && withinTestArea(requested) ? requested : null
          return testDialogPath
        }
        case 'notifications':
          try {
            return fs.readFileSync(notifyLogPath, 'utf8')
              .trim().split('\n').filter(Boolean).map((line) => JSON.parse(line))
          } catch (error) {
            return []
          }
        case 'dataPath':
          return dataPath
        case 'bootState':
          return { dataFileAtBoot: bootDataFile }
        case 'backups':
          return [0, 1, 2]
            .map((generation) => path.basename(backupPath(generation)))
            .filter((name) => fs.existsSync(path.join(dataDir(), name)))
        case 'backupNow':
          try {
            return writeRollingBackup()
          } catch (error) {
            return false
          }
        case 'shortcut':
          return globalShortcut.isRegistered('CommandOrControl+Alt+C')
        case 'quickCapture':
          send({ type: 'quick-add' })
          return true
        case 'quit':
          // The tray's Quit, without the menu. A clean shutdown is what commits
          // the renderer's drawer to the profile; a kill would leave the
          // previous session's notes and calendar on disk.
          isQuitting = true
          app.quit()
          return true
        default:
          return null
      }
    })
  }

  handle('reminder:toggle', (_event, { checked }) => {
    const data = readData()
    data.settings.notifications = checked
    writeData(data)
    rescheduleFromDisk()
    return true
  })

  handle('notify', (_event, options) => {
    if (!Notification.isSupported()) return false
    const notification = new Notification({
      title: options?.title || 'Casebook',
      body: options?.body || '',
      icon: path.join(__dirname, '..', 'build', 'icon.png')
    })
    notification.on('click', showWindow)
    notification.show()
    recordNotification({ kind: 'notify', title: options?.title || '', body: options?.body || '' })
    return true
  })

  handle('file:save', async (_event, options) => {
    // The driver sets a path instead of opening a dialog; the bytes written are
    // still exactly what the renderer produced.
    const testTarget = testFileTarget()
    if (testTarget) {
      fs.writeFileSync(testTarget, Buffer.from(options?.bytes || []))
      return { ok: true, method: 'test', path: testTarget }
    }
    const result = await dialog.showSaveDialog(win, {
      title: 'Save',
      defaultPath: options?.name || 'casebook-backup.json'
    })
    if (result.canceled || !result.filePath) return { ok: false, method: 'cancelled' }
    fs.writeFileSync(result.filePath, Buffer.from(options?.bytes || []))
    return { ok: true, method: 'dialog', path: result.filePath }
  })

  handle('file:pick', async (_event, options) => {
    const testTarget = testFileTarget()
    if (testTarget) {
      try {
        const bytes = fs.readFileSync(testTarget)
        return { name: path.basename(testTarget), type: 'application/json', data: bytes.toString('base64') }
      } catch (error) {
        return null
      }
    }
    const result = await dialog.showOpenDialog(win, {
      title: 'Choose a file',
      properties: ['openFile'],
      filters: [
        { name: 'Backups', extensions: ['json'] },
        { name: 'PDF', extensions: ['pdf'] },
        { name: 'All files', extensions: ['*'] }
      ]
    })
    if (result.canceled || !result.filePaths.length) return null
    const filePath = result.filePaths[0]
    const bytes = fs.readFileSync(filePath)
    return {
      name: path.basename(filePath),
      type: filePath.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'application/json',
      data: bytes.toString('base64')
    }
  })

  handle('shell:open', (_event, url) => {
    if (typeof url !== 'string' || !/^https?:/i.test(url)) return { ok: false }
    shell.openExternal(url)
    return { ok: true }
  })

  handle('app:info', () => ({
    scheduled: scheduled.length,
    pausedUntil: pausedUntil > Date.now() ? pausedUntil : 0,
    startAtLogin: app.getLoginItemSettings().openAtLogin
  }))

  handle('app:startAtLogin', (_event, enabled) => {
    app.setLoginItemSettings({ openAtLogin: !!enabled, openAsHidden: true })
    return app.getLoginItemSettings().openAtLogin
  })

  handle('window:minimize', () => {
    if (win && !win.isDestroyed()) win.minimize()
  })

  handle('window:toggleMaximize', () => {
    if (!win || win.isDestroyed()) return false
    if (win.isMaximized()) win.unmaximize()
    else win.maximize()
    return win.isMaximized()
  })

  handle('window:isMaximized', () => {
    if (!win || win.isDestroyed()) return false
    return win.isMaximized()
  })

  handle('window:close', () => {
    if (win && !win.isDestroyed()) win.close()
  })

  handle('app:quit', () => {
    isQuitting = true
    app.quit()
  })
}

/* --------------------------------------------------------------------------
   Lifecycle
   -------------------------------------------------------------------------- */

/* --------------------------------------------------------------------------
   Crash diagnostics
   -------------------------------------------------------------------------- */

function describeError(value) {
  if (value instanceof Error) return value.stack || value.message
  if (value && typeof value === 'object') {
    try { return JSON.stringify(value) } catch (error) { return String(value) }
  }
  return String(value ?? 'unknown error')
}

// A failure inside the shell is written to casebook.log before anything else
// happens, so "it closed by itself" leaves a line behind.
process.on('uncaughtException', (error) => logLine('[crash] uncaught exception: ' + describeError(error)))
process.on('unhandledRejection', (reason) => logLine('[crash] unhandled rejection: ' + describeError(reason)))
app.on('render-process-gone', (_event, _contents, details) => {
  logLine('[crash] renderer gone: ' + details.reason + ' (exit ' + details.exitCode + ')')
})
app.on('child-process-gone', (_event, details) => {
  logLine('[crash] ' + details.type + ' process gone: ' + details.reason + ' (exit ' + details.exitCode + ')')
})

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => showWindow())

  app.whenReady().then(() => {
    dataPath = path.join(app.getPath('userData'), 'data.json')
    pdfDir = path.join(app.getPath('userData'), 'pdfs')
    logPath = path.join(app.getPath('userData'), 'casebook.log')
    notifyLogPath = path.join(app.getPath('userData'), 'notifications.jsonl')
    fs.mkdirSync(pdfDir, { recursive: true })

    keepLaunchCopy()
    // Read before the renderer's mount save can touch the file: an unreadable
    // file is quarantined here, and missed lines are counted from the file as
    // it was left at the last quit.
    const bootData = readDataIfPresent()
    missedAtBoot = missedTasks(
      (bootData?.tasks || []).map(normalizeTask).filter(Boolean),
      Date.now()
    ).map((task) => ({ id: task.id, title: task.title, dueAt: task.dueAt }))

    if (process.platform === 'win32') app.setAppUserModelId('app.casebook.desktop')

    // The weather dial asks the OS for a position so it can show the right
    // city. Only that permission is granted; everything else stays denied.
    // Both handlers are required: the check handler answers queries, while the
    // request handler is what Chromium consults when a page actually asks.
    const locationPermission = (permission) => (
      permission === 'geolocation' || permission === 'geolocation-approximate'
    )
    session.defaultSession.setPermissionCheckHandler((_contents, permission) => locationPermission(permission))
    session.defaultSession.setPermissionRequestHandler((_contents, permission, callback) => {
      callback(locationPermission(permission))
    })

    // Start with Windows is on by default the first time the desk runs. A
    // marker keeps that decision from being repeated after the reader has
    // chosen otherwise; an explicit "off" in the data file is also respected.
    try {
      const marker = path.join(app.getPath('userData'), 'start-at-login-default-set')
      if (!fs.existsSync(marker) && bootData?.settings?.startAtLogin !== false) {
        app.setLoginItemSettings({ openAtLogin: true, openAsHidden: true })
        fs.writeFileSync(marker, '1')
      }
    } catch (error) {
      logLine('[start-at-login] default could not be set: ' + error.message)
    }

    registerIpc()
    createWindow()
    if (!isWarmup) createTray()
    setupUpdater()
    // Every boot-time writer has now had its turn, and main's event loop has
    // not yet served the renderer's first read or save. Record what the boot
    // path left behind so the first-run driver can check it without racing.
    bootDataFile = fs.existsSync(dataPath)
    if (!isWarmup) registerQuickCapture()
    rescheduleFromDisk()

    // setTimeout does not survive a suspended machine or a clock change, so
    // the plan is rebuilt from the file whenever the machine comes back.
    powerMonitor.on('resume', () => rescheduleFromDisk())
    powerMonitor.on('unlock-screen', () => rescheduleFromDisk())

    app.on('activate', () => showWindow())
  })

  app.on('before-quit', () => {
    isQuitting = true
  })

  app.on('will-quit', () => {
    try { globalShortcut.unregisterAll() } catch (error) { /* already gone */ }
  })

  // Keep running in the tray when all windows are closed.
  app.on('window-all-closed', () => {})
}