import { describe, it, expect } from 'vitest'
import { computeToday } from '../src/ui/today.js'
import { startOfDay } from '../src/dates.js'

const NOW = new Date(2026, 10, 12, 15, 0).getTime()
const D = 86400000
const t = (o) => ({ done: false, deletedAt: 0, doneAt: 0, dueAt: NOW, ...o })

describe('computeToday', () => {
  it('counts tasks due or completed today', () => {
    const r = computeToday([t({}), t({ done: true, doneAt: NOW }), t({ dueAt: NOW + 2 * D })], [], NOW)
    expect(r.total).toBe(2)
    expect(r.done).toBe(1)
  })
  it('ignores deleted tasks', () => {
    expect(computeToday([t({ deletedAt: NOW })], [], NOW).total).toBe(0)
  })
  it('builds a streak from stored days and today', () => {
    const days = [startOfDay(NOW - D), startOfDay(NOW - 2 * D)].map(String)
    expect(computeToday([t({ done: true, doneAt: NOW })], days, NOW).streak).toBe(3)
  })
  it('keeps yesterday\'s streak alive until today ends', () => {
    expect(computeToday([], [String(startOfDay(NOW - D))], NOW).streak).toBe(1)
  })
})
