// Preload (CommonJS so it works with "type": "module" in package.json).
// The renderer only ever sees the functions below, never Node or Electron.

const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('taskBridge', {
  load: () => ipcRenderer.invoke('data:load'),
  // Read once at start-up. The desk is rendered synchronously, so the file
  // has to be in hand before React mounts; a small local JSON read is cheap.
  loadSync: () => ipcRenderer.sendSync('data:loadSync'),
  save: (data) => ipcRenderer.invoke('data:save', data),
  readPdf: (id) => ipcRenderer.invoke('pdf:read', id),
  writePdf: (id, bytes) => ipcRenderer.invoke('pdf:write', id, bytes),
  deletePdf: (id) => ipcRenderer.invoke('pdf:delete', id),
  readPages: (id) => ipcRenderer.invoke('pages:read', id),
  writePages: (id, pages) => ipcRenderer.invoke('pages:write', id, pages),
  deletePages: (id) => ipcRenderer.invoke('pages:delete', id),
  notify: (options) => ipcRenderer.invoke('notify', options),
  info: () => ipcRenderer.invoke('app:info'),
  startAtLogin: (enabled) => ipcRenderer.invoke('app:startAtLogin', enabled),
  missed: () => ipcRenderer.invoke('reminders:missed'),
  acknowledgeMissed: (ids) => ipcRenderer.invoke('reminders:acknowledge', ids),
  openLog: () => ipcRenderer.invoke('app:openLog'),
  // A description of a renderer crash, written to the same log by the shell.
  log: (level, message) => ipcRenderer.invoke('app:log', level, message),
  updatesStatus: () => ipcRenderer.invoke('updates:status'),
  checkForUpdates: () => ipcRenderer.invoke('updates:check'),
  installUpdate: () => ipcRenderer.invoke('updates:install'),
  skipUpdate: () => ipcRenderer.invoke('updates:skip'),
  diagnostics: () => ipcRenderer.invoke('app:diagnostics'),
  backups: () => ipcRenderer.invoke('data:backups'),
  // The notes, calendar, exams and timetable only live in localStorage; hand
  // them to the shell so a rolling copy can hold the whole desk.
  saveDrawer: (snapshot) => ipcRenderer.invoke('data:drawer', snapshot),
  restoreBackup: (generation) => ipcRenderer.invoke('data:restoreBackup', generation),
  saveFile: (options) => ipcRenderer.invoke('file:save', options),
  pickFile: () => ipcRenderer.invoke('file:pick'),
  // Present only when main appends the switch to this frame's argv, which it
  // does solely for a --test-hooks launch.
  ...(Array.isArray(process.argv) && process.argv.includes('--casebook-test-hooks')
    ? { testHook: (name, args) => ipcRenderer.invoke('debug:testHook', name, args) }
    : {}),
  reminderToggle: (checked) => ipcRenderer.invoke('reminder:toggle', { checked }),

  windowControls: {
    minimize: () => ipcRenderer.invoke('window:minimize'),
    toggleMaximize: () => ipcRenderer.invoke('window:toggleMaximize'),
    isMaximized: () => ipcRenderer.invoke('window:isMaximized'),
    close: () => ipcRenderer.invoke('window:close')
  },

  onAction: (handler) => {
    const listener = (_event, payload) => handler(payload)
    ipcRenderer.on('action', listener)
    return () => ipcRenderer.removeListener('action', listener)
  }
})