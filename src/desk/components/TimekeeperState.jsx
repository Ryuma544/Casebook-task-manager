import { useSyncExternalStore } from 'react'
import { beep, tick } from '../sound.js'

// The desk has one clock, not one per widget. It lives here, outside React, so
// closing the case, leaving the room or unmounting every face leaves the
// stopwatch and the countdown running — and the desk watch and the case can
// never disagree about the time.

const MAX_HUNDREDTHS = 99 * 60 * 100 + 59 * 100 + 99
const MAX_TIMER_MS = (99 * 3600 + 59 * 60 + 59) * 1000

export const MINUTE = 60 * 1000
export const DEFAULT_TIMER = 5 * MINUTE
// What a snooze is worth. The panel labels its button from this, so the words
// and the minutes cannot drift apart.
export const SNOOZE_MINUTES = 5
export const PRESETS = [
  { label: '1 min', ms: 1 * MINUTE },
  { label: '3 min', ms: 3 * MINUTE },
  { label: '5 min', ms: 5 * MINUTE },
  { label: '10 min', ms: 10 * MINUTE },
  { label: '15 min', ms: 15 * MINUTE },
  { label: '25 min', ms: 25 * MINUTE }
]

export function formatElapsed(ms) {
  const hundredths = Math.min(Math.floor(ms / 10), MAX_HUNDREDTHS)
  const minutes = Math.floor(hundredths / 6000)
  const seconds = Math.floor(hundredths / 100) % 60
  const fraction = hundredths % 100
  return (
    String(minutes).padStart(2, '0') + ':' +
    String(seconds).padStart(2, '0') + '.' +
    String(fraction).padStart(2, '0')
  )
}

// A countdown rounds up, so a five minute timer reads 05:00 the moment it
// starts and only shows 00:00 when it has actually run out.
export function formatCountdown(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = total % 60
  const mm = String(minutes).padStart(2, '0')
  const ss = String(seconds).padStart(2, '0')
  return hours > 0 ? hours + ':' + mm + ':' + ss : mm + ':' + ss
}

const state = {
  stopwatchRunning: false,
  elapsed: 0,
  remaining: DEFAULT_TIMER,
  timerTotal: DEFAULT_TIMER,
  timerRunning: false,
  timerDone: false
}

let snapshot = { ...state }
let sound = true
const listeners = new Set()

function emit() {
  snapshot = { ...state }
  for (const listener of listeners) listener()
}

function subscribe(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function getSnapshot() {
  return snapshot
}

let elapsedStart = 0
let elapsedTimer = 0
let countdownTimer = 0
let countdownEnd = 0
let beatTimer = 0
let beat = 0

// The clock is the one thing on the desk that has to survive a reload: a timer
// set for the next half hour is a promise to the reader, not to this tab. Only
// moves are written down — a running stopwatch is stored as the moment it
// started, so a tick never touches the drawer.
const STORE_KEY = 'tasks-desk-timekeeper'

function persist() {
  try {
    window.localStorage.setItem(STORE_KEY, JSON.stringify({
      elapsed: state.elapsed,
      stopwatchRunning: state.stopwatchRunning,
      stopwatchStartedAt: state.stopwatchRunning ? Date.now() - state.elapsed : 0,
      remaining: state.remaining,
      timerTotal: state.timerTotal,
      timerRunning: state.timerRunning,
      timerEnd: state.timerRunning ? Date.now() + state.remaining : 0,
      timerDone: state.timerDone
    }))
  } catch (error) {
    /* a full drawer is still a drawer */
  }
}

// Every move the reader makes is written down and a tick deliberately is not.
function commit() {
  persist()
  emit()
  updateMovement()
}

// Bring the clock back as it was left. A countdown that ran out while the desk
// was shut comes back as a standing alarm: nobody was there to hear it, so it
// is still ringing.
function restore() {
  let saved = null
  try {
    saved = JSON.parse(window.localStorage.getItem(STORE_KEY) || 'null')
  } catch (error) {
    saved = null
  }
  if (!saved) return

  const now = Date.now()
  if (Number.isFinite(saved.timerTotal)) {
    state.timerTotal = Math.min(Math.max(saved.timerTotal, MINUTE), MAX_TIMER_MS)
  }
  if (Number.isFinite(saved.remaining)) {
    state.remaining = Math.min(Math.max(saved.remaining, 0), state.timerTotal)
  }

  if (saved.stopwatchRunning && Number.isFinite(saved.stopwatchStartedAt)) {
    state.elapsed = Math.min(Math.max(0, now - saved.stopwatchStartedAt), MAX_HUNDREDTHS * 10)
    state.stopwatchRunning = true
    elapsedStart = performance.now() - state.elapsed
    elapsedTimer = window.setInterval(elapsedBeat, 40)
  } else if (Number.isFinite(saved.elapsed)) {
    state.elapsed = Math.min(Math.max(0, saved.elapsed), MAX_HUNDREDTHS * 10)
  }

  if (saved.timerDone) {
    state.timerDone = true
    state.remaining = 0
  } else if (saved.timerRunning && Number.isFinite(saved.timerEnd)) {
    const left = saved.timerEnd - now
    if (left > 0) {
      state.remaining = left
      state.timerRunning = true
      countdownEnd = performance.now() + left
      startCountdown()
    } else {
      state.remaining = 0
      state.timerDone = true
    }
  }

  updateMovement()
  emit()
}

function stopElapsed() {
  window.clearInterval(elapsedTimer)
  elapsedTimer = 0
}

function stopCountdown() {
  window.clearTimeout(countdownTimer)
  countdownTimer = 0
}

// The escapement only ticks while a face is counting, so the desk is quiet
// when nothing is running.
function updateMovement() {
  const counting = (state.stopwatchRunning || state.timerRunning) && sound
  if (counting && !beatTimer) {
    beatTimer = window.setInterval(() => {
      tick(true, beat % 2 === 1)
      beat += 1
    }, 1000)
  } else if (!counting && beatTimer) {
    window.clearInterval(beatTimer)
    beatTimer = 0
  }
}

function elapsedBeat() {
  state.elapsed = Math.min(performance.now() - elapsedStart, MAX_HUNDREDTHS * 10)
  emit()
}

function countdownBeat() {
  const left = Math.max(0, countdownEnd - performance.now())
  state.remaining = left
  emit()
  if (left > 0) {
    countdownTimer = window.setTimeout(countdownBeat, 120)
    return
  }
  state.timerRunning = false
  state.timerDone = true
  commit()
  beep(sound)
  window.setTimeout(() => beep(sound), 760)
  // A beep is inaudible when the window is hidden in the tray, so the
  // countdown also raises an OS notification.
  window.taskBridge?.notify?.({
    title: 'Timer ran out',
    body: 'The timer ran out.'
  })
}

function startCountdown() {
  stopCountdown()
  countdownTimer = window.setTimeout(countdownBeat, 120)
}

export function setTimekeeperSound(enabled) {
  sound = Boolean(enabled)
  updateMovement()
}

export const timekeeper = {
  toggleStopwatch() {
    if (state.stopwatchRunning) {
      state.stopwatchRunning = false
      stopElapsed()
    } else {
      elapsedStart = performance.now() - state.elapsed
      state.stopwatchRunning = true
      elapsedTimer = window.setInterval(elapsedBeat, 40)
    }
    commit()
  },

  resetStopwatch() {
    stopElapsed()
    state.stopwatchRunning = false
    state.elapsed = 0
    commit()
  },

  toggleTimer() {
    if (state.timerRunning) {
      state.remaining = Math.max(0, countdownEnd - performance.now())
      state.timerRunning = false
      stopCountdown()
    } else {
      const left = state.remaining > 0 ? state.remaining : state.timerTotal
      if (left <= 0) return
      countdownEnd = performance.now() + left
      state.remaining = left
      state.timerDone = false
      state.timerRunning = true
      startCountdown()
    }
    commit()
  },

  // Five more minutes, and the dial tells the truth about them: the length
  // follows the snooze rather than leaving a fresh countdown on a spent arc.
  snoozeTimer() {
    const ms = SNOOZE_MINUTES * MINUTE
    stopCountdown()
    state.timerTotal = ms
    state.remaining = ms
    state.timerDone = false
    state.timerRunning = true
    countdownEnd = performance.now() + ms
    startCountdown()
    commit()
  },

  resetTimer() {
    stopCountdown()
    state.timerRunning = false
    state.timerDone = false
    state.remaining = state.timerTotal
    commit()
  },

  setPreset(ms) {
    stopCountdown()
    state.timerRunning = false
    state.timerDone = false
    state.timerTotal = ms
    state.remaining = ms
    commit()
  },

  // One minute either way, never shorter than a minute and never past the
  // watch's ninety-nine hour face.
  shiftTimer(delta) {
    const base = state.timerRunning
      ? Math.max(0, countdownEnd - performance.now())
      : state.remaining
    const next = Math.min(MAX_TIMER_MS, Math.max(MINUTE, base + delta))
    stopCountdown()
    state.timerRunning = false
    state.timerDone = false
    state.timerTotal = next
    state.remaining = next
    commit()
  }
}

export function useTimekeeper() {
  const reading = useSyncExternalStore(subscribe, getSnapshot)
  return { ...reading, ...timekeeper }
}

// Whether a finished timer is still standing. The room subscribes to this and
// nothing else, so a ringing watch never costs a render per tick of the clock.
export function useTimekeeperAlarm() {
  return useSyncExternalStore(subscribe, () => snapshot.timerDone)
}

// Read-only state for the verification driver and the tests, so the clock can
// be checked by what it says rather than by a screenshot of its face.
export function timekeeperState() {
  return { ...snapshot }
}

restore()
