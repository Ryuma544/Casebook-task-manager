import { beforeEach, describe, expect, it } from 'vitest'

// The desk runs in a browser, so a small drawer stands in for localStorage.
const drawer = new Map()
globalThis.localStorage = {
  getItem: (key) => (drawer.has(key) ? drawer.get(key) : null),
  setItem: (key, value) => { drawer.set(key, String(value)) },
  removeItem: (key) => { drawer.delete(key) }
}

const { loadDesk, restoreDrawer } = await import('../src/desk/data.js')

const TASKS_KEY = 'tasks-desk-tasks-v2'
const EVENTS_KEY = 'tasks-desk-events-v2'
const NOTES_KEY = 'tasks-desk-notes-v2'

const legacyNote = {
  id: 'n1',
  title: 'REMEMBER',
  body: "Don't wait for opportunity.\nCreate it.",
  rotation: 0,
  tone: 'cream'
}

const keep = (key, value) => drawer.set(key, JSON.stringify(value))

describe('an updated app opening an existing desk', () => {
  beforeEach(() => drawer.clear())

  it('clears an untouched set of first-build samples once', () => {
    keep(TASKS_KEY, [{ id: 't1', title: 'Review client dossier' }])
    keep(EVENTS_KEY, [{ id: 'e1', title: 'Client Call', date: '2026-01-05', time: '09:00' }])

    const desk = loadDesk()

    expect(desk.tasks).toEqual([])
    expect(desk.events).toEqual([])
  })

  it('keeps the tasks and events a later launch finds, whatever their titles', () => {
    keep(TASKS_KEY, [{ id: 't1', title: 'Review client dossier' }])
    keep(EVENTS_KEY, [{ id: 'e1', title: 'Client Call', date: '2026-01-05', time: '09:00' }])
    // The first launch of this build clears the samples ...
    loadDesk()

    // ... the reader then edits the desk, in terms the sample set also uses,
    const tasks = [{ id: 't1', title: 'Review client dossier', done: true, doneAt: 41 }]
    const events = [{ id: 'e1', title: 'Client Call', date: '2026-02-20', time: '10:30' }]
    keep(TASKS_KEY, tasks)
    keep(EVENTS_KEY, events)

    // ... and the next version of the app opens it.
    const next = loadDesk()

    expect(next.tasks.map((task) => ({ title: task.title, done: task.done, doneAt: task.doneAt })))
      .toEqual([{ title: 'Review client dossier', done: true, doneAt: 41 }])
    expect(next.events).toEqual(events)
  })

  it('rewords a first-build note once, then leaves the note alone', () => {
    keep(NOTES_KEY, [legacyNote])

    const first = loadDesk()
    expect(first.notes[0].body).toBe('Follow the ink.\nNever the rumour.')

    // The reader puts those very words back into the note ...
    keep(NOTES_KEY, [legacyNote])

    // ... and the next launch must keep them.
    expect(loadDesk().notes).toEqual([legacyNote])
  })

  it('never rewrites what a restored copy has just put back', () => {
    restoreDrawer({
      [TASKS_KEY]: [{ id: 't1', title: 'Budget approval' }],
      [NOTES_KEY]: [legacyNote]
    })

    const desk = loadDesk()

    expect(desk.tasks.map((task) => task.title)).toEqual(['Budget approval'])
    expect(desk.notes).toEqual([legacyNote])
  })

  it('leaves a desk of the reader’s own making alone on the first launch', () => {
    const tasks = [{ id: 't1', title: 'Shadow the courier', done: false }]
    const events = [{ id: 'e1', title: 'Archive visit', date: '2026-03-01', time: '08:00' }]
    keep(TASKS_KEY, tasks)
    keep(EVENTS_KEY, events)

    const desk = loadDesk()

    expect(desk.tasks.map((task) => task.title)).toEqual(['Shadow the courier'])
    expect(desk.events).toEqual(events)
  })
})
