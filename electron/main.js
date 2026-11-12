// Electron main process. The scheduler lives here, not in the renderer, so
// reminders fire with the window closed. Data is one JSON document in
// userData, written atomically; PDFs are separate files.

import { app, BrowserWindow, Tray, Menu, Notification, ipcMain, dialog, shell, nativeImage } from 'electron'
import path from 'node:path'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

import { buildSchedule, MAX_SCHEDULED } from '../src/reminders/plan.js'
import { normalizeTask, nextOccurrenceTask } from '../src/model.js'
import { nextOccurrence } from '../src/recurrence.js'
import { fmtFull } from '../src/dates.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const isDev = process.argv.includes('--dev')

// The npm package is "task-reminder", but the app is "Tasks". Pin userData so
// data lands in %APPDATA%/Tasks on Windows instead of the package name.
app.setName('Tasks')
app.setPath('userData', path.join(app.getPath('appData'), 'Tasks'))

let win = null
let tray = null
let isQuitting = false
let timers = new Map()
let scheduled = []
let dataPath = ''
let pdfDir = ''

/* --------------------------------------------------------------------------
   Data (atomic writes)
   -------------------------------------------------------------------------- */

function dataDir() {
  return app.getPath('userData')
}

function readData() {
  try {
    const raw = fs.readFileSync(dataPath, 'utf8')
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed.tasks)) parsed.tasks = []
    if (!Array.isArray(parsed.pdfs)) parsed.pdfs = []
    if (!parsed.meta || typeof parsed.meta !== 'object') parsed.meta = {}
    if (!parsed.settings || typeof parsed.settings !== 'object') parsed.settings = {}
    return parsed
  } catch (error) {
    return { tasks: [], settings: {}, meta: {}, pdfs: [] }
  }
}

function writeData(data) {
  fs.mkdirSync(dataDir(), { recursive: true })
  const tmp = dataPath + '.tmp'
  const fd = fs.openSync(tmp, 'w')
  try {
    fs.writeFileSync(fd, JSON.stringify(data))
    fs.fsyncSync(fd)
  } finally {
    fs.closeSync(fd)
  }
  fs.renameSync(tmp, dataPath)
}

function pdfPath(id) {
  return path.join(pdfDir, String(id).replace(/[^a-zA-Z0-9_-]/g, '') + '.pdf')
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

function rescheduleFromDisk() {
  const data = readData()
  const tasks = data.tasks.map(normalizeTask).filter(Boolean)
  setReminders(buildSchedule(tasks, { now: Date.now(), settings: data.settings }))
}

function fireReminder(reminder) {
  if (!Notification.isSupported()) return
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

  // Actions are macOS-only in Electron; Windows users click through to the app.
  notification.on('action', (_event, index) => {
    applyAction(index === 0 ? 'done' : 'snooze', reminder.taskId)
  })
  notification.on('click', () => {
    showWindow()
    send({ type: 'action', action: 'open', taskId: reminder.taskId })
  })
  notification.show()
  rescheduleFromDisk()
}

function applyAction(action, taskId) {
  if (!taskId) return
  const data = readData()
  const task = data.tasks.find((item) => item.id === taskId)
  if (!task) return
  const now = Date.now()

  if (action === 'done') {
    task.done = true
    task.doneAt = now
    task.snoozeUntil = 0
    if (task.repeat && Array.isArray(data.tasks)) {
      const counted = { ...task.repeat, occurrencesDone: (task.repeat.occurrencesDone || 0) + 1 }
      const nextAt = nextOccurrence(task.dueAt, counted)
      if (nextAt !== null) {
        const next = nextOccurrenceTask(normalizeTask(task), nextAt, now)
        if (next) data.tasks.push(next)
      }
    }
  } else if (action === 'snooze') {
    const minutes = typeof data.settings.defaultSnooze === 'number' ? data.settings.defaultSnooze : 15
    task.snoozeUntil = now + minutes * 60000
    task.notifiedFor = null
  }

  writeData(data)
  rescheduleFromDisk()
  // The renderer holds an in-memory copy; ask it to reload from disk.
  send({ type: 'resume' })
}

/* --------------------------------------------------------------------------
   Window, tray
   -------------------------------------------------------------------------- */

function createWindow() {
  win = new BrowserWindow({
    width: 920,
    height: 820,
    minWidth: 360,
    minHeight: 480,
    backgroundColor: '#fafafa',
    title: 'Tasks',
    autoHideMenuBar: true,
    show: false,
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })

  if (isDev) win.loadURL('http://localhost:5173')
  else win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'))

  win.once('ready-to-show', () => win.show())

  win.on('close', (event) => {
    if (isQuitting) return
    event.preventDefault()
    win.hide()
  })

  win.on('focus', () => send({ type: 'resume' }))
}

function showWindow() {
  if (!win || win.isDestroyed()) {
    createWindow()
    return
  }
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

function send(payload) {
  if (win && !win.isDestroyed()) win.webContents.send('action', payload)
}

function updateTray() {
  if (!tray) return
  const next = scheduled[0]
  const tooltip = next
    ? 'Tasks — next: ' + next.title + ' · ' + fmtFull(next.at, true)
    : 'Tasks — nothing scheduled'
  tray.setToolTip(tooltip)
  const menu = Menu.buildFromTemplate([
    { label: 'Open Tasks', click: showWindow },
    { type: 'separator' },
    { label: next ? 'Next: ' + next.title : 'Nothing scheduled', enabled: false },
    { label: next ? fmtFull(next.at, true) : '', enabled: false },
    { type: 'separator' },
    {
      label: 'Quit',
      click: () => {
        isQuitting = true
        app.quit()
      }
    }
  ])
  tray.setContextMenu(menu)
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

function registerIpc() {
  ipcMain.handle('data:load', () => readData())
  ipcMain.handle('data:save', (_event, data) => {
    writeData(data)
    rescheduleFromDisk()
    return true
  })

  ipcMain.handle('pdf:read', (_event, id) => {
    try { return fs.readFileSync(pdfPath(id)) } catch (error) { return null }
  })
  ipcMain.handle('pdf:write', (_event, id, bytes) => {
    fs.mkdirSync(pdfDir, { recursive: true })
    fs.writeFileSync(pdfPath(id), Buffer.from(bytes))
    return true
  })
  ipcMain.handle('pdf:delete', (_event, id) => {
    try { fs.unlinkSync(pdfPath(id)) } catch (error) { /* already gone */ }
    return true
  })

  ipcMain.handle('reminders:set', (_event, list) => {
    setReminders(list)
    return true
  })
  ipcMain.handle('reminders:cancel', (_event, id) => {
    const timer = timers.get(id)
    if (timer) {
      clearTimeout(timer)
      timers.delete(id)
    }
    return true
  })
  ipcMain.handle('reminders:cancelAll', () => {
    clearTimers()
    return true
  })

  ipcMain.handle('notify', (_event, options) => {
    if (!Notification.isSupported()) return false
    const notification = new Notification({
      title: options?.title || 'Tasks',
      body: options?.body || '',
      icon: path.join(__dirname, '..', 'build', 'icon.png')
    })
    notification.on('click', showWindow)
    notification.show()
    return true
  })

  ipcMain.handle('file:save', async (_event, options) => {
    const result = await dialog.showSaveDialog(win, {
      title: 'Save',
      defaultPath: options?.name || 'tasks-backup.json'
    })
    if (result.canceled || !result.filePath) return { ok: false, method: 'cancelled' }
    fs.writeFileSync(result.filePath, Buffer.from(options?.bytes || []))
    return { ok: true, method: 'dialog', path: result.filePath }
  })

  ipcMain.handle('file:pick', async (_event, options) => {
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

  ipcMain.handle('shell:open', (_event, url) => {
    if (typeof url === 'string' && /^https?:/i.test(url)) shell.openExternal(url)
    return { ok: true }
  })

  ipcMain.handle('app:info', () => ({
    scheduled: scheduled.length,
    startAtLogin: app.getLoginItemSettings().openAtLogin
  }))

  ipcMain.handle('app:startAtLogin', (_event, enabled) => {
    app.setLoginItemSettings({ openAtLogin: !!enabled, openAsHidden: true })
    return app.getLoginItemSettings().openAtLogin
  })

  ipcMain.handle('app:quit', () => {
    isQuitting = true
    app.quit()
  })
}

/* --------------------------------------------------------------------------
   Lifecycle
   -------------------------------------------------------------------------- */

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => showWindow())

  app.whenReady().then(() => {
    dataPath = path.join(app.getPath('userData'), 'data.json')
    pdfDir = path.join(app.getPath('userData'), 'pdfs')
    fs.mkdirSync(pdfDir, { recursive: true })

    if (process.platform === 'win32') app.setAppUserModelId('app.taskreminder.desktop')

    registerIpc()
    createWindow()
    createTray()
    rescheduleFromDisk()

    app.on('activate', () => showWindow())
  })

  app.on('before-quit', () => {
    isQuitting = true
  })

  // Keep running in the tray when all windows are closed.
  app.on('window-all-closed', () => {})
}
