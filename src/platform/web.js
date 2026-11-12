// Browser adapter. Works as a normal web page and as the installed PWA.
// No Capacitor or Electron API is touched here.

import { createIdbStorage } from '../storage/idb.js'

const TIMER_LIMIT = 2147483647

export function createWebPlatform() {
  const storage = createIdbStorage()
  const timers = new Map()
  let actionHandler = null
  let resumeHandler = null

  function notifyPermission() {
    if (typeof Notification === 'undefined') return 'unsupported'
    return Notification.permission
  }

  async function showNotification(options = {}) {
    if (notifyPermission() !== 'granted') return false
    const { title, body, taskId } = options
    try {
      const registration = await navigator.serviceWorker?.getRegistration?.()
      if (registration && typeof registration.showNotification === 'function') {
        await registration.showNotification(title, {
          body,
          tag: taskId ? 'task-' + taskId : 'task-reminder',
          data: { taskId },
          silent: true
        })
        return true
      }
      const notification = new Notification(title, {
        body,
        tag: taskId ? 'task-' + taskId : 'task-reminder',
        silent: true
      })
      notification.onclick = () => {
        window.focus()
        notification.close()
        actionHandler?.({ action: 'open', taskId })
      }
      return true
    } catch (error) {
      return false
    }
  }

  return {
    id: 'web',
    label: 'Web',
    storage,
    capabilities: {
      nativeNotifications: typeof Notification !== 'undefined',
      fileSystem: false,
      share: typeof navigator !== 'undefined' && typeof navigator.share === 'function',
      exactAlarms: false,
      background: false
    },

    async init() {},

    onAction(handler) {
      actionHandler = handler
    },

    onResume(handler) {
      resumeHandler = handler
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) resumeHandler?.()
      })
      window.addEventListener('focus', () => resumeHandler?.())
    },

    async notificationState() {
      return { supported: typeof Notification !== 'undefined', permission: notifyPermission() }
    },

    async requestNotifications() {
      if (typeof Notification === 'undefined') return 'unsupported'
      let result = 'denied'
      try {
        result = await Notification.requestPermission()
      } catch (error) {
        result = 'denied'
      }
      return result
    },

    async scheduleReminders(reminders, { onFire } = {}) {
      timers.forEach((timer) => clearTimeout(timer))
      timers.clear()
      const now = Date.now()
      for (const reminder of reminders) {
        const delay = reminder.at - now
        if (delay < 0 || delay > TIMER_LIMIT) continue
        timers.set(reminder.id, setTimeout(() => {
          timers.delete(reminder.id)
          onFire?.(reminder)
        }, delay))
      }
      return true
    },

    async cancelReminder(id) {
      const timer = timers.get(id)
      if (timer) {
        clearTimeout(timer)
        timers.delete(id)
      }
    },

    async cancelAll() {
      timers.forEach((timer) => clearTimeout(timer))
      timers.clear()
    },

    showNotification,

    async saveFile({ name, blob }) {
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = name
      document.body.appendChild(link)
      link.click()
      link.remove()
      setTimeout(() => URL.revokeObjectURL(url), 4000)
      return { ok: true, method: 'download' }
    },

    async pickFile({ accept = '' } = {}) {
      return new Promise((resolve) => {
        const input = document.createElement('input')
        input.type = 'file'
        input.accept = accept
        input.style.position = 'fixed'
        input.style.left = '-9999px'
        input.addEventListener('change', () => {
          const file = input.files && input.files[0] ? input.files[0] : null
          input.remove()
          resolve(file)
        })
        input.addEventListener('cancel', () => {
          input.remove()
          resolve(null)
        })
        document.body.appendChild(input)
        input.click()
      })
    },

    async shareFile({ name, blob, mime = 'application/octet-stream' }) {
      try {
        const file = new File([blob], name, { type: mime })
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title: name })
          return { ok: true, method: 'share' }
        }
      } catch (error) {
        if (error && error.name === 'AbortError') return { ok: false, method: 'cancelled' }
      }
      return this.saveFile({ name, blob })
    },

    async openExternal(url) {
      window.open(url, '_blank', 'noopener,noreferrer')
      return { ok: true }
    },

    async diagnostics() {
      return {
        platform: 'web',
        permission: notifyPermission(),
        exactAlarm: 'unsupported',
        battery: 'unsupported',
        scheduled: timers.size,
        notes: ['Browsers only fire reminders while a tab is open or while the installed PWA is running.']
      }
    },

    async quit() {}
  }
}
