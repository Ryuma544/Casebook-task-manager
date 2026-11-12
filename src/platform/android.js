// Android adapter. The only file that imports Capacitor plugins, so no UI code
// ever depends on them. Reminders are handed to the OS, which fires them with
// the app closed; the app only keeps the next 60 scheduled.

import { Capacitor } from '@capacitor/core'
import { createIdbStorage } from '../storage/idb.js'

const CHANNEL_ID = 'task-reminders'
const ACTION_TYPE = 'TASK_REMINDER'
const MAX_BYTES = 20 * 1024 * 1024

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1] || '')
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

function base64ToBytes(base64) {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

export function createAndroidPlatform() {
  const storage = createIdbStorage()
  let LocalNotifications = null
  let Share = null
  let Filesystem = null
  let Directory = null
  let actionHandler = null
  let resumeHandler = null
  let listenersReady = null
  let scheduledIds = new Set()

  async function plugins() {
    if (!LocalNotifications) {
      const notifications = await import('@capacitor/local-notifications')
      const share = await import('@capacitor/share')
      const fs = await import('@capacitor/filesystem')
      LocalNotifications = notifications.LocalNotifications
      Share = share.Share
      Filesystem = fs.Filesystem
      Directory = fs.Directory
    }
    return { LocalNotifications, Share, Filesystem, Directory }
  }

  async function ensureChannel() {
    try {
      await LocalNotifications.createChannel({
        id: CHANNEL_ID,
        name: 'Task reminders',
        description: 'Task due times and snoozes',
        importance: 5,
        visibility: 1,
        sound: 'default',
        vibration: true,
        lights: true,
        lightColor: '#4c5bd4'
      })
    } catch (error) {
      /* channel already exists or not supported */
    }
  }

  async function registerActions() {
    try {
      await LocalNotifications.registerActionTypes({
        types: [{
          id: ACTION_TYPE,
          actions: [
            { id: 'done', title: 'Done' },
            { id: 'snooze', title: 'Snooze' }
          ]
        }]
      })
    } catch (error) {
      /* older Android versions may not support action types */
    }
  }

  async function ensureListeners() {
    if (listenersReady) return listenersReady
    listenersReady = (async () => {
      const { LocalNotifications: LN } = await plugins()
      await LN.addListener('localNotificationActionPerformed', (event) => {
        const taskId = event?.notification?.extra?.taskId
        const actionId = event?.actionId
        actionHandler?.({
          action: actionId === 'done' ? 'done' : actionId === 'snooze' ? 'snooze' : 'open',
          taskId,
          source: 'os'
        })
      })
      try {
        const { App } = await import('@capacitor/app')
        App.addListener('resume', () => resumeHandler?.())
        App.addListener('appStateChange', (state) => {
          if (state.isActive) resumeHandler?.()
        })
      } catch (error) {
        /* app plugin unavailable */
      }
    })()
    return listenersReady
  }

  async function permissionState() {
    try {
      const status = await LocalNotifications.checkPermissions()
      return status.display || status.notifications || 'prompt'
    } catch (error) {
      return 'unknown'
    }
  }

  async function exactAlarmState() {
    try {
      const status = await LocalNotifications.checkExactNotificationSetting()
      return status.exact_alarm || 'unknown'
    } catch (error) {
      return 'unknown'
    }
  }

  return {
    id: 'android',
    label: 'Android',
    storage,
    capabilities: {
      nativeNotifications: true,
      fileSystem: true,
      share: true,
      exactAlarms: true,
      background: true
    },

    async init() {
      await plugins()
      await ensureChannel()
      await registerActions()
      await ensureListeners()
    },

    onAction(handler) {
      actionHandler = handler
    },

    onResume(handler) {
      resumeHandler = handler
    },

    async notificationState() {
      return { supported: true, permission: await permissionState() }
    },

    async requestNotifications() {
      await plugins()
      try {
        const status = await LocalNotifications.requestPermissions()
        const display = status.display || status.notifications
        if (display === 'granted') {
          try {
            const exact = await LocalNotifications.checkExactNotificationSetting()
            if (exact.exact_alarm !== 'granted') {
              await LocalNotifications.changeExactNotificationSetting()
            }
          } catch (error) {
            /* user must allow exact alarms manually */
          }
        }
        return display
      } catch (error) {
        return 'denied'
      }
    },

    async scheduleReminders(reminders) {
      await plugins()
      await ensureChannel()
      try {
        // Cancel only this app's notifications, then schedule the fresh window.
        const pending = await LocalNotifications.getPending()
        const ours = (pending.notifications || []).filter((item) =>
          scheduledIds.has(item.id) || !item.extra || item.extra.app === 'tasks'
        )
        if (ours.length) {
          await LocalNotifications.cancel({ notifications: ours.map((item) => ({ id: item.id })) })
        }
      } catch (error) {
        /* nothing pending */
      }

      scheduledIds = new Set()
      if (!reminders.length) return true

      const notifications = reminders.map((reminder) => ({
        id: reminder.id,
        title: reminder.title,
        body: reminder.body,
        channelId: CHANNEL_ID,
        actionTypeId: ACTION_TYPE,
        autoCancel: true,
        ongoing: false,
        extra: { app: 'tasks', taskId: reminder.taskId },
        schedule: { at: new Date(reminder.at), allowWhileIdle: true }
      }))

      try {
        await LocalNotifications.schedule({ notifications })
        scheduledIds = new Set(notifications.map((item) => item.id))
        return true
      } catch (error) {
        console.warn('Android could not schedule reminders', error)
        return false
      }
    },

    async cancelReminder(id) {
      await plugins()
      try {
        await LocalNotifications.cancel({ notifications: [{ id }] })
        scheduledIds.delete(id)
      } catch (error) {
        /* already gone */
      }
    },

    async cancelAll() {
      await plugins()
      try {
        const pending = await LocalNotifications.getPending()
        const ours = pending.notifications || []
        if (ours.length) await LocalNotifications.cancel({ notifications: ours.map((item) => ({ id: item.id })) })
      } catch (error) {
        /* nothing pending */
      }
      scheduledIds = new Set()
    },

    async showNotification({ title, body, taskId } = {}) {
      await plugins()
      await ensureChannel()
      try {
        await LocalNotifications.schedule({
          notifications: [{
            id: Math.floor(Math.random() * 2000000000) + 1,
            title,
            body,
            channelId: CHANNEL_ID,
            actionTypeId: ACTION_TYPE,
            autoCancel: true,
            extra: { app: 'tasks', taskId },
            schedule: { at: new Date(Date.now() + 500) }
          }]
        })
        return true
      } catch (error) {
        return false
      }
    },

    async saveFile({ name, blob }) {
      await plugins()
      if (blob.size > MAX_BYTES) throw new Error('File is larger than 20 MB')
      const data = await blobToBase64(blob)
      const path = 'Tasks/' + name
      try {
        await Filesystem.writeFile({ path, data, directory: Directory.Documents, recursive: true })
        return { ok: true, method: 'documents', path }
      } catch (error) {
        // Documents may be unavailable; fall back to the share sheet.
        return this.shareFile({ name, blob })
      }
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

    async shareFile({ name, blob }) {
      await plugins()
      if (blob.size > MAX_BYTES) throw new Error('File is larger than 20 MB')
      const data = await blobToBase64(blob)
      const path = 'share/' + name
      await Filesystem.writeFile({ path, data, directory: Directory.Cache, recursive: true })
      const { uri } = await Filesystem.getUri({ path, directory: Directory.Cache })
      await Share.share({ title: name, url: uri, dialogTitle: 'Share ' + name })
      return { ok: true, method: 'share' }
    },

    async openExternal(url) {
      window.open(url, '_system')
      return { ok: true }
    },

    async diagnostics() {
      await plugins()
      let scheduled = 0
      try {
        const pending = await LocalNotifications.getPending()
        scheduled = (pending.notifications || []).length
      } catch (error) {
        scheduled = scheduledIds.size
      }
      return {
        platform: 'android',
        permission: await permissionState(),
        exactAlarm: await exactAlarmState(),
        battery: 'unknown',
        scheduled,
        notes: [
          'Exact alarms must be allowed for reminders to fire to the minute.',
          'Some phones (Xiaomi, Samsung, OnePlus) also need the app exempted from battery optimisation.'
        ]
      }
    },

    async quit() {
      try {
        await Capacitor.Plugins?.App?.exitApp?.()
      } catch (error) {
        /* not available */
      }
    },

    // Exposed for the timetable viewer: read a picked file as bytes.
    async readPickedBytes(file) {
      const buffer = await file.arrayBuffer()
      return new Uint8Array(buffer)
    },

    _base64ToBytes: base64ToBytes
  }
}
