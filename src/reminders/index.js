// Reminder orchestration. Keeps the OS schedule topped up with the next ~60
// alarms, fires in-app alerts, batches missed reminders and applies actions
// coming back from OS notifications.

import { buildSchedule, missedTasks, alarmTimes, snoozeUntilFor, reminderBody } from './plan.js'
import { createLeaderGate } from './leader.js'

const CHECK_INTERVAL = 15000
const TOP_UP_INTERVAL = 10 * 60000

export function createReminders({ platform, store }) {
  let gate = null
  let handlers = {}
  let checkTimer = null
  let topUpTimer = null
  let rescheduleTimer = null
  let checking = false
  let started = false
  let unsubscribe = []

  const isPrimary = () => (platform.id === 'web' ? !gate || gate.isLeader() : true)

  async function reschedule() {
    try {
      const settings = store.getSettings()
      const list = buildSchedule(store.getTasks(), { now: Date.now(), settings })
      await platform.scheduleReminders(list, {
        onFire: (reminder) => fireReminder(reminder.taskId, reminder.at, 'timer')
      })
    } catch (error) {
      console.error('Could not schedule reminders', error)
    }
  }

  function scheduleSoon() {
    clearTimeout(rescheduleTimer)
    rescheduleTimer = setTimeout(reschedule, 150)
  }

  async function fireReminder(taskId, at, source) {
    if (!isPrimary()) return
    const task = store.find(taskId)
    if (!task || task.done || task.deletedAt) return
    if (task.notifiedFor !== null && at <= task.notifiedFor) return

    await store.setNotified(taskId, at)
    const overdue = Date.now() > task.dueAt + 60000

    if (platform.id === 'web') {
      platform.showNotification({ title: task.title, body: reminderBody(task, store.getSettings().hour12), taskId })
    }

    handlers.onFire?.({ task, at, overdue, source })
  }

  // While the app is open: fire any alarm whose time has passed. This also
  // covers timers that were throttled in a background tab.
  async function check() {
    if (checking) return
    checking = true
    try {
      const now = Date.now()
      const settings = store.getSettings()
      for (const task of store.getTasks()) {
        if (task.done || task.deletedAt) continue
        const passed = alarmTimes(task, settings).filter((at) => at <= now)
        if (!passed.length) continue
        const last = task.notifiedFor || 0
        const fresh = passed.filter((at) => at > last)
        if (!fresh.length) continue
        await fireReminder(task.id, Math.max(...fresh), 'tick')
      }
    } finally {
      checking = false
    }
  }

  async function checkMissed() {
    const missed = missedTasks(store.getTasks(), Date.now())
    if (!missed.length) return []
    for (const task of missed) {
      await store.setNotified(task.id, task.dueAt)
    }
    handlers.onMissed?.(missed)
    return missed
  }

  async function snooze(taskId, value) {
    const until = snoozeUntilFor(value)
    await store.snoozeTask(taskId, until)
    handlers.onSnooze?.({ taskId, value, until })
    await reschedule()
    return until
  }

  async function handleAction({ action, taskId }) {
    if (action === 'done' && taskId) {
      const result = await store.completeTask(taskId)
      handlers.onActionDone?.({ taskId, result })
    } else if (action === 'snooze' && taskId) {
      await snooze(taskId, store.getSettings().defaultSnooze)
    } else if (action === 'open') {
      handlers.onOpen?.(taskId)
    }
    await reschedule()
  }

  async function onResume() {
    // Let the app reload first: the desktop main process may have completed or
    // snoozed a task while this window was hidden.
    await handlers.onResume?.()
    await checkMissed()
    await check()
    await reschedule()
  }

  async function init(userHandlers = {}) {
    handlers = userHandlers
    if (started) return
    started = true

    await platform.init()
    platform.onAction((payload) => { handleAction(payload) })
    platform.onResume(() => { onResume() })

    if (platform.id === 'web' && typeof BroadcastChannel !== 'undefined') {
      gate = createLeaderGate({
        onChange: (leader) => {
          if (leader) reschedule()
        }
      })
      gate.start()
    }

    await checkMissed()
    await check()
    await reschedule()

    checkTimer = setInterval(() => { check() }, CHECK_INTERVAL)
    topUpTimer = setInterval(() => { reschedule() }, TOP_UP_INTERVAL)

    unsubscribe = [
      store.on('tasks', scheduleSoon),
      store.on('settings', scheduleSoon)
    ]
  }

  function stop() {
    clearInterval(checkTimer)
    clearTimeout(rescheduleTimer)
    clearInterval(topUpTimer)
    unsubscribe.forEach((off) => off())
    unsubscribe = []
    gate?.stop()
    gate = null
    started = false
  }

  return {
    init,
    stop,
    check,
    checkMissed,
    reschedule: scheduleSoon,
    snooze,
    handleAction,
    isPrimary
  }
}
