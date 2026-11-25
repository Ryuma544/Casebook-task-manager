// The repeats the desk itself can set. The recurrence engine understands more
// (monthly, intervals, weekday lists), but the entry form and the reminder card
// offer only these two, and both build a rule the engine already reads.

export const REPEAT_CHOICES = [
  { value: 'never', label: 'Never' },
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' }
]

// `null` means "not a repeating task" and is what the store expects for never.
export function repeatFromChoice(choice, dueAt) {
  if (choice === 'daily') return { freq: 'daily', interval: 1 }
  if (choice === 'weekly') {
    // Weekly means the same weekday as the line's due date, every week.
    const day = Number.isFinite(dueAt) ? new Date(dueAt).getDay() : new Date().getDay()
    return { freq: 'weekly', interval: 1, weekdays: [day] }
  }
  return null
}

// '' is a rule the desk did not set (say a monthly series from elsewhere): the
// select shows "Custom" rather than claiming the task never repeats.
export function choiceFromRepeat(repeat) {
  if (!repeat || typeof repeat !== 'object') return 'never'
  const interval = Number.isFinite(repeat.interval) ? repeat.interval : 1
  if (interval !== 1) return ''
  if (repeat.freq === 'daily') return 'daily'
  if (repeat.freq === 'weekly') return 'weekly'
  return ''
}
