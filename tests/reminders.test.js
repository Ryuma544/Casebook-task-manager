import { describe, it, expect } from 'vitest'
import {
  alarmTimes,
  buildSchedule,
  MAX_SCHEDULED,
  missedTasks,
  reminderOffsets
} from '../src/reminders/plan.js'

const base = new Date(2026, 10, 12, 9, 0).getTime()

function task(overrides = {}) {
  return {
    id: 't1',
    title: 'Task',
    dueAt: base + 3600000,
    done: false,
    deletedAt: null,
    snoozeUntil: 0,
    notifiedFor: null,
    remindBefore: null,
    createdAt: base - 86400000,
    ...overrides
  }
}

describe('reminder planning', () => {
  it('uses per-task offsets or the settings default', () => {
    expect(reminderOffsets(task({ remindBefore: [10, 0] }), { defaultLead: 30 })).toEqual([0, 10])
    expect(reminderOffsets(task(), { defaultLead: 15 })).toEqual([15])
    expect(alarmTimes(task({ remindBefore: [30, 0] }))).toEqual([base + 1800000, base + 3600000])
  })

  it('collapses to one alarm at max(due, snooze) while snoozed', () => {
    const snoozed = task({ remindBefore: [30, 0], snoozeUntil: base + 7200000 })
    expect(alarmTimes(snoozed)).toEqual([base + 7200000])
  })

  it('ignores done and deleted tasks', () => {
    expect(alarmTimes(task({ done: true }))).toEqual([])
    expect(alarmTimes(task({ deletedAt: base }))).toEqual([])
  })

  it('schedule is sorted, future-only and capped at 60', () => {
    const tasks = []
    for (let i = 0; i < 40; i++) {
      tasks.push(task({ id: 'a' + i, dueAt: base + (i + 1) * 60000 }))
    }
    const schedule = buildSchedule(tasks, { now: base, settings: { defaultLead: 0 } })
    expect(schedule.length).toBe(40)
    expect(schedule[0].at).toBeLessThan(schedule[1].at)
    expect(schedule[0]).toMatchObject({ taskId: 'a0', id: expect.any(Number) })
    expect(new Set(schedule.map((item) => item.id)).size).toBe(40)

    const many = []
    for (let i = 0; i < 100; i++) many.push(task({ id: 'b' + i, dueAt: base + (i + 1) * 60000 }))
    expect(buildSchedule(many, { now: base }).length).toBe(MAX_SCHEDULED)
    expect(buildSchedule([task({ dueAt: base - 60000 })], { now: base })).toHaveLength(0)
  })

  it('detects tasks missed while away but not fresh or snoozed ones', () => {
    const now = base
    const missed = missedTasks([
      task({ id: 'old', dueAt: now - 3600000 }),
      task({ id: 'fresh', dueAt: now - 1000, createdAt: now - 1000 }),
      task({ id: 'snoozed', dueAt: now - 3600000, snoozeUntil: now + 60000 }),
      task({ id: 'done', dueAt: now - 3600000, done: true }),
      task({ id: 'notified', dueAt: now - 3600000, notifiedFor: now - 3600000 })
    ], now)
    expect(missed.map((item) => item.id)).toEqual(['old'])
  })
})
