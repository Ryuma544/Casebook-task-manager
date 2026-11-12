import 'fake-indexeddb/auto'
import { describe, it, expect, beforeEach } from 'vitest'
import { createIdbStorage, LEGACY_KEY, LEGACY_BACKUP_KEY, migrateLegacy } from '../src/storage/idb.js'

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial))
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key)
  }
}

const legacyPayload = {
  tasks: [
    {
      id: 'old-1',
      title: 'Legacy task',
      dueAt: new Date(2026, 10, 12, 15, 0).getTime(),
      note: 'kept',
      done: false,
      doneAt: null,
      snoozeUntil: 0,
      notifiedFor: null
    },
    {
      id: 'old-2',
      title: 'Already done',
      dueAt: new Date(2026, 10, 10, 9, 0).getTime(),
      done: true,
      doneAt: new Date(2026, 10, 10, 10, 0).getTime()
    },
    { id: 'broken', dueAt: 'nope' },
    null
  ],
  settings: { sound: false, notify: true, theme: 'dark', notifyPromptDismissed: true, unknown: 'ignored' },
  filter: 'done'
}

describe('legacy migration', () => {
  let dbName
  beforeEach(() => {
    dbName = 'test-db-' + Math.random().toString(36).slice(2)
  })

  it('normalizes the old task shape', () => {
    const migrated = migrateLegacy(JSON.stringify(legacyPayload))
    expect(migrated.tasks).toHaveLength(2)
    expect(migrated.tasks[0]).toMatchObject({
      id: 'old-1',
      title: 'Legacy task',
      tags: [],
      priority: 'none',
      repeat: null,
      remindBefore: null,
      deletedAt: null
    })
    expect(migrated.tasks[1].done).toBe(true)
    expect(migrated.settings).toEqual({ sound: false, notify: true, theme: 'dark', notifyPromptDismissed: true })
    expect(migrated.filter).toBe('done')
  })

  it('ignores corrupt JSON', () => {
    expect(migrateLegacy('{oops')).toBeNull()
    expect(migrateLegacy(null)).toBeNull()
  })

  it('imports localStorage data once and keeps a backup copy', async () => {
    const local = memoryStorage({ [LEGACY_KEY]: JSON.stringify(legacyPayload) })
    const storage = createIdbStorage({ indexedDB, localStorage: local, dbName })

    const tasks = await storage.getAllTasks()
    expect(tasks.map((task) => task.id).sort()).toEqual(['old-1', 'old-2'])
    expect(tasks[0].snoozeUntil).toBe(0)

    const settings = await storage.getSettings()
    expect(settings.theme).toBe('dark')

    const backup = await storage.getMeta('legacyBackup')
    expect(backup).toContain('Legacy task')
    expect(local.getItem(LEGACY_BACKUP_KEY)).toContain('Legacy task')
    // The original key is never deleted.
    expect(local.getItem(LEGACY_KEY)).toContain('Legacy task')
    await storage.close()
  })

  it('does not duplicate tasks when the database is reopened', async () => {
    const local = memoryStorage({ [LEGACY_KEY]: JSON.stringify(legacyPayload) })
    const first = createIdbStorage({ indexedDB, localStorage: local, dbName })
    expect(await first.getAllTasks()).toHaveLength(2)
    await first.close()

    const second = createIdbStorage({ indexedDB, localStorage: local, dbName })
    expect(await second.getAllTasks()).toHaveLength(2)
    await second.close()
  })

  it('starts empty without legacy data and round-trips tasks', async () => {
    const storage = createIdbStorage({ indexedDB, localStorage: memoryStorage(), dbName })
    expect(await storage.getAllTasks()).toHaveLength(0)

    await storage.putTask({
      id: 'new-1',
      title: 'New',
      dueAt: Date.now(),
      tags: ['x'],
      priority: 'high',
      repeat: { freq: 'weekly', weekdays: [1] },
      remindBefore: [10, 0]
    })
    const tasks = await storage.getAllTasks()
    expect(tasks).toHaveLength(1)
    expect(tasks[0].priority).toBe('high')
    expect(tasks[0].remindBefore).toEqual([0, 10])

    await storage.putSettings({ theme: 'light' })
    expect(await storage.getSettings()).toEqual({ theme: 'light' })

    await storage.deleteTask('new-1')
    expect(await storage.getAllTasks()).toHaveLength(0)
    await storage.close()
  })
})
