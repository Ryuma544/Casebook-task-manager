import { describe, it, expect } from 'vitest'
import {
  addDays,
  dayDelta,
  defaultDue,
  fmtDue,
  fmtTime,
  monthGrid,
  setTimeOfDay,
  startOfDay,
  toLocalInput,
  weekdayLabels
} from '../src/dates.js'

const base = new Date(2026, 10, 12, 10, 0, 0).getTime() // Thu 12 Nov 2026, 10:00

describe('dates', () => {
  it('normalises to local midnight', () => {
    expect(new Date(startOfDay(base)).getHours()).toBe(0)
    expect(new Date(startOfDay(base)).getDate()).toBe(12)
  })

  it('counts whole days across a DST boundary', () => {
    const before = new Date(2026, 2, 7, 12, 0).getTime()
    const after = new Date(2026, 2, 9, 12, 0).getTime()
    expect(dayDelta(after, before)).toBe(2)
  })

  it('formats 12h and 24h times', () => {
    expect(fmtTime(setTimeOfDay(base, 15, 40), true)).toBe('3:40 PM')
    expect(fmtTime(setTimeOfDay(base, 15, 40), false)).toBe('15:40')
    expect(fmtTime(setTimeOfDay(base, 0, 5), true)).toBe('12:05 AM')
    expect(fmtTime(setTimeOfDay(base, 12, 0), true)).toBe('12:00 PM')
  })

  it('labels due times relative to now', () => {
    expect(fmtDue(base + 30 * 60000, base)).toBe('in 30 min')
    expect(fmtDue(base - 2 * 3600000, base)).toBe('2 hr overdue')
    expect(fmtDue(setTimeOfDay(addDays(base, 1), 9, 0), base)).toBe('Tomorrow, 9:00 AM')
    expect(fmtDue(setTimeOfDay(addDays(base, 3), 15, 40), base)).toBe('Sun, 3:40 PM')
    expect(fmtDue(setTimeOfDay(addDays(base, 40), 15, 40), base)).toContain('Dec 22')
  })

  it('rounds the default due time to the next 5 minutes', () => {
    const due = defaultDue(new Date(2026, 10, 12, 10, 2, 30).getTime())
    const d = new Date(due)
    expect(d.getMinutes() % 5).toBe(0)
    expect(d.getSeconds()).toBe(0)
    expect(due).toBeGreaterThan(new Date(2026, 10, 12, 11, 0).getTime())
  })

  it('exports a datetime-local value that parses back', () => {
    const value = toLocalInput(base)
    expect(value).toBe('2026-11-12T10:00')
    expect(new Date(value).getTime()).toBe(base)
  })

  it('builds a six-week grid that starts on the chosen weekday', () => {
    const sundayGrid = monthGrid(base, 0)
    expect(sundayGrid).toHaveLength(6)
    expect(sundayGrid[0]).toHaveLength(7)
    expect(new Date(sundayGrid[0][0].ts).getDay()).toBe(0)
    expect(new Date(sundayGrid[0][0].ts).getDate()).toBe(1)
    expect(sundayGrid[0][0].inMonth).toBe(true)
    expect(new Date(sundayGrid[5][6].ts).getMonth()).toBe(11)

    const mondayGrid = monthGrid(base, 1)
    expect(new Date(mondayGrid[0][0].ts).getDay()).toBe(1)
    expect(new Date(mondayGrid[0][0].ts).getMonth()).toBe(9)
    expect(new Date(mondayGrid[0][0].ts).getDate()).toBe(26)
  })

  it('orders weekday labels by week start', () => {
    expect(weekdayLabels(0)).toEqual(['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'])
    expect(weekdayLabels(1)).toEqual(['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'])
  })
})
