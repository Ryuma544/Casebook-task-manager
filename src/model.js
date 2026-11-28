// Task model + normalization. One place that decides what a valid task is,
// shared by the store, the legacy migration and backup import.

import { defaultDue } from './dates.js'
import { normalizeRepeat, nextOccurrence } from './recurrence.js'

export const PRIORITIES = ['none', 'low', 'med', 'high']
export const PRIORITY_LABELS = { none: 'None', low: 'Low', med: 'Medium', high: 'High' }
export const PRIORITY_RANK = { high: 3, med: 2, low: 1, none: 0 }

export function uid() {
  try {
    if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
      return globalThis.crypto.randomUUID()
    }
  } catch (error) {
    /* fall through */
  }
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
}

export function normalizeTags(value) {
  if (!Array.isArray(value)) return []
  const seen = new Set()
  const out = []
  value.forEach((tag) => {
    if (typeof tag !== 'string') return
    const clean = tag.trim().replace(/^#/, '').toLowerCase().slice(0, 40)
    if (!clean || seen.has(clean)) return
    seen.add(clean)
    out.push(clean)
  })
  return out.slice(0, 12)
}

// `null` means "use the reminder default from Settings".
export function normalizeOffsets(value) {
  if (!Array.isArray(value)) return null
  const offsets = [...new Set(
    value
      .map((n) => Number(n))
      .filter((n) => Number.isFinite(n) && n >= 0)
      .map((n) => Math.min(10080, Math.round(n)))
  )].sort((a, b) => a - b)
  return offsets
}

// Accepts both the new model and the old localStorage shape
// ({ title, dueAt, note, done, doneAt, snoozeUntil, notifiedFor }).
export function normalizeTask(raw) {
  if (!raw || typeof raw.title !== 'string') return null
  const dueAt = Number(raw.dueAt)
  if (!Number.isFinite(dueAt)) return null
  const now = Date.now()
  const done = !!raw.done
  const id = typeof raw.id === 'string' && raw.id ? raw.id : uid()

  return {
    id,
    title: raw.title.trim().slice(0, 200) || 'Untitled task',
    note: typeof raw.note === 'string' ? raw.note.slice(0, 2000) : '',
    dueAt,
    done,
    doneAt: Number.isFinite(raw.doneAt) ? raw.doneAt : done ? dueAt : null,
    snoozeUntil: Number.isFinite(raw.snoozeUntil) && raw.snoozeUntil > 0 ? raw.snoozeUntil : 0,
    notifiedFor: Number.isFinite(raw.notifiedFor) ? raw.notifiedFor : null,
    tags: normalizeTags(raw.tags),
    priority: PRIORITIES.includes(raw.priority) ? raw.priority : 'none',
    repeat: normalizeRepeat(raw.repeat),
    remindBefore: normalizeOffsets(raw.remindBefore),
    seriesId: typeof raw.seriesId === 'string' && raw.seriesId ? raw.seriesId : null,
    nextId: typeof raw.nextId === 'string' && raw.nextId ? raw.nextId : null,
    deletedAt: Number.isFinite(raw.deletedAt) && raw.deletedAt > 0 ? raw.deletedAt : null,
    createdAt: Number.isFinite(raw.createdAt) ? raw.createdAt : now,
    updatedAt: Number.isFinite(raw.updatedAt) ? raw.updatedAt : now
  }
}

export function createTask(fields = {}, now = Date.now()) {
  const id = fields.id || uid()
  const repeat = normalizeRepeat(fields.repeat)
  return normalizeTask({
    id,
    title: fields.title || 'Untitled task',
    note: fields.note || '',
    dueAt: Number.isFinite(fields.dueAt) ? fields.dueAt : defaultDue(now),
    tags: fields.tags,
    priority: fields.priority,
    repeat,
    remindBefore: fields.remindBefore,
    seriesId: fields.seriesId || (repeat ? id : null),
    nextId: null,
    done: false,
    doneAt: null,
    snoozeUntil: 0,
    notifiedFor: null,
    createdAt: now,
    updatedAt: now
  })
}

// A recurring task completed: what should the next occurrence look like?
export function nextOccurrenceTask(task, nextDueAt, now = Date.now()) {
  if (!task || !task.repeat || !Number.isFinite(nextDueAt)) return null
  const nextRepeat = normalizeRepeat({
    ...task.repeat,
    occurrencesDone: (task.repeat.occurrencesDone || 0) + 1
  })
  return normalizeTask({
    ...task,
    id: uid(),
    dueAt: nextDueAt,
    done: false,
    doneAt: null,
    snoozeUntil: 0,
    notifiedFor: null,
    repeat: nextRepeat,
    seriesId: task.seriesId || task.id,
    nextId: null,
    createdAt: now,
    updatedAt: now,
    deletedAt: null
  })
}

// A completed repeat rolls over here, so the desk (ticking a line, pressing
// Done on the reminder card) and the scheduler (Done from a notification) make
// the same next occurrence. normalizeTask only knows this model, so the desk's
// own fields are put back by hand: the same urgent flag and the same checklist,
// with the steps un-ticked because a repeat is the work, not the ticks.
export function rollOverTask(task, now = Date.now()) {
  if (!task || !task.repeat) return null
  const counted = {
    ...task.repeat,
    occurrencesDone: (task.repeat.occurrencesDone || 0) + 1
  }
  const nextAt = nextOccurrence(task.dueAt, counted)
  if (nextAt === null) return null
  const next = nextOccurrenceTask(task, nextAt, now)
  if (!next) return null
  next.urgent = Boolean(task.urgent)
  if (Array.isArray(task.subtasks) && task.subtasks.length) {
    next.subtasks = task.subtasks.map((step) => ({ ...step, done: false, doneAt: null }))
    next.subtasksOpen = task.subtasksOpen !== false
  }
  return next
}

export function isActive(task) {
  return !task.done && !task.deletedAt
}
