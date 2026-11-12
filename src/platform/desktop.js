// Electron adapter. Everything goes through the preload bridge; the scheduler
// itself lives in the main process so it fires with the window closed.

import { createFileStorage } from '../storage/file.js'

export function createDesktopPlatform(bridge) {
  const storage = createFileStorage(bridge)
  let actionHandler = null
  let resumeHandler = null

  bridge.onAction((payload) => {
    if (!payload) return
    if (payload.type === 'resume') {
      resumeHandler?.()
      return
    }
    actionHandler?.({ action: payload.action, taskId: payload.taskId, source: 'os' })
  })

  function base64ToBytes(base64) {
    const binary = atob(base64)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
    return bytes
  }

  return {
    id: 'desktop',
    label: 'Windows',
    storage,
    capabilities: {
      nativeNotifications: true,
      fileSystem: true,
      share: false,
      exactAlarms: true,
      background: true
    },

    async init() {
      const info = await bridge.info?.()
      if (info?.startAtLogin !== undefined) this._startAtLogin = info.startAtLogin
    },

    onAction(handler) {
      actionHandler = handler
    },

    onResume(handler) {
      resumeHandler = handler
      window.addEventListener('focus', () => resumeHandler?.())
    },

    async notificationState() {
      return { supported: true, permission: 'granted' }
    },

    async requestNotifications() {
      return 'granted'
    },

    async scheduleReminders(reminders) {
      await bridge.setReminders(reminders)
      return true
    },

    async cancelReminder(id) {
      await bridge.cancelReminder(id)
    },

    async cancelAll() {
      await bridge.cancelAll()
    },

    async showNotification(options) {
      return bridge.notify(options)
    },

    async saveFile({ name, blob }) {
      const buffer = await blob.arrayBuffer()
      return bridge.saveFile({ name, bytes: Array.from(new Uint8Array(buffer)) })
    },

    async pickFile({ accept = 'application/json' } = {}) {
      const result = await bridge.pickFile({ accept })
      if (!result) return null
      const bytes = base64ToBytes(result.data)
      return new File([bytes], result.name, { type: result.type || 'application/octet-stream' })
    },

    async shareFile({ name, blob }) {
      // Windows has no system share sheet for arbitrary files; saving is the
      // equivalent action and keeps behaviour predictable.
      return this.saveFile({ name, blob })
    },

    async openExternal(url) {
      return bridge.openExternal(url)
    },

    async setStartAtLogin(enabled) {
      return bridge.setStartAtLogin(!!enabled)
    },

    async diagnostics() {
      const info = await bridge.info?.()
      return {
        platform: 'desktop',
        permission: 'granted',
        exactAlarm: 'not-needed',
        battery: 'not-needed',
        scheduled: info?.scheduled ?? 0,
        notes: [
          'Reminders are scheduled by the background process, so they fire with the window closed.',
          'Keep the app running in the tray. Start at login is available in Settings.'
        ]
      }
    },

    async quit() {
      await bridge.quit()
    }
  }
}
