// App bootstrap: pick the platform, load data, build the views, then start the
// reminder scheduler. All platform differences live behind `platform`.

import '@fontsource/inter/400.css'
import '@fontsource/inter/500.css'
import '@fontsource/inter/600.css'
import './styles.css'

import { $, $$, esc, icon } from './ui/dom.js'
import { createPlatform } from './platform/index.js'
import { createStore } from './state.js'
import { createReminders } from './reminders/index.js'
import { nextUp, SNOOZE_CHOICES } from './reminders/plan.js'
import { createTaskActions } from './ui/actions.js'
import { createListView } from './ui/list.js'
import { createCalendarView } from './ui/calendar.js'
import { createTimetableView } from './ui/timetable.js'
import { createSettingsView } from './ui/settings.js'
import { createClassSchedule } from './ui/classSchedule.js'
import { showToast, announce } from './ui/toast.js'
import { beep, unlockAudio } from './ui/sound.js'
import { celebrate } from './ui/fx.js'
import { attachSwipe } from './ui/swipe.js'
import { createToday } from './ui/today.js'
import { exportBackup } from './backup.js'
import { fmtDue, fmtFull } from './dates.js'

let platform
let today
let store
let reminders
let actions
let listView
let calendarView
let timetable
let settingsView
let classSchedule
let screen = 'list'

function isDarkTheme(theme) {
  return theme === 'dark' ||
    (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches)
}

function applyTheme() {
  const theme = store.getSettings().theme
  document.documentElement.dataset.theme = theme
  try { localStorage.setItem('task-reminder-theme', theme) } catch (error) { /* blocked */ }

  const isDark = isDarkTheme(theme)
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', isDark ? '#070708' : '#f2ece1')

  const button = $('#themeBtn')
  if (button) {
    button.setAttribute('aria-checked', String(isDark))
    button.setAttribute('aria-label', isDark ? 'Switch to light theme' : 'Switch to dark theme')
    button.dataset.tip = isDark ? 'Switch to light' : 'Switch to dark'
  }
}

function updateSoundButton() {
  const sound = store.getSettings().sound
  const button = $('#soundBtn')
  button.innerHTML = icon(sound ? 'volume' : 'volumeOff', 16)
  button.setAttribute('aria-pressed', String(sound))
  button.dataset.tip = sound ? 'Sound on' : 'Sound off'
  button.setAttribute('aria-label', sound ? 'Mute reminder sound' : 'Enable reminder sound')
}

function updateNextUp() {
  const el = $('#nextUp')
  const task = nextUp(store.getTasks())
  if (!task) {
    el.hidden = true
    el.textContent = ''
    return
  }
  const hour12 = store.getSettings().hour12
  el.hidden = false
  el.innerHTML = 'Next: <strong>' + esc(task.title) + '</strong> · ' + esc(fmtDue(task.dueAt, Date.now(), hour12))
  el.title = task.title + ' — ' + fmtFull(task.dueAt, hour12)
}

async function updateNotice() {
  const notice = $('#notice')
  const text = $('#noticeText')
  const enable = $('#noticeEnable')
  const settings = store.getSettings()

  if (!settings.notify || settings.notifyPromptDismissed) {
    notice.hidden = true
    return
  }
  const state = await platform.notificationState()
  if (!state.supported || state.permission === 'granted') {
    notice.hidden = true
    return
  }
  notice.hidden = false
  enable.hidden = state.permission === 'denied'
  text.textContent = state.permission === 'denied'
    ? 'Notifications are blocked. Allow them in system settings to hear about reminders.'
    : 'Notifications are off. Reminders will only appear while the app is open.'
}

function updateBackupNudge() {
  const banner = $('#backupNotice')
  const settings = store.getSettings()
  const tasks = store.getTasks().filter((task) => !task.deletedAt)
  const week = 7 * 24 * 3600 * 1000
  const now = Date.now()

  // Start the clock at the first task (or the last backup, if there was one),
  // so a brand new install does not ask for a backup immediately.
  const oldestTask = tasks.reduce((oldest, task) => Math.min(oldest, task.createdAt || now), now)
  const since = settings.lastBackupAt > 0 ? settings.lastBackupAt : oldestTask
  const needsBackup = tasks.length > 0 && now - since > week
  const dismissedRecently = settings.backupNudgeDismissed > 0 && now - settings.backupNudgeDismissed < week
  banner.hidden = !(needsBackup && !dismissedRecently)
}

function showScreen(next, options = {}) {
  if (next === 'tasks') next = store.getSettings().view === 'calendar' ? 'calendar' : 'list'
  screen = next

  const views = {
    list: $('#view-list'),
    calendar: $('#view-calendar'),
    timetable: $('#view-timetable'),
    settings: $('#view-settings')
  }
  // On a wide desktop, keep the task list beside the timetable so the two can
  // be read together. Narrow screens still show one view at a time.
  const wide = window.matchMedia('(min-width: 1024px)').matches
  const split = next === 'timetable' && wide
  document.querySelector('.app')?.classList.toggle('app--split', split)

  Object.entries(views).forEach(([key, el]) => {
    if (el) el.hidden = key !== next && !(split && key === 'list')
  })

  $$('.view-tab').forEach((tab) => {
    const active = (next === 'list' || next === 'calendar') && tab.dataset.view === next
    tab.setAttribute('aria-selected', String(active))
    tab.tabIndex = active ? 0 : -1
  })
  $('#timetableBtn').setAttribute('aria-pressed', String(next === 'timetable'))
  $('#settingsBtn').setAttribute('aria-pressed', String(next === 'settings'))

  if (next === 'calendar') calendarView.render()
  if (next === 'timetable') timetable.show()
  if (next === 'settings') settingsView.refresh()
  if (options.preserveScroll) window.scrollTo(0, options.scrollTop || 0)
  else window.scrollTo(0, 0)
}

function focusTask(taskId) {
  if (!taskId) return
  store.setSettings({ view: 'list', filter: 'all', search: '', tagFilter: [], priorityFilter: 'all' })
  showScreen('list')
  requestAnimationFrame(() => {
    let row = null
    try {
      row = document.querySelector('#groups .task[data-id="' + CSS.escape(taskId) + '"]')
    } catch (error) {
      row = document.querySelector('#groups .task[data-id="' + taskId + '"]')
    }
    if (!row) return
    row.scrollIntoView({ block: 'center', behavior: 'smooth' })
    row.querySelector('.task-check')?.focus()
  })
}

function reviewOverdue() {
  store.setSettings({ view: 'list', filter: 'active', search: '', tagFilter: [], priorityFilter: 'all' })
  showScreen('list')
  requestAnimationFrame(() => {
    document.querySelector('#groups [data-group="overdue"]')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  })
}

function reminderToast({ task, overdue }) {
  const settings = store.getSettings()
  beep(settings.sound)
  const snoozes = SNOOZE_CHOICES.map((choice) => ({
    label: choice.value === 'tomorrow' ? 'Tomorrow' : choice.value === 60 ? '1 hr' : choice.value + ' min',
    onClick: () => actions.snooze(task, choice.value)
  }))
  showToast({
    title: task.title,
    description: (overdue ? 'Overdue · ' : 'Due · ') + fmtFull(task.dueAt, settings.hour12),
    role: 'alert',
    duration: 45000,
    actions: [
      { label: 'Done', onClick: () => actions.complete(task) },
      ...snoozes
    ]
  })
  announce('Reminder: ' + task.title)
}

async function bindChrome() {
  $$('.view-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      store.setSettings({ view: tab.dataset.view })
      showScreen(tab.dataset.view)
    })
  })

  $$('[data-screen]').forEach((button) => {
    button.addEventListener('click', () => showScreen(button.dataset.screen))
  })

  $('#soundBtn').addEventListener('click', () => {
    const sound = !store.getSettings().sound
    if (sound) { unlockAudio(); beep(true) }
    store.setSettings({ sound })
    announce(sound ? 'Reminder sound on' : 'Reminder sound off')
  })

  $('#themeBtn').addEventListener('click', () => {
    const next = isDarkTheme(store.getSettings().theme) ? 'light' : 'dark'
    store.setSettings({ theme: next })
    announce('Theme: ' + next)
  })

  $('#noticeEnable').addEventListener('click', async () => {
    const permission = await platform.requestNotifications()
    const granted = permission === 'granted'
    store.setSettings({ notify: granted, notifyPromptDismissed: granted })
    showToast({
      title: granted ? 'Notifications enabled' : 'Notifications not enabled',
      duration: 4000
    })
    updateNotice()
  })

  $('#noticeDismiss').addEventListener('click', () => {
    store.setSettings({ notifyPromptDismissed: true })
    updateNotice()
  })

  $('#backupNow').addEventListener('click', async () => {
    try {
      const result = await exportBackup({ store, platform })
      showToast({ title: 'Backup saved', description: result.name, duration: 4500 })
    } catch (error) {
      showToast({ title: 'Backup failed', description: String(error.message || error), duration: 6000 })
    }
  })

  $('#backupDismiss').addEventListener('click', () => {
    store.setSettings({ backupNudgeDismissed: Date.now() })
  })

  document.addEventListener('keydown', (event) => {
    if ((event.metaKey || event.ctrlKey) && (event.key === 'k' || event.key === 'K')) {
      event.preventDefault()
      if (screen !== 'list' && screen !== 'calendar') showScreen('list')
      $('#title')?.focus()
      $('#title')?.select()
    }
  })

  window.matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => {
    if (store.getSettings().theme === 'system') applyTheme()
  })

  // Re-evaluate the desktop split when the window crosses the breakpoint.
  let resizeTimer = null
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer)
    resizeTimer = setTimeout(() => {
      const scrollTop = window.scrollY
      showScreen(screen, { preserveScroll: true, scrollTop })
    }, 140)
  })
}

async function boot() {
  platform = await createPlatform()

  let tasks = []
  let settings = null
  try {
    settings = await platform.storage.getSettings()
    tasks = await platform.storage.getAllTasks()
  } catch (error) {
    console.error('Could not read local data', error)
    showToast({ title: 'Storage unavailable', description: 'Changes will not be saved.', duration: 8000 })
  }

  store = createStore(platform.storage, { tasks, settings })
  store.purgeExpired().catch(() => {})

  applyTheme()
  updateSoundButton()

  reminders = createReminders({ platform, store })
  actions = createTaskActions({ store, reminders })
  classSchedule = createClassSchedule({ store })

  listView = createListView({ store, actions })
  calendarView = createCalendarView({ store, actions })
  timetable = createTimetableView({ platform, store })
  settingsView = createSettingsView({
    platform,
    store,
    openClassSchedule: classSchedule.open,
    onDataImported: () => timetable.refresh()
  })

  listView.init()
  calendarView.init()
  timetable.init()
  settingsView.init()

  await bindChrome()
  showScreen(store.getSettings().view === 'calendar' ? 'calendar' : 'list')
  today = createToday({ store })
  today.update()
  setInterval(() => today.update(), 60000)
  attachSwipe($('#groups'), {
    find: (id) => store.find(id),
    onComplete: (task) => {
      if (!task.done) celebrate(document.querySelector('.task[data-id="' + task.id + '"] .task-check') || document.body)
      actions.toggle(task)
    },
    onSnooze: (task) => actions.snooze(task, 15)
  })
  updateNextUp()
  updateNotice()
  updateBackupNudge()

  store.on('tasks', () => {
    today.update()
    updateNextUp()
    updateBackupNudge()
  })
  store.on('settings', () => {
    applyTheme()
    updateSoundButton()
    updateNextUp()
    updateBackupNudge()
  })

  await reminders.init({
    onFire: reminderToast,
    onMissed: (missed) => {
      showToast({
        title: missed.length + (missed.length === 1 ? ' task overdue' : ' tasks overdue'),
        description: 'They fell due while you were away.',
        role: 'alert',
        duration: 12000,
        actions: [{ label: 'Review', onClick: reviewOverdue }]
      })
    },
    onOpen: focusTask,
    onResume: () => store.reload()
  })

  setInterval(() => {
    const now = Date.now()
    listView.refreshLabels(now)
    calendarView.refreshLabels(now)
    updateNextUp()
  }, 30000)

  document.addEventListener('pointerdown', unlockAudio, { once: true })
  document.addEventListener('keydown', unlockAudio, { once: true })

  if (platform.id === 'web' && 'serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('./sw.js').catch(() => {})
  }
}

boot().catch((error) => {
  console.error('Failed to start', error)
  const app = document.querySelector('.app')
  if (app) {
    const note = document.createElement('p')
    note.className = 'fatal'
    note.textContent = 'Tasks could not start: ' + String(error.message || error)
    app.prepend(note)
  }
})

// Delight: burst + pop when a task is checked off (capture runs before the toggle).
document.addEventListener('click', (event) => {
  const box = event.target.closest?.('.task-check')
  if (!box || box.getAttribute('aria-checked') !== 'false') return
  const row = box.closest('.task')
  row?.classList.add('just-done')
  setTimeout(() => row?.classList.remove('just-done'), 700)
  celebrate(box)
}, true)
