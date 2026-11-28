import { describe, expect, it } from 'vitest'
import {
  acknowledgeMissed, applyTaskAction, migrateData, mergeData, openTaskPayload,
  DATA_SCHEMA_VERSION
} from '../electron/reminder-ops.js'

const NOW = 1_800_000_000_000

function deskTask(overrides = {}) {
  return {
    id: 't1',
    title: 'File the courier statement',
    note: '',
    dueAt: NOW - 10 * 60000,
    urgent: true,
    subtasks: [
      { id: 's1', title: 'Photograph the envelope', done: true, doneAt: NOW - 600000 },
      { id: 's2', title: 'Sign the log', done: false, doneAt: null }
    ],
    subtasksOpen: true,
    done: false,
    ...overrides
  }
}

describe('acknowledgeMissed', () => {
  it('keeps every field the desk owns', () => {
    const tasks = [deskTask()]
    const [acknowledged] = acknowledgeMissed(tasks, ['t1'])
    expect(acknowledged.notifiedFor).toBe(tasks[0].dueAt)
    expect(acknowledged.urgent).toBe(true)
    expect(acknowledged.subtasks).toHaveLength(2)
    expect(acknowledged.subtasks[1].title).toBe('Sign the log')
    expect(acknowledged.subtasksOpen).toBe(true)
    expect(Object.keys(acknowledged).sort()).toEqual(
      expect.arrayContaining(['urgent', 'subtasks', 'subtasksOpen', 'notifiedFor'])
    )
  })

  it('leaves tasks that were not shown alone', () => {
    const other = deskTask({ id: 't2', notifiedFor: null })
    const [, untouched] = acknowledgeMissed([deskTask(), other], ['t1'])
    expect(untouched).toEqual(other)
    expect(untouched.notifiedFor).toBeNull()
  })

  it('does not invent a task for an id it cannot find', () => {
    const tasks = [deskTask()]
    expect(acknowledgeMissed(tasks, ['nope'])).toHaveLength(1)
    expect(acknowledgeMissed(tasks, ['nope'])[0].notifiedFor).toBeUndefined()
  })

  it('is a no-op for an empty id list', () => {
    const tasks = [deskTask()]
    expect(acknowledgeMissed(tasks, [])).toEqual(tasks)
  })
})

describe('migrateData', () => {
  it('fills the file shape and stamps the schema version', () => {
    const migrated = migrateData({ tasks: [{ id: 't1' }] })
    expect(migrated.tasks).toHaveLength(1)
    expect(migrated.pdfs).toEqual([])
    expect(migrated.settings).toEqual({})
    expect(migrated.meta.schemaVersion).toBe(DATA_SCHEMA_VERSION)
  })

  it('repairs junk fields instead of spreading them into the file', () => {
    const migrated = migrateData({ tasks: 'nope', pdfs: 7, settings: null, meta: 'x' })
    expect(migrated.tasks).toEqual([])
    expect(migrated.pdfs).toEqual([])
    expect(migrated.settings).toEqual({})
    expect(migrated.meta.schemaVersion).toBe(DATA_SCHEMA_VERSION)
  })

  it('survives a missing document', () => {
    expect(migrateData(null).meta.schemaVersion).toBe(DATA_SCHEMA_VERSION)
  })

  it('does not downgrade a file written by a newer build', () => {
    const newer = migrateData({ meta: { schemaVersion: 99, note: 'keep me' } })
    expect(newer.meta.schemaVersion).toBe(99)
    expect(newer.meta.note).toBe('keep me')
  })
})

describe('mergeData', () => {
  it('keeps the parts of the file the desk does not own', () => {
    const current = {
      tasks: [{ id: 'old' }],
      settings: { hour12: true, notifications: true },
      meta: { lastRunAt: 5 },
      pdfs: [{ id: 'p1', name: 'timetable.pdf' }]
    }
    const next = mergeData(current, { tasks: [] })
    expect(next.tasks).toEqual([])
    expect(next.pdfs).toEqual(current.pdfs)
    expect(next.meta).toEqual(current.meta)
    expect(next.settings).toEqual(current.settings)
  })

  it('shallow-merges settings so a mirrored toggle does not wipe the rest', () => {
    const next = mergeData({ settings: { hour12: false, notifications: true } }, {
      settings: { notifications: false }
    })
    expect(next.settings).toEqual({ hour12: false, notifications: false })
  })

  it('survives a missing file and a junk patch', () => {
    expect(mergeData(null, null)).toEqual({ tasks: [], settings: {}, meta: {}, pdfs: [] })
    expect(mergeData(undefined, 'nonsense').tasks).toEqual([])
  })

  it('keeps the file shape when the patch fields are the wrong type', () => {
    const current = { tasks: [{ id: 'a' }], settings: { hour12: true }, meta: { n: 1 }, pdfs: [{ id: 'p' }] }
    const next = mergeData(current, { tasks: 'nope', settings: 'nope', pdfs: 7, meta: 'x' })
    expect(next.tasks).toEqual(current.tasks)
    expect(next.settings).toEqual(current.settings)
    expect(next.pdfs).toEqual(current.pdfs)
    expect(next.meta).toEqual(current.meta)
  })
})

describe('applyTaskAction', () => {
  it('Done stamps the line and clears any snooze', () => {
    const data = { tasks: [deskTask({ snoozeUntil: NOW + 60000 })], settings: {} }
    applyTaskAction(data, 'done', 't1', NOW)
    expect(data.tasks[0].done).toBe(true)
    expect(data.tasks[0].doneAt).toBe(NOW)
    expect(data.tasks[0].snoozeUntil).toBe(0)
  })

  it('Snooze moves the alarm and re-arms the notice', () => {
    const data = { tasks: [deskTask()], settings: { defaultSnooze: 15 } }
    applyTaskAction(data, 'snooze', 't1', NOW)
    expect(data.tasks[0].snoozeUntil).toBe(NOW + 15 * 60000)
    expect(data.tasks[0].notifiedFor).toBeNull()
    expect(data.tasks[0].done).toBe(false)
  })

  it('keeps the desk fields on a snoozed task', () => {
    const data = { tasks: [deskTask()], settings: {} }
    applyTaskAction(data, 'snooze', 't1', NOW)
    expect(data.tasks[0].subtasks).toHaveLength(2)
    expect(data.tasks[0].urgent).toBe(true)
  })

  it('carries urgent and the checklist into the next occurrence', () => {
    const repeat = { freq: 'daily', interval: 1, occurrencesDone: 0 }
    const data = { tasks: [deskTask({ repeat })], settings: {} }
    applyTaskAction(data, 'done', 't1', NOW)

    expect(data.tasks).toHaveLength(2)
    const next = data.tasks[1]
    expect(next.id).not.toBe('t1')
    expect(next.done).toBe(false)
    expect(next.urgent).toBe(true)
    expect(next.subtasks.map((step) => step.title)).toEqual(['Photograph the envelope', 'Sign the log'])
    expect(next.subtasks.every((step) => step.done === false && step.doneAt === null)).toBe(true)
    expect(next.subtasksOpen).toBe(true)
    expect(next.repeat.occurrencesDone).toBe(1)
    expect(next.dueAt).toBeGreaterThan(data.tasks[0].dueAt)
  })

  it('refuses a stale id and an unknown action', () => {
    const data = { tasks: [deskTask()], settings: {} }
    expect(applyTaskAction(data, 'done', 'gone', NOW)).toBeNull()
    expect(applyTaskAction(data, 'archive', 't1', NOW)).toBeNull()
    expect(data.tasks[0].done).toBe(false)
  })
})

describe('openTaskPayload', () => {
  it('names the line the toast was about', () => {
    expect(openTaskPayload({ taskId: 't1', title: 'File it' })).toEqual({
      type: 'action', action: 'open', taskId: 't1', title: 'File it'
    })
  })
})
