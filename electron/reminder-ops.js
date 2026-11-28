// Operations the scheduler performs on the data file, pulled out of main.js so
// the destructive ones (Done, Snooze, acknowledging missed lines) can be tested
// without launching Electron or clicking an OS notification.

import { normalizeTask, rollOverTask } from '../src/model.js'

// The data file's shape. Bumping this is how a future build knows that old
// records need moving; today there is one shape, so migration only fills in
// the fields every reader expects and stamps the version on the file.
export const DATA_SCHEMA_VERSION = 1

export function migrateData(input) {
  const data = input && typeof input === 'object' ? { ...input } : {}
  if (!Array.isArray(data.tasks)) data.tasks = []
  if (!Array.isArray(data.pdfs)) data.pdfs = []
  if (!data.settings || typeof data.settings !== 'object') data.settings = {}
  const meta = data.meta && typeof data.meta === 'object' ? { ...data.meta } : {}
  // A file written by a newer build keeps its own version: an older desk must
  // not pretend it understands a shape it has never seen.
  if (!Number.isInteger(meta.schemaVersion) || meta.schemaVersion < 1) {
    meta.schemaVersion = DATA_SCHEMA_VERSION
  }
  data.meta = meta
  return data
}

// A save from the desk is a patch: it owns `tasks`, and mirrors the two settings
// the planner reads. Everything else in the file must survive untouched.
export function mergeData(current, patch) {
  const base = {
    tasks: [],
    settings: {},
    meta: {},
    pdfs: [],
    ...(current && typeof current === 'object' ? current : {})
  }
  const clean = patch && typeof patch === 'object' ? patch : {}
  const next = { ...base, ...clean }
  // The file's own shape wins over a malformed save: a bad patch must never
  // replace the task list or the settings with a string or a number.
  if (!Array.isArray(next.tasks)) next.tasks = base.tasks
  if (!Array.isArray(next.pdfs)) next.pdfs = base.pdfs
  if (!next.meta || typeof next.meta !== 'object') next.meta = base.meta
  if (clean.settings && typeof clean.settings === 'object') {
    const current = base.settings && typeof base.settings === 'object' ? base.settings : {}
    next.settings = { ...current, ...clean.settings }
  } else if (!next.settings || typeof next.settings !== 'object') {
    next.settings = base.settings && typeof base.settings === 'object' ? base.settings : {}
  }
  return next
}

// Stamp `notifiedFor` on the lines that were just shown, and on nothing else.
// The original object is spread, never replaced: normalizeTask only knows the
// scheduler's model, so rebuilding from it would drop the desk's subtasks,
// open/closed steps and urgent flag.
export function acknowledgeMissed(tasks, ids) {
  const mine = new Set(Array.isArray(ids) ? ids : [])
  if (!mine.size) return Array.isArray(tasks) ? tasks : []
  return (Array.isArray(tasks) ? tasks : []).map((task) => {
    const normalized = normalizeTask(task)
    if (!normalized || !mine.has(normalized.id)) return task
    return { ...task, notifiedFor: normalized.dueAt }
  })
}

// Done and Snooze, as the notification (or the reminder card's twin of it)
// means them. Mutates and returns the data document, or null for a stale id.
export function applyTaskAction(data, action, taskId, now = Date.now()) {
  if (!data || !Array.isArray(data.tasks) || !taskId) return null
  const task = data.tasks.find((item) => item.id === taskId)
  if (!task) return null

  if (action === 'done') {
    task.done = true
    task.doneAt = now
    task.snoozeUntil = 0
    if (task.repeat) {
      // The same rollover the desk uses when Done is pressed on screen.
      const next = rollOverTask(task, now)
      if (next) data.tasks.push(next)
    }
  } else if (action === 'snooze') {
    const minutes = typeof data.settings?.defaultSnooze === 'number' ? data.settings.defaultSnooze : 15
    task.snoozeUntil = now + minutes * 60000
    task.notifiedFor = null
  } else {
    return null
  }

  return data
}

// The message a clicked toast posts to the desk. Kept here so the click handler
// and the test driver cannot drift apart.
export function openTaskPayload(reminder) {
  return {
    type: 'action',
    action: 'open',
    taskId: reminder?.taskId || null,
    title: reminder?.title || ''
  }
}
