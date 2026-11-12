// "Today" strip: progress ring + streak. Streak days are mirrored to
// localStorage so clearing completed tasks never breaks a streak.
import { startOfDay } from '../dates.js'
import { celebrate } from './fx.js'

const KEY = 'task-reminder-done-days'
const DAY = 86400000
const CIRC = 2 * Math.PI * 22

export function dayKey(ts) { return String(startOfDay(ts)) }

export function computeToday(tasks, doneDays, now = Date.now()) {
  const start = startOfDay(now)
  const end = start + DAY
  const live = tasks.filter((t) => !t.deletedAt)
  const set = live.filter((t) => (t.dueAt >= start && t.dueAt < end) || (t.doneAt >= start && t.doneAt < end))
  const done = set.filter((t) => t.done).length
  const days = new Set(doneDays)
  if (live.some((t) => t.doneAt >= start && t.doneAt < end)) days.add(String(start))
  let streak = 0
  let cursor = days.has(String(start)) ? start : start - DAY
  while (days.has(String(startOfDay(cursor)))) { streak++; cursor -= DAY }
  return { total: set.length, done, streak, days }
}

export function createToday({ store }) {
  const root = document.getElementById('today')
  let prevComplete = false

  function load() {
    try { return JSON.parse(localStorage.getItem(KEY) || '[]') } catch (error) { return [] }
  }
  function save(days) {
    try { localStorage.setItem(KEY, JSON.stringify([...days].slice(-400))) } catch (error) { /* ignore */ }
  }

  function update() {
    if (!root) return
    const { total, done, streak, days } = computeToday(store.getTasks(), load())
    save(days)
    root.hidden = total === 0 && streak === 0
    const pct = total ? done / total : 0
    const complete = total > 0 && done === total
    root.classList.toggle('is-complete', complete)
    root.querySelector('.ring-fg').style.strokeDashoffset = String(CIRC * (1 - pct))
    root.querySelector('.today-pct').textContent = total ? Math.round(pct * 100) + '%' : '–'
    root.querySelector('.today-title').textContent = complete ? 'All done today 🎉' : total ? done + ' of ' + total + ' done today' : 'Nothing due today'
    root.querySelector('.today-sub').textContent = complete ? 'Nice work. Enjoy the free time.' : total ? total - done + ' left to go' : 'Add a task to get started'
    const badge = root.querySelector('.streak')
    badge.hidden = streak < 1
    badge.textContent = '🔥 ' + streak + (streak === 1 ? ' day' : '-day streak')
    if (complete && !prevComplete) celebrate(root.querySelector('.ring'))
    prevComplete = complete
  }
  return { update }
}
