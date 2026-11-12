// Recurrence engine. Pure functions, no DOM, unit-tested in tests/recurrence.test.js.
//
// Rule shape:
//   { freq: 'daily' | 'weekly' | 'monthly' | 'interval',
//     interval: N,              // every N days / weeks / months
//     unit: 'days' | 'weeks',   // only for freq 'interval'
//     weekdays: [0..6],         // weekly, and daily-with-weekdays
//     until: ts | null,         // last day (inclusive) an occurrence may fall on
//     count: N | null,          // total occurrences in the series
//     occurrencesDone: N,       // how many have been completed
//     dayOfMonth: 1..31 | null  // monthly anchor, clamped to short months }

import { DAY, addDays, startOfDay, WEEKDAYS_SHORT } from './dates.js'

export const FREQS = ['daily', 'weekly', 'monthly', 'interval']
export const MAX_OCCURRENCES = 500

const isInt = (n) => Number.isFinite(n) && Math.floor(n) === n

export function normalizeRepeat(raw) {
  if (!raw || typeof raw !== 'object') return null
  const freq = FREQS.includes(raw.freq) ? raw.freq : 'daily'
  const interval = Math.min(365, Math.max(1, isInt(Number(raw.interval)) ? Number(raw.interval) : 1))
  const weekdays = Array.isArray(raw.weekdays)
    ? [...new Set(raw.weekdays.map(Number).filter((n) => isInt(n) && n >= 0 && n <= 6))].sort((a, b) => a - b)
    : []
  const until = Number.isFinite(raw.until) ? startOfDay(raw.until) + DAY - 1 : null
  const count = Number.isFinite(raw.count) && raw.count > 0 ? Math.floor(raw.count) : null
  const occurrencesDone =
    Number.isFinite(raw.occurrencesDone) && raw.occurrencesDone > 0 ? Math.floor(raw.occurrencesDone) : 0
  const dayOfMonth = isInt(Number(raw.dayOfMonth)) && raw.dayOfMonth >= 1 && raw.dayOfMonth <= 31
    ? Number(raw.dayOfMonth)
    : null
  return {
    freq,
    interval,
    unit: raw.unit === 'weeks' ? 'weeks' : 'days',
    weekdays,
    until,
    count,
    occurrencesDone,
    dayOfMonth
  }
}

// A series is finished when every allowed occurrence has been completed.
export function repeatExhausted(raw) {
  const rule = normalizeRepeat(raw)
  if (!rule) return false
  return rule.count !== null && rule.occurrencesDone >= rule.count
}

export function repeatRemaining(raw) {
  const rule = normalizeRepeat(raw)
  if (!rule || rule.count === null) return null
  return Math.max(0, rule.count - rule.occurrencesDone)
}

function addMonthsClamped(ts, months, dayOfMonth) {
  const d = new Date(ts)
  const day = dayOfMonth || d.getDate()
  const year = d.getFullYear()
  const month = d.getMonth() + months
  const lastDay = new Date(year, month + 1, 0).getDate()
  const target = new Date(year, month, Math.min(day, lastDay), d.getHours(), d.getMinutes(), 0, 0)
  return target.getTime()
}

// Weekly: the next allowed weekday, at least one day later, inside an allowed
// N-week block. Blocks are counted in 7-day steps from the Sunday that starts
// the week containing the previous occurrence, so "every 2 weeks on Monday"
// from a Monday lands two weeks later (not one).
function nextWeekly(fromTs, weekdays, weekInterval) {
  const weekAnchor = addDays(startOfDay(fromTs), -new Date(fromTs).getDay())
  const limit = 7 * weekInterval + 14
  for (let i = 1; i <= limit; i++) {
    const candidate = addDays(fromTs, i)
    if (!weekdays.includes(new Date(candidate).getDay())) continue
    const block = Math.round((startOfDay(candidate) - weekAnchor) / DAY / 7)
    if (block % weekInterval !== 0) continue
    return candidate
  }
  return null
}

function nextAllowedWeekday(fromTs, weekdays) {
  for (let i = 0; i <= 7; i++) {
    const candidate = addDays(fromTs, i)
    if (weekdays.includes(new Date(candidate).getDay())) return candidate
  }
  return null
}

// First occurrence strictly after fromTs, or null when the series is over.
export function nextOccurrence(fromTs, rawRule) {
  const rule = normalizeRepeat(rawRule)
  if (!rule || repeatExhausted(rule)) return null

  let next = null
  if (rule.freq === 'monthly') {
    next = addMonthsClamped(fromTs, rule.interval, rule.dayOfMonth)
  } else if (rule.freq === 'weekly') {
    const days = rule.weekdays.length ? rule.weekdays : [new Date(fromTs).getDay()]
    next = nextWeekly(fromTs, days, rule.interval)
  } else if (rule.freq === 'interval' && rule.unit === 'weeks') {
    const days = rule.weekdays.length ? rule.weekdays : [new Date(fromTs).getDay()]
    next = nextWeekly(fromTs, days, rule.interval)
  } else if (rule.freq === 'interval') {
    next = addDays(fromTs, rule.interval)
  } else {
    next = addDays(fromTs, rule.interval)
    if (rule.weekdays.length) next = nextAllowedWeekday(next, rule.weekdays)
  }

  if (next === null) return null
  if (rule.until !== null && startOfDay(next) > rule.until) return null
  return next
}

export function occurrencesBetween(fromTs, rawRule, rangeStart, rangeEnd, limit = MAX_OCCURRENCES) {
  const out = []
  let cursor = fromTs
  // If the series started before the window, advance to it first.
  let guard = 0
  while (cursor < rangeStart && guard++ < 2000) {
    const next = nextOccurrence(cursor, rawRule)
    if (next === null || next === cursor) break
    cursor = next
  }
  while (cursor !== null && cursor <= rangeEnd && out.length < limit) {
    if (cursor >= rangeStart) out.push(cursor)
    const next = nextOccurrence(cursor, rawRule)
    if (next === null || next === cursor) break
    cursor = next
  }
  return out
}

function ordinal(n) {
  const rem100 = n % 100
  if (rem100 >= 11 && rem100 <= 13) return n + 'th'
  if (n % 10 === 1) return n + 'st'
  if (n % 10 === 2) return n + 'nd'
  if (n % 10 === 3) return n + 'rd'
  return n + 'th'
}

export function formatWeekdays(days, long = false) {
  const list = [...days].sort((a, b) => a - b)
  if (!list.length) return ''
  if (list.length === 7) return 'every day'
  if (list.length === 5 && list.join() === '1,2,3,4,5') return 'weekdays'
  if (list.length === 2 && list.join() === '0,6') return 'weekends'
  return list.map((d) => (long ? WEEKDAYS_SHORT[d] : WEEKDAYS_SHORT[d])).join(', ')
}

export function describeRepeat(raw) {
  const rule = normalizeRepeat(raw)
  if (!rule) return ''
  let text = ''
  if (rule.freq === 'daily') {
    text = rule.interval === 1 ? 'Every day' : 'Every ' + rule.interval + ' days'
    if (rule.weekdays.length) text = 'Every ' + formatWeekdays(rule.weekdays)
  } else if (rule.freq === 'weekly') {
    const days = rule.weekdays.length ? rule.weekdays : []
    const base = rule.interval === 1 ? 'Weekly' : 'Every ' + rule.interval + ' weeks'
    text = days.length ? base + ' on ' + formatWeekdays(days) : base
  } else if (rule.freq === 'interval' && rule.unit === 'weeks') {
    text = 'Every ' + rule.interval + ' weeks'
    if (rule.weekdays.length) text += ' on ' + formatWeekdays(rule.weekdays)
  } else if (rule.freq === 'interval') {
    text = 'Every ' + rule.interval + ' days'
  } else if (rule.freq === 'monthly') {
    text = rule.dayOfMonth ? 'Monthly on the ' + ordinal(rule.dayOfMonth) : 'Monthly'
  }
  if (rule.count !== null) text += ' · ' + rule.count + (rule.count === 1 ? ' time' : ' times')
  if (rule.until !== null) {
    const d = new Date(rule.until)
    text += ' · until ' + (d.getMonth() + 1) + '/' + d.getDate()
  }
  return text
}

// Human summary used by the completion toast: "Next: Fri, Nov 21, 9:00 AM".
export function repeatSummary(raw) {
  return describeRepeat(raw)
}
