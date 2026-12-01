import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { MINUTE, timekeeper, timekeeperState } from '../src/desk/components/TimekeeperState.jsx'

// The clock reaches for the browser's timers and its drawer. Node has neither,
// so the test lends it a small one; the module itself guards the drawer on the
// way in, so importing it before this runs is safe.
const drawer = new Map()
globalThis.window = {
  setTimeout: (fn, ms, ...rest) => setTimeout(fn, ms, ...rest),
  clearTimeout: (id) => clearTimeout(id),
  setInterval: (fn, ms, ...rest) => setInterval(fn, ms, ...rest),
  clearInterval: (id) => clearInterval(id),
  localStorage: {
    getItem: (key) => (drawer.has(key) ? drawer.get(key) : null),
    setItem: (key, value) => drawer.set(key, String(value)),
    removeItem: (key) => drawer.delete(key)
  }
}

const STORE_KEY = 'tasks-desk-timekeeper'
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function reload() {
  vi.resetModules()
  return import('../src/desk/components/TimekeeperState.jsx')
}

describe('the timekeeper clock', () => {
  beforeEach(() => {
    drawer.clear()
    timekeeper.setPreset(5 * MINUTE)
    timekeeper.resetTimer()
    timekeeper.resetStopwatch()
  })

  afterEach(() => {
    timekeeper.resetTimer()
    timekeeper.resetStopwatch()
  })

  it('stands as an alarm when it runs out, and clears when it is answered', async () => {
    timekeeper.setPreset(150)
    timekeeper.toggleTimer()
    expect(timekeeperState().timerRunning).toBe(true)

    await wait(520)
    const finished = timekeeperState()
    expect(finished.timerRunning).toBe(false)
    expect(finished.timerDone).toBe(true)
    expect(finished.remaining).toBe(0)

    timekeeper.resetTimer()
    expect(timekeeperState().timerDone).toBe(false)
  })

  it('snoozes into a fresh five minutes and rings again after them', async () => {
    timekeeper.setPreset(150)
    timekeeper.toggleTimer()
    await wait(520)
    expect(timekeeperState().timerDone).toBe(true)

    timekeeper.snoozeTimer()
    const snoozed = timekeeperState()
    expect(snoozed.timerDone).toBe(false)
    expect(snoozed.timerRunning).toBe(true)
    expect(snoozed.timerTotal).toBe(5 * MINUTE)
    expect(snoozed.remaining).toBeGreaterThan(5 * MINUTE - 2000)
  })

  it('writes the running countdown down as the moment it will end', async () => {
    timekeeper.setPreset(3 * MINUTE)
    timekeeper.toggleTimer()

    const saved = JSON.parse(drawer.get(STORE_KEY))
    expect(saved.timerRunning).toBe(true)
    expect(saved.timerEnd).toBeGreaterThan(Date.now())
    expect(saved.timerEnd - Date.now()).toBeLessThanOrEqual(3 * MINUTE)
    expect(saved.timerTotal).toBe(3 * MINUTE)
  })

  it('brings a running countdown back after a reload', async () => {
    timekeeper.setPreset(3 * MINUTE)
    timekeeper.toggleTimer()
    await wait(60)

    const fresh = await reload()
    const restored = fresh.timekeeperState()
    expect(restored.timerRunning).toBe(true)
    expect(restored.remaining).toBeGreaterThan(3 * MINUTE - 5000)
    expect(restored.remaining).toBeLessThanOrEqual(3 * MINUTE)
    fresh.timekeeper.resetTimer()
  })

  it('comes back ringing if it ran out while the desk was shut', async () => {
    drawer.set(STORE_KEY, JSON.stringify({
      elapsed: 0,
      stopwatchRunning: false,
      stopwatchStartedAt: 0,
      remaining: 0,
      timerTotal: 5 * MINUTE,
      timerRunning: true,
      timerEnd: Date.now() - 60 * 1000,
      timerDone: false
    }))

    const fresh = await reload()
    const restored = fresh.timekeeperState()
    expect(restored.timerDone).toBe(true)
    expect(restored.timerRunning).toBe(false)
    expect(restored.remaining).toBe(0)
    fresh.timekeeper.resetTimer()
  })

  it('keeps a running stopwatch across a reload without losing its seconds', async () => {
    drawer.clear()
    timekeeper.resetStopwatch()
    timekeeper.toggleStopwatch()
    await wait(120)

    const fresh = await reload()
    const restored = fresh.timekeeperState()
    expect(restored.stopwatchRunning).toBe(true)
    expect(restored.elapsed).toBeGreaterThan(100)
    fresh.timekeeper.resetStopwatch()
  })
})
