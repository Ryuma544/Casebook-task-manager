// Natural-language quick add. No dependencies, no library.
//
//   "lab report fri 5pm"              title "lab report", due Fri 17:00
//   "call mom in 2 hours"             due now + 2h
//   "tomorrow 9am gym every weekday"  weekly Mon-Fri, first occurrence tomorrow 9am
//   "revise chapter 3 #exams !high"   tag exams, priority high
//
// Anything not understood stays in the title, which is always safe.

import { DAY, addDays, setTimeOfDay, startOfDay, WEEKDAYS_SHORT } from './dates.js'
import { normalizeRepeat } from './recurrence.js'

const WORD_NUMBERS = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7,
  eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20,
  thirty: 30, forty: 40, fortyfive: 45, sixty: 60, ninety: 90
}

const WEEKDAYS = {
  sun: 0, sunday: 0, mon: 1, monday: 1, tue: 2, tues: 2, tuesday: 2,
  wed: 3, weds: 3, wednesday: 3, thu: 4, thur: 4, thurs: 4, thursday: 4,
  fri: 5, friday: 5, sat: 6, saturday: 6
}

const MONTHS = {
  jan: 0, january: 0, feb: 1, february: 1, mar: 2, march: 2, apr: 3, april: 3,
  may: 4, jun: 5, june: 5, jul: 6, july: 6, aug: 7, august: 7, sep: 8, sept: 8,
  september: 8, oct: 9, october: 9, nov: 10, november: 10, dec: 11, december: 11
}

const WEEKDAY_PATTERN = '(?:sun|sunday|mon|monday|tue|tues|tuesday|wed|weds|wednesday|thu|thur|thurs|thursday|fri|friday|sat|saturday)'
const MONTH_PATTERN = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)'

const PRIORITY_WORDS = { high: 'high', hi: 'high', med: 'med', medium: 'med', mid: 'med', low: 'low', none: 'none' }

function numberFrom(token) {
  const clean = String(token).toLowerCase().replace(/[-\s]/g, '')
  if (/^\d+$/.test(clean)) return Number(clean)
  return WORD_NUMBERS[clean] ?? null
}

function remove(ctx, match) {
  if (!match || !match[0]) return
  ctx.rest = ctx.rest.replace(match[0], ' ')
}

function extractTags(ctx) {
  ctx.rest = ctx.rest.replace(/(^|\s)#([\p{L}\p{N}_-]+)/gu, (whole, pre, tag) => {
    ctx.tags.push(tag.toLowerCase())
    ctx.matched.tags = true
    return pre + ' '
  })
}

function extractPriority(ctx) {
  let match = ctx.rest.match(/(^|\s)!(high|hi|med|medium|mid|low|none)(?=\s|$)/i)
  if (match) {
    ctx.priority = PRIORITY_WORDS[match[2].toLowerCase()]
    ctx.matched.priority = true
    ctx.rest = ctx.rest.replace(match[0], ' ')
    return
  }
  match = ctx.rest.match(/(^|\s)(!{1,3})(?=\s|$)/)
  if (match) {
    ctx.priority = match[2].length >= 3 ? 'high' : match[2].length === 2 ? 'med' : 'low'
    ctx.matched.priority = true
    ctx.rest = ctx.rest.replace(match[0], ' ')
  }
}

function extractRepeat(ctx) {
  const text = ctx.rest
  let match

  match = text.match(/(?:^|\s)every\s+weekdays?(?=\s|$)/i)
  if (match) {
    ctx.repeat = normalizeRepeat({ freq: 'weekly', interval: 1, weekdays: [1, 2, 3, 4, 5] })
    ctx.matched.repeat = true
    return remove(ctx, match)
  }

  match = text.match(/(?:^|\s)every\s+weekends?(?=\s|$)/i)
  if (match) {
    ctx.repeat = normalizeRepeat({ freq: 'weekly', interval: 1, weekdays: [0, 6] })
    ctx.matched.repeat = true
    return remove(ctx, match)
  }

  match = text.match(/(?:^|\s)every\s+other\s+day(?=\s|$)/i)
  if (match) {
    ctx.repeat = normalizeRepeat({ freq: 'interval', unit: 'days', interval: 2 })
    ctx.matched.repeat = true
    return remove(ctx, match)
  }

  match = text.match(/(?:^|\s)every\s+other\s+week(?=\s|$)/i)
  if (match) {
    ctx.repeat = normalizeRepeat({ freq: 'interval', unit: 'weeks', interval: 2 })
    ctx.matched.repeat = true
    return remove(ctx, match)
  }

  match = text.match(/(?:^|\s)every\s+(\d+)\s+days?(?=\s|$)/i)
  if (match) {
    ctx.repeat = normalizeRepeat({ freq: 'interval', unit: 'days', interval: Number(match[1]) })
    ctx.matched.repeat = true
    return remove(ctx, match)
  }

  match = text.match(/(?:^|\s)every\s+(\d+)\s+weeks?(?=\s|$)/i)
  if (match) {
    ctx.repeat = normalizeRepeat({ freq: 'interval', unit: 'weeks', interval: Number(match[1]) })
    ctx.matched.repeat = true
    return remove(ctx, match)
  }

  match = text.match(new RegExp('(?:^|\\s)every\\s+(' + WEEKDAY_PATTERN + '[a-z]*)((?:\\s*(?:,|and|&|/)\\s*' + WEEKDAY_PATTERN + '[a-z]*)*)(?=\\s|$)', 'i'))
  if (match) {
    const days = (match[1] + ' ' + match[2])
      .toLowerCase()
      .split(/\s*(?:,|and|&|\/|\s)\s*/)
      .filter(Boolean)
      .map((word) => WEEKDAYS[word])
      .filter((day) => Number.isInteger(day))
    if (days.length) {
      ctx.repeat = normalizeRepeat({ freq: 'weekly', interval: 1, weekdays: days })
      ctx.matched.repeat = true
      return remove(ctx, match)
    }
  }

  match = text.match(/(?:^|\s)(?:every\s+day|daily)(?=\s|$)/i)
  if (match) {
    ctx.repeat = normalizeRepeat({ freq: 'daily', interval: 1 })
    ctx.matched.repeat = true
    return remove(ctx, match)
  }

  match = text.match(/(?:^|\s)(?:every\s+month|monthly)(?=\s|$)/i)
  if (match) {
    ctx.repeat = normalizeRepeat({ freq: 'monthly', interval: 1 })
    ctx.matched.repeat = true
    return remove(ctx, match)
  }

  match = text.match(/(?:^|\s)(?:every\s+week|weekly)(?=\s|$)/i)
  if (match) {
    ctx.repeat = normalizeRepeat({ freq: 'weekly', interval: 1 })
    ctx.matched.repeat = true
    return remove(ctx, match)
  }
}

// "in 2 hours", "in 30 min", "in 3 days"
function extractRelative(ctx, now) {
  const match = ctx.rest.match(/\bin\s+(\d+|[a-z]+)\s*(minutes?|mins?|m|hours?|hrs?|h|days?|weeks?)(?=\s|$)/i)
  if (!match) return null
  const amount = numberFrom(match[1])
  if (!amount) return null
  const unit = match[2].toLowerCase()
  let ms = 0
  if (unit.startsWith('m')) ms = amount * 60000
  else if (unit.startsWith('h')) ms = amount * 3600000
  else if (unit.startsWith('d')) ms = amount * DAY
  else if (unit.startsWith('w')) ms = amount * 7 * DAY
  if (!ms) return null
  ctx.matched.date = true
  remove(ctx, match)
  return now + ms
}

function extractTime(ctx) {
  let match = ctx.rest.match(/\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)(?=\s|$|[,.;])/i)
  if (match) {
    let hours = Number(match[1])
    const minutes = match[2] ? Number(match[2]) : 0
    const meridiem = match[3].toLowerCase()
    if (hours < 1 || hours > 12 || minutes > 59) return null
    if (meridiem === 'am') hours = hours === 12 ? 0 : hours
    else hours = hours === 12 ? 12 : hours + 12
    ctx.matched.time = true
    remove(ctx, match)
    return { h: hours, m: minutes }
  }

  match = ctx.rest.match(/\b(?:at\s+)?(\d{1,2}):(\d{2})(?=\s|$|[,.;])/)
  if (match) {
    const hours = Number(match[1])
    const minutes = Number(match[2])
    if (hours > 23 || minutes > 59) return null
    ctx.matched.time = true
    remove(ctx, match)
    return { h: hours, m: minutes }
  }

  match = ctx.rest.match(/\b(noon|midnight)(?=\s|$|[,.;])/i)
  if (match) {
    ctx.matched.time = true
    remove(ctx, match)
    return { h: match[1].toLowerCase() === 'noon' ? 12 : 0, m: 0 }
  }

  return null
}

function extractDay(ctx, now, time) {
  let match

  match = ctx.rest.match(/\btonight(?=\s|$|[,.;])/i)
  if (match) {
    ctx.matched.date = true
    remove(ctx, match)
    return { ts: startOfDay(now), implied: time ? null : { h: 20, m: 0 } }
  }

  match = ctx.rest.match(/\btoday(?=\s|$|[,.;])/i)
  if (match) {
    ctx.matched.date = true
    remove(ctx, match)
    return { ts: startOfDay(now), implied: null }
  }

  match = ctx.rest.match(/\b(?:tomorrow|tmrw|tmw)(?=\s|$|[,.;])/i)
  if (match) {
    ctx.matched.date = true
    remove(ctx, match)
    return { ts: startOfDay(addDays(now, 1)), implied: null }
  }

  match = ctx.rest.match(/\bnext\s+week(?=\s|$|[,.;])/i)
  if (match) {
    ctx.matched.date = true
    remove(ctx, match)
    return { ts: startOfDay(addDays(now, 7)), implied: null }
  }

  match = ctx.rest.match(new RegExp('\\b(?:on\\s+)?(next\\s+)?(' + WEEKDAY_PATTERN + ')(?=\\s|$|[,.;])', 'i'))
  if (match) {
    const target = WEEKDAYS[match[2].toLowerCase()]
    if (Number.isInteger(target)) {
      const today = new Date(now).getDay()
      let offset = (target - today + 7) % 7
      const wanted = time || null
      if (offset === 0) {
        if (match[1]) offset = 7
        else {
          const candidate = wanted
            ? setTimeOfDay(startOfDay(now), wanted.h, wanted.m)
            : setTimeOfDay(startOfDay(now), 9, 0)
          if (candidate <= now) offset = 7
        }
      }
      ctx.matched.date = true
      remove(ctx, match)
      return { ts: startOfDay(addDays(now, offset)), implied: null }
    }
  }

  // ISO 2026-11-12
  match = ctx.rest.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})(?=\s|$|[,.;])/)
  if (match) {
    const ts = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])).getTime()
    if (Number.isFinite(ts)) {
      ctx.matched.date = true
      remove(ctx, match)
      return { ts: startOfDay(ts), implied: null }
    }
  }

  // 12/11 (month/day, this year unless it is already past)
  match = ctx.rest.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?(?=\s|$|[,.;])/)
  if (match) {
    let year = match[3] ? Number(match[3]) : new Date(now).getFullYear()
    if (year < 100) year += 2000
    const month = Number(match[1]) - 1
    const day = Number(match[2])
    let ts = new Date(year, month, day).getTime()
    if (Number.isFinite(ts)) {
      if (!match[3] && startOfDay(ts) < startOfDay(now)) ts = new Date(year + 1, month, day).getTime()
      ctx.matched.date = true
      remove(ctx, match)
      return { ts: startOfDay(ts), implied: null }
    }
  }

  // Nov 12 / November 12th
  match = ctx.rest.match(new RegExp('\\b(' + MONTH_PATTERN + ')\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?=\\s|$|[,.;])', 'i'))
  if (match) {
    const month = MONTHS[match[1].toLowerCase()]
    const day = Number(match[2])
    if (Number.isInteger(month) && day >= 1 && day <= 31) {
      let ts = new Date(new Date(now).getFullYear(), month, day).getTime()
      if (startOfDay(ts) < startOfDay(now)) ts = new Date(new Date(now).getFullYear() + 1, month, day).getTime()
      ctx.matched.date = true
      remove(ctx, match)
      return { ts: startOfDay(ts), implied: null }
    }
  }

  // 12 Nov
  match = ctx.rest.match(new RegExp('\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(' + MONTH_PATTERN + ')(?=\\s|$|[,.;])', 'i'))
  if (match) {
    const month = MONTHS[match[2].toLowerCase()]
    const day = Number(match[1])
    if (Number.isInteger(month) && day >= 1 && day <= 31) {
      let ts = new Date(new Date(now).getFullYear(), month, day).getTime()
      if (startOfDay(ts) < startOfDay(now)) ts = new Date(new Date(now).getFullYear() + 1, month, day).getTime()
      ctx.matched.date = true
      remove(ctx, match)
      return { ts: startOfDay(ts), implied: null }
    }
  }

  return null
}

function nextAllowedWeekday(fromTs, weekdays) {
  for (let i = 0; i <= 7; i++) {
    const candidate = addDays(fromTs, i)
    if (weekdays.includes(new Date(candidate).getDay())) return candidate
  }
  return fromTs
}

function cleanTitle(text) {
  return text
    .replace(/\s+/g, ' ')
    .replace(/^[\s,;:.\-–—]+/, '')
    .replace(/[\s,;:.\-–—]+$/, '')
    .trim()
}

/**
 * @param {string} input
 * @param {{now?: number, defaultHour?: number, defaultMinute?: number}} options
 * @returns {{title: string, dueAt: number|null, tags: string[], priority: string,
 *   repeat: object|null, matched: {date: boolean, time: boolean, repeat: boolean,
 *   tags: boolean, priority: boolean}}}
 */
export function parseTaskInput(input, options = {}) {
  const now = Number.isFinite(options.now) ? options.now : Date.now()
  const defaultHour = Number.isFinite(options.defaultHour) ? options.defaultHour : 9
  const defaultMinute = Number.isFinite(options.defaultMinute) ? options.defaultMinute : 0
  const original = String(input ?? '')

  const ctx = {
    rest: ' ' + original.replace(/\s+/g, ' ').trim() + ' ',
    tags: [],
    priority: 'none',
    repeat: null,
    matched: { date: false, time: false, repeat: false, tags: false, priority: false }
  }

  if (!original.trim()) {
    return { title: '', dueAt: null, tags: [], priority: 'none', repeat: null, matched: ctx.matched }
  }

  extractTags(ctx)
  extractPriority(ctx)
  extractRepeat(ctx)

  const relative = extractRelative(ctx, now)
  const time = extractTime(ctx)
  const day = extractDay(ctx, now, time)

  let dueAt = null
  if (relative !== null) {
    dueAt = relative
  } else if (day) {
    const at = time || day.implied || { h: defaultHour, m: defaultMinute }
    dueAt = setTimeOfDay(day.ts, at.h, at.m)
  } else if (time && !ctx.repeat) {
    let candidate = setTimeOfDay(startOfDay(now), time.h, time.m)
    if (candidate <= now) candidate = addDays(candidate, 1)
    dueAt = candidate
    ctx.matched.date = true
  }

  if (ctx.repeat && dueAt === null) {
    const at = time || { h: defaultHour, m: defaultMinute }
    let candidate = setTimeOfDay(startOfDay(now), at.h, at.m)
    if (candidate <= now) candidate = addDays(candidate, 1)
    const weekly = ctx.repeat.freq === 'weekly' || (ctx.repeat.freq === 'interval' && ctx.repeat.unit === 'weeks')
    if (weekly && ctx.repeat.weekdays.length) candidate = nextAllowedWeekday(candidate, ctx.repeat.weekdays)
    dueAt = candidate
    ctx.matched.date = true
  }

  const title = cleanTitle(ctx.rest)

  return {
    title,
    dueAt,
    tags: ctx.tags,
    priority: ctx.priority,
    repeat: ctx.repeat,
    matched: ctx.matched
  }
}

// Short preview for the composer chip: "Fri, Nov 14, 5:00 PM · Weekly on Fri"
export function describeParsedDate(result, hour12 = true) {
  if (!result || (!result.dueAt && !result.repeat)) return ''
  const parts = []
  if (result.dueAt) {
    const d = new Date(result.dueAt)
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
    parts.push(
      WEEKDAYS_SHORT[d.getDay()] + ', ' + months[d.getMonth()] + ' ' + d.getDate() + ', ' +
      (hour12
        ? ((d.getHours() % 12 || 12) + ':' + String(d.getMinutes()).padStart(2, '0') + ' ' + (d.getHours() < 12 ? 'AM' : 'PM'))
        : String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'))
    )
  }
  if (result.repeat) {
    const rule = normalizeRepeat(result.repeat)
    if (rule.freq === 'weekly') parts.push('weekly')
    else if (rule.freq === 'monthly') parts.push('monthly')
    else if (rule.freq === 'daily') parts.push('daily')
    else parts.push('every ' + rule.interval + ' ' + rule.unit)
  }
  return parts.join(' · ')
}
