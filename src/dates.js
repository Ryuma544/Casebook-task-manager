// Date helpers. Everything here is pure and takes a timestamp in ms.
// Local time only: a task due "9am" means 9am where the user is.

export const DAY = 86400000
export const SOON_WINDOW = 60 * 60 * 1000

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const MONTHS_LONG = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
]
export const WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
export const WEEKDAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

export const pad = (n) => (n < 10 ? '0' + n : String(n))

export function startOfDay(ts) {
  const d = new Date(ts)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

export function endOfDay(ts) {
  return startOfDay(ts) + DAY - 1
}

// setDate-based so DST transitions keep the local wall-clock time.
export function addDays(ts, n) {
  const d = new Date(ts)
  d.setDate(d.getDate() + n)
  return d.getTime()
}

export function addMonths(ts, n) {
  const d = new Date(ts)
  d.setMonth(d.getMonth() + n)
  return d.getTime()
}

export function dayDelta(ts, reference) {
  return Math.round((startOfDay(ts) - startOfDay(reference)) / DAY)
}

export function isSameDay(a, b) {
  return startOfDay(a) === startOfDay(b)
}

export function startOfMonth(ts) {
  const d = new Date(ts)
  d.setDate(1)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

export function fmtTime(ts, hour12 = true) {
  const d = new Date(ts)
  const minutes = pad(d.getMinutes())
  let h = d.getHours()
  if (!hour12) return pad(h) + ':' + minutes
  const suffix = h < 12 ? 'AM' : 'PM'
  h = h % 12 || 12
  return h + ':' + minutes + ' ' + suffix
}

export function fmtMonthYear(ts) {
  const d = new Date(ts)
  return MONTHS_LONG[d.getMonth()] + ' ' + d.getFullYear()
}

export function fmtDayShort(ts) {
  const d = new Date(ts)
  return WEEKDAYS_SHORT[d.getDay()] + ', ' + MONTHS_SHORT[d.getMonth()] + ' ' + d.getDate()
}

export function fmtFull(ts, hour12 = true) {
  const d = new Date(ts)
  return (
    WEEKDAYS_SHORT[d.getDay()] + ', ' + MONTHS_SHORT[d.getMonth()] + ' ' + d.getDate() +
    ', ' + fmtTime(ts, hour12)
  )
}

export function fmtRelativeDay(ts, now) {
  const delta = dayDelta(ts, now)
  if (delta === 0) return 'Today'
  if (delta === 1) return 'Tomorrow'
  if (delta === -1) return 'Yesterday'
  if (delta > 1 && delta < 7) return WEEKDAYS_SHORT[new Date(ts).getDay()]
  const sameYear = new Date(ts).getFullYear() === new Date(now).getFullYear()
  const date = MONTHS_SHORT[new Date(ts).getMonth()] + ' ' + new Date(ts).getDate()
  return sameYear ? date : date + ', ' + new Date(ts).getFullYear()
}

// "12 min", "3 hr", "2 days" (no "ago"/"overdue" suffix).
export function fmtElapsed(ms) {
  const minutes = Math.floor(ms / 60000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return minutes + ' min'
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return hours + ' hr'
  const days = Math.floor(hours / 24)
  return days + ' ' + (days === 1 ? 'day' : 'days')
}

// Friendly due label: "in 12 min", "Today, 3:40 PM", "2 hr overdue".
export function fmtDue(ts, now = Date.now(), hour12 = true) {
  const diff = ts - now
  if (diff < 0) {
    const elapsed = fmtElapsed(now - ts)
    return elapsed === 'just now' ? 'overdue' : elapsed + ' overdue'
  }
  if (diff <= SOON_WINDOW) {
    return 'in ' + Math.max(1, Math.round(diff / 60000)) + ' min'
  }
  return fmtRelativeDay(ts, now) + ', ' + fmtTime(ts, hour12)
}

export function toLocalInput(ts) {
  const d = new Date(ts)
  return (
    d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
    'T' + pad(d.getHours()) + ':' + pad(d.getMinutes())
  )
}

export function fromLocalInput(value) {
  if (!value) return null
  const ts = new Date(value).getTime()
  return Number.isFinite(ts) ? ts : null
}

export function defaultDue(now = Date.now()) {
  const d = new Date(now + 3600000)
  d.setSeconds(0, 0)
  if (d.getMinutes() % 5) d.setMinutes(d.getMinutes() + (5 - (d.getMinutes() % 5)))
  return d.getTime()
}

// Weekday labels in the user's chosen week order (0 = Sunday start).
export function weekdayLabels(weekStart = 0, narrow = true) {
  const labels = []
  for (let i = 0; i < 7; i++) {
    const day = (weekStart + i) % 7
    labels.push(narrow ? WEEKDAYS_SHORT[day].slice(0, 2) : WEEKDAYS_SHORT[day])
  }
  return labels
}

// Six full weeks so the grid never jumps height between months.
export function monthGrid(anchorTs, weekStart = 0) {
  const first = startOfMonth(anchorTs)
  const offset = (new Date(first).getDay() - weekStart + 7) % 7
  const gridStart = addDays(first, -offset)
  const weeks = []
  for (let w = 0; w < 6; w++) {
    const week = []
    for (let d = 0; d < 7; d++) {
      const ts = addDays(gridStart, w * 7 + d)
      week.push({ ts, date: new Date(ts), inMonth: new Date(ts).getMonth() === new Date(first).getMonth() })
    }
    weeks.push(week)
  }
  return weeks
}

export function monthLabel(ts) {
  return MONTHS_LONG[new Date(ts).getMonth()] + ' ' + new Date(ts).getFullYear()
}

export function timeOfDay(ts) {
  const d = new Date(ts)
  return { hours: d.getHours(), minutes: d.getMinutes() }
}

export function setTimeOfDay(ts, hours, minutes) {
  const d = new Date(ts)
  d.setHours(hours, minutes, 0, 0)
  return d.getTime()
}
