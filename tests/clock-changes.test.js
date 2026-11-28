import { describe, it, expect } from 'vitest'
import { addDays } from '../src/dates.js'
import {
  buildSchedule,
  missedTasks,
  snoozeUntilFor
} from '../src/reminders/plan.js'

function task(overrides = {}) {
  return {
    id: 't1',
    title: 'Task',
    dueAt: 0,
    done: false,
    deletedAt: null,
    snoozeUntil: 0,
    notifiedFor: null,
    remindBefore: null,
    createdAt: 0,
    ...overrides
  }
}

describe('clock changes and sleep', () => {
  // setDate keeps the wall-clock hour; adding 86,400,000 ms would not across
  // a daylight-saving boundary. The check is meaningful on any machine and
  // exact where the local zone has a transition.
  it('adds days without moving the local time of day', () => {
    const start = new Date(2026, 2, 28, 9, 30).getTime()
    for (let days = 1; days <= 400; days += 1) {
      const moved = new Date(addDays(start, days))
      expect(moved.getHours()).toBe(9)
      expect(moved.getMinutes()).toBe(30)
    }
  })

  it('keeps a daily task on the same wall-clock hour through the year', () => {
    const nine = new Date(2026, 0, 5, 9, 0).getTime()
    const next = addDays(nine, 120)
    expect(new Date(next).getHours()).toBe(9)
  })

  it('does not re-arm an alarm that passed while the machine slept', () => {
    const now = new Date(2026, 6, 1, 12, 0).getTime()
    const sleptThrough = [
      task({ id: 'early', dueAt: now - 3 * 3600000 }),
      task({ id: 'later', dueAt: now + 2 * 3600000 })
    ]
    const schedule = buildSchedule(sleptThrough, { now, settings: { defaultLead: 0 } })
    expect(schedule.map((item) => item.taskId)).toEqual(['later'])
  })

  it('does not replay an alarm when the clock jumps backwards', () => {
    const now = new Date(2026, 10, 1, 8, 0).getTime()
    const schedule = buildSchedule([task({ dueAt: now - 60 * 60000 })], {
      now,
      settings: { defaultLead: 0 }
    })
    expect(schedule).toHaveLength(0)
  })

  it('still reports a line missed during a longer sleep once', () => {
    const now = new Date(2026, 10, 2, 7, 0).getTime()
    const slept = task({
      dueAt: now - 9 * 3600000,
      createdAt: now - 40 * 3600000,
      notifiedFor: null
    })
    expect(missedTasks([slept], now).map((item) => item.id)).toEqual(['t1'])
    expect(missedTasks([{ ...slept, notifiedFor: slept.dueAt }], now)).toHaveLength(0)
  })

  it('snoozes to 9am the next local day, not 24 hours later', () => {
    const lateEvening = new Date(2026, 11, 31, 23, 45).getTime()
    const until = new Date(snoozeUntilFor('tomorrow', lateEvening))
    expect(until.getFullYear()).toBe(2027)
    expect(until.getMonth()).toBe(0)
    expect(until.getDate()).toBe(1)
    expect(until.getHours()).toBe(9)
    expect(until.getMinutes()).toBe(0)
  })
})
