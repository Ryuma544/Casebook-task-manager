// IndexedDB storage, wrapped in promises. No library, but the same shape an
// idb-style wrapper exposes: one object store per entity, explicit versions,
// migrations in onupgradeneeded.
//
// Stores
//   tasks     keyPath id     (indexes dueAt, seriesId)
//   settings  out-of-line    key "app"
//   meta      out-of-line    key/value (scheduled reminders, pdf view state, backup copy)
//   pdfs      keyPath id     { id, name, size, mime, createdAt, blob }

import { normalizeTask } from '../model.js'

export const DB_NAME = 'task-reminder'
export const DB_VERSION = 3
export const LEGACY_KEY = 'task-reminder-v1'
export const LEGACY_BACKUP_KEY = 'task-reminder-v1-backup'

const THEMES = ['system', 'light', 'dark']

export function migrateLegacy(raw) {
  if (!raw) return null
  let parsed
  try {
    parsed = JSON.parse(raw)
  } catch (error) {
    return null
  }
  if (!parsed || typeof parsed !== 'object') return null

  const tasks = Array.isArray(parsed.tasks) ? parsed.tasks.map(normalizeTask).filter(Boolean) : []
  const settings = {}
  if (parsed.settings && typeof parsed.settings === 'object') {
    const src = parsed.settings
    if (typeof src.sound === 'boolean') settings.sound = src.sound
    if (typeof src.notify === 'boolean') settings.notify = src.notify
    if (THEMES.includes(src.theme)) settings.theme = src.theme
    if (typeof src.notifyPromptDismissed === 'boolean') {
      settings.notifyPromptDismissed = src.notifyPromptDismissed
    }
  }
  const filter = ['active', 'all', 'done'].includes(parsed.filter) ? parsed.filter : null
  return { tasks, settings, filter }
}

function request(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

function safeLocalStorage() {
  try {
    if (typeof localStorage === 'undefined') return null
    localStorage.getItem(LEGACY_KEY)
    return localStorage
  } catch (error) {
    return null
  }
}

export function createIdbStorage(options = {}) {
  const factory = options.indexedDB || (typeof indexedDB !== 'undefined' ? indexedDB : null)
  const ls = options.localStorage !== undefined ? options.localStorage : safeLocalStorage()
  const dbName = options.dbName || DB_NAME
  let dbPromise = null

  function openDb() {
    if (dbPromise) return dbPromise
    if (!factory) return Promise.reject(new Error('IndexedDB is not available'))
    dbPromise = new Promise((resolve, reject) => {
      const req = factory.open(dbName, DB_VERSION)
      req.onupgradeneeded = (event) => {
        const db = req.result
        upgrade(db, event.oldVersion, req.transaction, ls)
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
      req.onblocked = () => reject(new Error('IndexedDB upgrade blocked by another tab'))
    })
    return dbPromise
  }

  async function withTx(storeNames, mode, fn) {
    const db = await openDb()
    return new Promise((resolve, reject) => {
      let tx
      try {
        tx = db.transaction(storeNames, mode)
      } catch (error) {
        reject(error)
        return
      }
      let result
      tx.oncomplete = () => resolve(result)
      tx.onerror = () => reject(tx.error)
      tx.onabort = () => reject(tx.error || new Error('Transaction aborted'))
      try {
        result = fn(tx)
      } catch (error) {
        try { tx.abort() } catch (ignored) { /* already aborted */ }
        reject(error)
      }
    })
  }

  async function getMeta(key) {
    const db = await openDb()
    const tx = db.transaction('meta', 'readonly')
    return request(tx.objectStore('meta').get(key))
  }

  return {
    kind: 'idb',

    async getAllTasks() {
      const db = await openDb()
      const tx = db.transaction('tasks', 'readonly')
      const rows = await request(tx.objectStore('tasks').getAll())
      return rows.map(normalizeTask).filter(Boolean)
    },

    async putTask(task) {
      await withTx('tasks', 'readwrite', (tx) => tx.objectStore('tasks').put(task))
      return task
    },

    async putTasks(list) {
      await withTx('tasks', 'readwrite', (tx) => {
        const store = tx.objectStore('tasks')
        list.forEach((task) => store.put(task))
      })
    },

    async deleteTask(id) {
      await withTx('tasks', 'readwrite', (tx) => tx.objectStore('tasks').delete(id))
    },

    async getSettings() {
      const db = await openDb()
      const tx = db.transaction('settings', 'readonly')
      return (await request(tx.objectStore('settings').get('app'))) || null
    },

    async putSettings(settings) {
      await withTx('settings', 'readwrite', (tx) => tx.objectStore('settings').put(settings, 'app'))
    },

    async listPdfs() {
      const db = await openDb()
      const tx = db.transaction('pdfs', 'readonly')
      const rows = await request(tx.objectStore('pdfs').getAll())
      return rows
        .map(({ id, name, size, mime, createdAt }) => ({ id, name, size, mime, createdAt }))
        .sort((a, b) => a.createdAt - b.createdAt)
    },

    async getPdf(id) {
      const db = await openDb()
      const tx = db.transaction('pdfs', 'readonly')
      const row = await request(tx.objectStore('pdfs').get(id))
      if (!row) return null
      return { ...row, blob: row.blob }
    },

    async putPdf(record) {
      await withTx('pdfs', 'readwrite', (tx) => tx.objectStore('pdfs').put(record))
    },

    async deletePdf(id) {
      await withTx('pdfs', 'readwrite', (tx) => tx.objectStore('pdfs').delete(id))
    },

    getMeta,
    putMeta(key, value) {
      return withTx('meta', 'readwrite', (tx) => tx.objectStore('meta').put(value, key))
    },

    async clearAll() {
      await withTx(['tasks', 'settings', 'pdfs'], 'readwrite', (tx) => {
        tx.objectStore('tasks').clear()
        tx.objectStore('settings').clear()
        tx.objectStore('pdfs').clear()
      })
    },

    async close() {
      if (!dbPromise) return
      const db = await dbPromise
      db.close()
      dbPromise = null
    }
  }
}

function upgrade(db, oldVersion, tx, ls) {
  if (oldVersion < 1) {
    const tasks = db.createObjectStore('tasks', { keyPath: 'id' })
    tasks.createIndex('dueAt', 'dueAt')
    tasks.createIndex('seriesId', 'seriesId')
    db.createObjectStore('settings')
    db.createObjectStore('meta')
    importLegacy(tx, ls)
  }
  if (oldVersion < 2) {
    const tasks = tx.objectStore('tasks')
    if (!tasks.indexNames.contains('seriesId')) tasks.createIndex('seriesId', 'seriesId')
  }
  if (oldVersion < 3 && !db.objectStoreNames.contains('pdfs')) {
    db.createObjectStore('pdfs', { keyPath: 'id' })
  }
}

// Runs inside the versionchange transaction, which is synchronous, so reading
// localStorage here is safe. The old key is left untouched: it is the backup.
function importLegacy(tx, ls) {
  if (!ls) return
  let raw = null
  try { raw = ls.getItem(LEGACY_KEY) } catch (error) { return }
  if (!raw) return
  const migrated = migrateLegacy(raw)
  if (!migrated) return

  const taskStore = tx.objectStore('tasks')
  migrated.tasks.forEach((task) => taskStore.put(task))
  if (Object.keys(migrated.settings).length) {
    tx.objectStore('settings').put(migrated.settings, 'app')
  }
  const meta = tx.objectStore('meta')
  meta.put(raw, 'legacyBackup')
  meta.put(Date.now(), 'migratedAt')
  try { ls.setItem(LEGACY_BACKUP_KEY, raw) } catch (error) { /* quota */ }
}
