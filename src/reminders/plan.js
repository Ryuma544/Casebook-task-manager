// Reminder planning. Pure, shared by the app and the Electron main process.
//
// Semantics kept from the original app:
//   notifiedFor  = the alarm timestamp we have already alerted for
//   snoozeUntil  = while set, the only alarm is max(dueAt, snoozeUntil)
//   a task fires once per alarm timestamp; a later offset can still fire

import { fmtFull } from '../dates.js'

export const MAX_SCHEDULED = 60
export const MISSED_GRACE = 5 * 60000
export const ACTION_TYPE = 'TASK_REMINDER'

export function reminderOffsets(task, settings = {}) {
  const custom = Array.isArray(task.remindBefore) && task.remindBefore.length ? task.remindBefore : null
  const offsets = custom || [Number.isFinite(settings.defaultLead) ? settings.defaultLead : 5]
  return [...new Set(offsets.map(Number).filter((n) => Number.isFinite(n) && n >= 0))].sort((a, b) => a - b)
}

export function alarmTimes(task, settings = {}) {
  if (!task || task.done || task.deletedAt) return []
  if (Number.isFinite(task.snoozeUntil) && task.snoozeUntil > 0) {
    return [Math.max(task.dueAt, task.snoozeUntil)]
  }
  return [...new Set(reminderOffsets(task, settings).map((offset) => task.dueAt - offset * 60000))]
    .sort((a, b) => a - b)
}

// Stable 31-bit id per (task, alarm) so a reminder can be cancelled by id.
export function notificationId(key) {
  let hash = 2166136261
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0) % 2147483647 || 1
}

export function reminderBody(task, hour12 = true) {
  const lines = ['Due · ' + fmtFull(task.dueAt, hour12)]
  if (task.note) {
    const firstLine = task.note.split('\n')[0].slice(0, 120)
    if (firstLine) lines.push(firstLine)
  }
  return lines.join('\n')
}

export function snoozeMinutesFor(settings = {}) {
  return typeof settings.defaultSnooze === 'number' ? settings.defaultSnooze : 15
}

// The next `max` alarms across all active tasks, soonest first.
export function buildSchedule(tasks, options = {}) {
  const now = Number.isFinite(options.now) ? options.now : Date.now()
  const settings = options.settings || {}
  const max = options.max || MAX_SCHEDULED
  const hour12 = settings.hour12 !== false
  const entries = []

  for (const task of tasks) {
    const times = alarmTimes(task, settings)
    for (const at of times) {
      if (at <= now) continue
      entries.push({
        id: notificationId(task.id + ':' + at),
        taskId: task.id,
        at,
        title: task.title,
        body: reminderBody(task, hour12),
        snoozeMinutes: snoozeMinutesFor(settings),
        priority: task.priority || 'none'
      })
    }
  }

  entries.sort((a, b) => a.at - b.at || a.id - b.id)
  return entries.slice(0, max)
}

// Tasks that fell due while the app was closed and were never alerted for.
export function missedTasks(tasks, now = Date.now(), grace = MISSED_GRACE) {
  return tasks.filter((task) => {
    if (!task || task.done || task.deletedAt) return false
    if (task.snoozeUntil > 0) return false
    if (task.createdAt > now - grace) return false
    if (task.dueAt >= now - grace) return false
    return task.notifiedFor === null || task.notifiedFor < task.dueAt
  })
}

export const SNOOZE_CHOICES = [
  { value: 5, label: '5 minutes' },
  { value: 15, label: '15 minutes' },
  { value: 60, label: '1 hour' },
  { value: 'tomorrow', label: 'Tomorrow, 9:00 AM' }
]

export function snoozeUntilFor(value, now = Date.now()) {
  if (value === 'tomorrow') {
    const d = new Date(now)
    d.setDate(d.getDate() + 1)
    d.setHours(9, 0, 0, 0)
    return d.getTime()
  }
  return now + Number(value) * 60000
}

export function nextUp(tasks, now = Date.now()) {
  let best = null
  for (const task of tasks) {
    if (!task || task.done || task.deletedAt) continue
    if (task.dueAt < now) continue
    if (!best || task.dueAt < best.dueAt) best = task
  }
  return best
}
