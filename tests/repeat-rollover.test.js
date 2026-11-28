import { describe, expect, it } from 'vitest'
import { rollOverTask } from '../src/model.js'

// Wednesday 25 November 2026, 9:00 local.
const NOW = new Date(2026, 10, 25, 9, 0, 0).getTime()
const DAY = 24 * 60 * 60 * 1000

function deskTask(overrides = {}) {
  return {
    id: 't1',
    title: 'Water the ferns',
    dueAt: NOW,
    done: false,
    urgent: true,
    subtasks: [{ id: 's1', title: 'Fill the can', done: true, doneAt: NOW - 1000 }],
    subtasksOpen: true,
    ...overrides
  }
}

describe('rollOverTask', () => {
  it('files nothing for a line that does not repeat', () => {
    expect(rollOverTask(deskTask(), NOW)).toBeNull()
  })

  it('files tomorrow for a daily line and keeps the desk detail', () => {
    const next = rollOverTask(deskTask({ repeat: { freq: 'daily', interval: 1 } }), NOW)
    expect(next).toBeTruthy()
    expect(next.id).not.toBe('t1')
    expect(next.dueAt).toBe(new Date(2026, 10, 26, 9, 0, 0).getTime())
    expect(next.done).toBe(false)
    expect(next.urgent).toBe(true)
    expect(next.subtasks).toEqual([{ id: 's1', title: 'Fill the can', done: false, doneAt: null }])
    expect(next.subtasksOpen).toBe(true)
    expect(next.repeat.occurrencesDone).toBe(1)
  })

  it('files the same weekday next week for a weekly line', () => {
    const day = new Date(NOW).getDay()
    const next = rollOverTask(deskTask({ repeat: { freq: 'weekly', interval: 1, weekdays: [day] } }), NOW)
    expect(next.dueAt).toBe(NOW + 7 * DAY)
    expect(new Date(next.dueAt).getDay()).toBe(day)
  })

  it('stops when the series has run its count', () => {
    const next = rollOverTask(
      deskTask({ repeat: { freq: 'daily', interval: 1, count: 2, occurrencesDone: 2 } }),
      NOW
    )
    expect(next).toBeNull()
  })
})
