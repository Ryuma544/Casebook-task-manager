// The store: tasks + settings in memory, persisted through the storage backend.
// Every mutation emits an event; views subscribe and update keyed rows.

import { createTask, normalizeTask, nextOccurrenceTask } from './model.js'
import { nextOccurrence } from './recurrence.js'

export const DEFAULT_SETTINGS = {
  theme: 'system',
  sound: true,
  notify: true,
  notifyPromptDismissed: false,
  defaultSnooze: 5,
  defaultLead: 5,
  weekStart: 0,
  hour12: true,
  view: 'list',
  filter: 'active',
  search: '',
  tagFilter: [],
  priorityFilter: 'all',
  sort: 'due',
  lastBackupAt: 0,
  backupNudgeDismissed: 0,
  startAtLogin: false,
  pdfId: null
}

export const SNOOZE_OPTIONS = [
  { minutes: 5, label: '5 minutes' },
  { minutes: 15, label: '15 minutes' },
  { minutes: 60, label: '1 hour' },
  { minutes: 'tomorrow', label: 'Tomorrow, 9:00 AM' }
]

const THEMES = ['system', 'light', 'dark']
const FILTERS = ['active', 'all', 'done']
const SORTS = ['due', 'priority', 'created']
const PRIORITY_FILTERS = ['all', 'high', 'med', 'low', 'none']
const LEAD_OPTIONS = [0, 5, 10, 15, 30, 60]

function clampChoice(value, list, fallback) {
  return list.includes(value) ? value : fallback
}

export function normalizeSettings(raw) {
  const src = raw && typeof raw === 'object' ? raw : {}
  const settings = { ...DEFAULT_SETTINGS }
  settings.theme = clampChoice(src.theme, THEMES, 'system')
  settings.sound = typeof src.sound === 'boolean' ? src.sound : true
  settings.notify = typeof src.notify === 'boolean' ? src.notify : true
  settings.notifyPromptDismissed = !!src.notifyPromptDismissed
  settings.defaultSnooze = [5, 15, 30, 60, 'tomorrow'].includes(src.defaultSnooze) ? src.defaultSnooze : 5
  settings.defaultLead = LEAD_OPTIONS.includes(Number(src.defaultLead)) ? Number(src.defaultLead) : 5
  settings.weekStart = src.weekStart === 1 ? 1 : 0
  settings.hour12 = typeof src.hour12 === 'boolean' ? src.hour12 : true
  settings.view = clampChoice(src.view, ['list', 'calendar'], 'list')
  settings.filter = clampChoice(src.filter, FILTERS, 'active')
  settings.search = typeof src.search === 'string' ? src.search : ''
  settings.tagFilter = Array.isArray(src.tagFilter)
    ? [...new Set(src.tagFilter.filter((tag) => typeof tag === 'string' && tag))]
    : []
  settings.priorityFilter = clampChoice(src.priorityFilter, PRIORITY_FILTERS, 'all')
  settings.sort = clampChoice(src.sort, SORTS, 'due')
  settings.lastBackupAt = Number.isFinite(src.lastBackupAt) ? src.lastBackupAt : 0
  settings.backupNudgeDismissed = Number.isFinite(src.backupNudgeDismissed) ? src.backupNudgeDismissed : 0
  settings.startAtLogin = !!src.startAtLogin
  settings.pdfId = typeof src.pdfId === 'string' ? src.pdfId : null
  return settings
}

export function createStore(storage, seed = {}) {
  const tasks = (seed.tasks || []).map(normalizeTask).filter(Boolean)
  const settings = normalizeSettings(seed.settings)
  const listeners = new Map()
  let writeChain = Promise.resolve()

  function emit(type, detail) {
    const handlers = listeners.get(type)
    if (handlers) handlers.forEach((fn) => fn(detail))
    const all = listeners.get('*')
    if (all) all.forEach((fn) => fn(type, detail))
  }

  function persist(operation) {
    writeChain = writeChain
      .then(operation)
      .catch((error) => console.error('Storage write failed', error))
    return writeChain
  }

  function saveTask(task) {
    return persist(() => storage.putTask(task))
  }

  function saveSettings() {
    return persist(() => storage.putSettings(settings))
  }

  function find(id) {
    return tasks.find((task) => task.id === id) || null
  }

  function replaceTask(next) {
    const index = tasks.findIndex((task) => task.id === next.id)
    if (index === -1) tasks.push(next)
    else tasks[index] = next
    return next
  }

  function emitTasks(change) {
    emit('tasks', change)
  }

  return {
    on(type, handler) {
      if (!listeners.has(type)) listeners.set(type, new Set())
      listeners.get(type).add(handler)
      return () => listeners.get(type)?.delete(handler)
    },

    getTasks() {
      return tasks
    },

    activeTasks() {
      return tasks.filter((task) => !task.done && !task.deletedAt)
    },

    find,

    getSettings() {
      return settings
    },

    async addTask(fields) {
      const task = createTask(fields)
      tasks.push(task)
      await saveTask(task)
      emitTasks({ type: 'add', task })
      return task
    },

    async insertTasks(list, { silent = false } = {}) {
      const normalized = list.map(normalizeTask).filter(Boolean)
      normalized.forEach(replaceTask)
      await persist(() => storage.putTasks(normalized))
      if (!silent) emitTasks({ type: 'bulk', tasks: normalized })
      return normalized
    },

    async updateTask(id, patch, { quiet = false } = {}) {
      const current = find(id)
      if (!current) return null
      const dueChanged = Number.isFinite(patch.dueAt) && patch.dueAt !== current.dueAt
      const merged = normalizeTask({
        ...current,
        ...patch,
        updatedAt: Date.now(),
        notifiedFor: dueChanged ? null : patch.notifiedFor !== undefined ? patch.notifiedFor : current.notifiedFor,
        snoozeUntil: dueChanged ? 0 : patch.snoozeUntil !== undefined ? patch.snoozeUntil : current.snoozeUntil
      })
      if (!merged) return null
      replaceTask(merged)
      await saveTask(merged)
      if (!quiet) emitTasks({ type: 'update', task: merged })
      return merged
    },

    // "All future" edits: apply the patch to this occurrence and every later
    // active occurrence of the same series.
    async updateSeries(seriesId, fromDueAt, patch) {
      const affected = tasks.filter(
        (task) => task.seriesId === seriesId && !task.deletedAt && task.dueAt >= fromDueAt
      )
      const updated = []
      for (const task of affected) {
        const merged = await this.updateTask(task.id, patch, { quiet: true })
        if (merged) updated.push(merged)
      }
      emitTasks({ type: 'update', tasks: updated })
      return updated
    },

    async completeTask(id) {
      const task = find(id)
      if (!task || task.done) return null
      const now = Date.now()
      task.done = true
      task.doneAt = now
      task.snoozeUntil = 0
      task.updatedAt = now

      let next = null
      if (task.repeat) {
        // Count this completion before asking for the next date, so a series
        // with count N produces exactly N occurrences.
        const countedRule = {
          ...task.repeat,
          occurrencesDone: (task.repeat.occurrencesDone || 0) + 1
        }
        const nextDueAt = nextOccurrence(task.dueAt, countedRule)
        if (nextDueAt !== null) {
          next = nextOccurrenceTask(task, nextDueAt, now)
          if (next) {
            tasks.push(next)
            // Remember the occurrence we created so reopening this task removes
            // it instead of leaving a duplicate next occurrence behind.
            task.nextId = next.id
          }
        }
      }
      await persist(async () => {
        await storage.putTask(task)
        if (next) await storage.putTask(next)
      })
      emitTasks({ type: 'complete', task, next })
      return { task, next }
    },

    async reopenTask(id) {
      const task = find(id)
      if (!task) return null
      if (task.nextId) {
        const next = find(task.nextId)
        if (next && !next.done) await this.purgeTask(next.id)
        task.nextId = null
      }
      task.done = false
      task.doneAt = null
      task.notifiedFor = null
      task.snoozeUntil = 0
      task.updatedAt = Date.now()
      await saveTask(task)
      emitTasks({ type: 'update', task })
      return task
    },

    async toggleTask(id) {
      const task = find(id)
      if (!task) return null
      if (task.done) return this.reopenTask(id)
      return this.completeTask(id)
    },

    async snoozeTask(id, untilOrMinutes) {
      const task = find(id)
      if (!task) return null
      const until = typeof untilOrMinutes === 'number' && untilOrMinutes > 1e11
        ? untilOrMinutes
        : Date.now() + Number(untilOrMinutes) * 60000
      task.snoozeUntil = until
      task.notifiedFor = null
      task.updatedAt = Date.now()
      await saveTask(task)
      emitTasks({ type: 'update', task })
      return task
    },

    async setNotified(id, at) {
      const task = find(id)
      if (!task) return null
      task.notifiedFor = at
      await saveTask(task)
      return task
    },

    async deleteTask(id) {
      const task = find(id)
      if (!task) return null
      task.deletedAt = Date.now()
      task.updatedAt = task.deletedAt
      await saveTask(task)
      emitTasks({ type: 'delete', task })
      return task
    },

    async deleteMany(ids) {
      const stamp = Date.now()
      const removed = []
      ids.forEach((id) => {
        const task = find(id)
        if (!task) return
        task.deletedAt = stamp
        removed.push(task)
      })
      if (removed.length) {
        await persist(() => storage.putTasks(removed))
        emitTasks({ type: 'delete', tasks: removed })
      }
      return removed
    },

    async restoreTask(id) {
      const task = find(id)
      if (!task) return null
      task.deletedAt = null
      task.updatedAt = Date.now()
      await saveTask(task)
      emitTasks({ type: 'update', task })
      return task
    },

    async restoreMany(ids) {
      const restored = []
      for (const id of ids) {
        const task = find(id)
        if (!task) continue
        task.deletedAt = null
        restored.push(task)
      }
      if (restored.length) {
        await persist(() => storage.putTasks(restored))
        emitTasks({ type: 'update', tasks: restored })
      }
      return restored
    },

    async purgeTask(id) {
      const index = tasks.findIndex((task) => task.id === id)
      if (index === -1) return
      tasks.splice(index, 1)
      await persist(() => storage.deleteTask(id))
      emitTasks({ type: 'purge', id })
    },

    async purgeExpired(olderThanMs = 24 * 3600 * 1000) {
      const cutoff = Date.now() - olderThanMs
      const expired = tasks.filter((task) => task.deletedAt && task.deletedAt < cutoff)
      for (const task of expired) await this.purgeTask(task.id)
      return expired
    },

    async clearDone() {
      const done = tasks.filter((task) => task.done && !task.deletedAt)
      return this.deleteMany(done.map((task) => task.id))
    },

    async setSettings(patch) {
      const next = normalizeSettings({ ...settings, ...patch, tagFilter: patch.tagFilter ?? settings.tagFilter })
      Object.assign(settings, next)
      await saveSettings()
      emit('settings', patch)
      return settings
    },

    async replaceAll({ tasks: incomingTasks, settings: incomingSettings }, { keepSettings = false } = {}) {
      const normalized = (incomingTasks || []).map(normalizeTask).filter(Boolean)
      tasks.length = 0
      normalized.forEach((task) => tasks.push(task))
      if (!keepSettings && incomingSettings) Object.assign(settings, normalizeSettings(incomingSettings))
      await persist(async () => {
        await storage.clearAll()
        await storage.putTasks(normalized)
        await storage.putSettings(settings)
      })
      emit('tasks', { type: 'replace', tasks: normalized })
      emit('settings', {})
      return normalized
    },

    async flush() {
      await writeChain
    },

    // Re-read from storage. Used on resume so changes the Electron main
    // process made while the window was hidden, or another tab's edits, show up.
    async reload() {
      await writeChain
      let freshTasks = []
      let freshSettings = null
      try {
        freshTasks = await storage.getAllTasks()
        freshSettings = await storage.getSettings()
      } catch (error) {
        console.error('Could not reload data', error)
        return
      }
      const normalized = freshTasks.map(normalizeTask).filter(Boolean)
      tasks.length = 0
      normalized.forEach((task) => tasks.push(task))
      if (freshSettings) Object.assign(settings, normalizeSettings({ ...settings, ...freshSettings }))
      emit('tasks', { type: 'replace', tasks: normalized })
      emit('settings', {})
    }
  }
}
