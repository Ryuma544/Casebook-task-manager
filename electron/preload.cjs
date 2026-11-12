// Preload (CommonJS so it works with "type": "module" in package.json).
// The renderer only ever sees the functions below, never Node or Electron.

const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('taskBridge', {
  load: () => ipcRenderer.invoke('data:load'),
  save: (data) => ipcRenderer.invoke('data:save', data),
  readPdf: (id) => ipcRenderer.invoke('pdf:read', id),
  writePdf: (id, bytes) => ipcRenderer.invoke('pdf:write', id, bytes),
  deletePdf: (id) => ipcRenderer.invoke('pdf:delete', id),
  setReminders: (list) => ipcRenderer.invoke('reminders:set', list),
  cancelReminder: (id) => ipcRenderer.invoke('reminders:cancel', id),
  cancelAll: () => ipcRenderer.invoke('reminders:cancelAll'),
  notify: (options) => ipcRenderer.invoke('notify', options),
  saveFile: (options) => ipcRenderer.invoke('file:save', options),
  pickFile: (options) => ipcRenderer.invoke('file:pick', options),
  openExternal: (url) => ipcRenderer.invoke('shell:open', url),
  info: () => ipcRenderer.invoke('app:info'),
  setStartAtLogin: (enabled) => ipcRenderer.invoke('app:startAtLogin', enabled),
  quit: () => ipcRenderer.invoke('app:quit'),

  onAction: (handler) => {
    const listener = (_event, payload) => handler(payload)
    ipcRenderer.on('action', listener)
    return () => ipcRenderer.removeListener('action', listener)
  }
})
