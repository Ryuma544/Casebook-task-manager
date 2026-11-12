import { describe, it, expect } from 'vitest'
import {
  describeRepeat,
  nextOccurrence,
  normalizeRepeat,
  occurrencesBetween,
  repeatExhausted
} from '../src/recurrence.js'
import { addDays, startOfDay } from '../src/dates.js'

const at = (y, m, d, h = 9, min = 0) => new Date(y, m - 1, d, h, min, 0, 0).getTime()

describe('recurrence', () => {
  it('normalises hostile input', () => {
    expect(normalizeRepeat(null)).toBeNull()
    expect(normalizeRepeat('daily')).toBeNull()
    const rule = normalizeRepeat({ freq: 'nope', interval: -4, weekdays: [9, 3, 3, 'x'], count: 0 })
    expect(rule.freq).toBe('daily')
    expect(rule.interval).toBe(1)
    expect(rule.weekdays).toEqual([3])
    expect(rule.count).toBeNull()
  })

  it('advances daily rules by N days', () => {
    expect(nextOccurrence(at(2026, 11, 12), { freq: 'daily' })).toBe(at(2026, 11, 13))
    expect(nextOccurrence(at(2026, 11, 12), { freq: 'daily', interval: 3 })).toBe(at(2026, 11, 15))
  })

  it('skips to allowed weekdays for daily-with-weekdays rules', () => {
    const friday = at(2026, 11, 13)
    const next = nextOccurrence(friday, { freq: 'daily', weekdays: [1, 3] })
    expect(new Date(next).getDay()).toBe(1)
    expect(next).toBe(at(2026, 11, 16))
  })

  it('finds the next allowed weekday for weekly rules', () => {
    const monday = at(2026, 11, 9)
    const next = nextOccurrence(monday, { freq: 'weekly', weekdays: [1, 3] })
    expect(new Date(next).getDay()).toBe(3)
    expect(next).toBe(at(2026, 11, 11))
  })

  it('respects multi-week intervals', () => {
    const monday = at(2026, 11, 9)
    const next = nextOccurrence(monday, { freq: 'weekly', interval: 2, weekdays: [1] })
    expect(next).toBe(at(2026, 11, 23))
    const nextNext = nextOccurrence(next, { freq: 'weekly', interval: 2, weekdays: [1] })
    expect(nextNext).toBe(at(2026, 12, 7))
  })

  it('clamps monthly occurrences to the end of short months', () => {
    const jan31 = at(2026, 1, 31)
    const feb = nextOccurrence(jan31, { freq: 'monthly', dayOfMonth: 31 })
    expect(new Date(feb).getDate()).toBe(28)
    expect(new Date(feb).getMonth()).toBe(1)
    const mar = nextOccurrence(feb, { freq: 'monthly', dayOfMonth: 31 })
    expect(new Date(mar).getDate()).toBe(31)
    expect(new Date(mar).getMonth()).toBe(2)
  })

  it('stops after the until date (inclusive)', () => {
    const today = at(2026, 11, 12)
    const rule = { freq: 'daily', until: at(2026, 11, 14) }
    expect(nextOccurrence(today, rule)).toBe(at(2026, 11, 13))
    expect(nextOccurrence(at(2026, 11, 13), rule)).toBe(at(2026, 11, 14))
    expect(nextOccurrence(at(2026, 11, 14), rule)).toBeNull()
    expect(nextOccurrence(today, { ...rule, until: startOfDay(at(2026, 11, 12)) })).toBeNull()
  })

  it('stops after N occurrences', () => {
    // The store advances occurrencesDone as each occurrence is completed, so
    // the engine is asked for the next date with the incremented count.
    const rule = { freq: 'daily', count: 3 }
    let cursor = at(2026, 11, 12)
    const seen = [cursor]
    for (let done = 0; done < 3; done++) {
      cursor = nextOccurrence(cursor, { ...rule, occurrencesDone: done + 1 })
      if (cursor) seen.push(cursor)
    }
    expect(seen).toHaveLength(3)
    expect(repeatExhausted({ ...rule, occurrencesDone: 3 })).toBe(true)
    expect(nextOccurrence(at(2026, 11, 20), { ...rule, occurrencesDone: 3 })).toBeNull()
  })

  it('expands a range for the calendar without exploding', () => {
    const start = at(2026, 11, 2)
    const rangeStart = at(2026, 11, 8)
    const rangeEnd = at(2026, 11, 22, 23)
    const list = occurrencesBetween(start, { freq: 'weekly', weekdays: [1] }, rangeStart, rangeEnd)
    expect(list).toEqual([at(2026, 11, 9), at(2026, 11, 16)])
    expect(occurrencesBetween(start, { freq: 'daily' }, rangeStart, rangeEnd, 3)).toHaveLength(3)
  })

  it('keeps local time across a DST change', () => {
    const before = at(2026, 3, 7, 9)
    const next = nextOccurrence(before, { freq: 'daily' })
    expect(new Date(next).getHours()).toBe(9)
    expect(startOfDay(next)).toBe(startOfDay(addDays(before, 1)))
  })

  it('describes rules for the UI', () => {
    expect(describeRepeat({ freq: 'daily' })).toBe('Every day')
    expect(describeRepeat({ freq: 'weekly', weekdays: [1, 2, 3, 4, 5] })).toBe('Weekly on weekdays')
    expect(describeRepeat({ freq: 'weekly', interval: 2, weekdays: [1] })).toBe('Every 2 weeks on Mon')
    expect(describeRepeat({ freq: 'monthly', dayOfMonth: 2 })).toBe('Monthly on the 2nd')
    expect(describeRepeat({ freq: 'daily', count: 4 })).toBe('Every day · 4 times')
  })
})
