import { describe, it, expect } from 'vitest'
import { parseTaskInput } from '../src/parser.js'

const now = new Date(2026, 10, 12, 10, 0, 0).getTime() // Thursday 12 Nov 2026, 10:00
const parse = (text, options = {}) => parseTaskInput(text, { now, ...options })

describe('natural language parser', () => {
  it('parses a weekday and a time', () => {
    const result = parse('lab report fri 5pm')
    expect(result.title).toBe('lab report')
    const due = new Date(result.dueAt)
    expect(due.getDay()).toBe(5)
    expect(due.getDate()).toBe(13)
    expect(due.getHours()).toBe(17)
    expect(due.getMinutes()).toBe(0)
  })

  it('parses relative durations exactly', () => {
    const result = parse('call mom in 2 hours')
    expect(result.title).toBe('call mom')
    expect(result.dueAt).toBe(now + 2 * 3600000)
    expect(parse('stretch in 90 minutes').dueAt).toBe(now + 90 * 60000)
  })

  it('parses tomorrow, a time and a weekday repeat together', () => {
    const result = parse('tomorrow 9am gym every weekday')
    expect(result.title).toBe('gym')
    expect(result.dueAt).toBe(new Date(2026, 10, 13, 9, 0).getTime())
    expect(result.repeat.freq).toBe('weekly')
    expect(result.repeat.weekdays).toEqual([1, 2, 3, 4, 5])
  })

  it('extracts tags and priority without leaving them in the title', () => {
    const result = parse('#exams !high revise chapter 3')
    expect(result.title).toBe('revise chapter 3')
    expect(result.tags).toEqual(['exams'])
    expect(result.priority).toBe('high')
    expect(result.matched.tags).toBe(true)
    expect(result.matched.priority).toBe(true)
  })

  it('understands 24h times and daily repeats', () => {
    const result = parse('standup 9:30am daily')
    expect(result.title).toBe('standup')
    expect(result.dueAt).toBe(new Date(2026, 10, 13, 9, 30).getTime())
    expect(result.repeat.freq).toBe('daily')
  })

  it('keeps an explicit day and an evening time', () => {
    const result = parse('dinner tomorrow at 7pm')
    expect(result.title).toBe('dinner')
    expect(result.dueAt).toBe(new Date(2026, 10, 13, 19, 0).getTime())
  })

  it('picks the next matching weekday for recurring tasks', () => {
    const result = parse('meeting every monday and wednesday 5pm')
    expect(result.repeat.weekdays).toEqual([1, 3])
    const due = new Date(result.dueAt)
    expect(due.getDay()).toBe(1)
    expect(due.getDate()).toBe(16)
    expect(due.getHours()).toBe(17)
  })

  it('leaves plain text alone', () => {
    const result = parse('buy milk')
    expect(result.title).toBe('buy milk')
    expect(result.dueAt).toBeNull()
    expect(result.repeat).toBeNull()
    expect(result.tags).toEqual([])
    expect(result.matched.date).toBe(false)
  })

  it('parses month-name and numeric dates', () => {
    expect(new Date(parse('report nov 20').dueAt).getDate()).toBe(20)
    expect(new Date(parse('report 20 nov').dueAt).getMonth()).toBe(10)
    expect(new Date(parse('report 2026-12-01').dueAt).getDate()).toBe(1)
    expect(parse('report 12/24').dueAt).toBe(new Date(2026, 11, 24, 9, 0).getTime())
  })

  it('rolls a passed date into next year', () => {
    expect(new Date(parse('trip 3/4').dueAt).getFullYear()).toBe(2027)
  })

  it('treats a bare time in the past as tomorrow', () => {
    const result = parse('call bank at 8am')
    expect(result.dueAt).toBe(new Date(2026, 10, 13, 8, 0).getTime())
  })

  it('maps every-N-days and every-other-week', () => {
    expect(parse('water plants every 3 days').repeat).toMatchObject({ freq: 'interval', unit: 'days', interval: 3 })
    expect(parse('deep clean every other week').repeat).toMatchObject({ freq: 'interval', unit: 'weeks', interval: 2 })
  })

  it('returns an empty result for whitespace', () => {
    expect(parse('   ').title).toBe('')
  })

  it('previews the parsed date consistently', async () => {
    const { describeParsedDate } = await import('../src/parser.js')
    expect(describeParsedDate(parse('lab report fri 5pm'))).toContain('5:00 PM')
  })
})
