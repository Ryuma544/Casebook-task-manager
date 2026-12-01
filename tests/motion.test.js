import { describe, it, expect } from 'vitest'
import { carryLegacyReduceMotion, resolveReduceMotion } from '../src/desk/motion.js'

describe('the reduce-motion choice', () => {
  it('follows Windows while the desk has not chosen', () => {
    expect(resolveReduceMotion(null, true)).toBe(true)
    expect(resolveReduceMotion(null, false)).toBe(false)
    expect(resolveReduceMotion(undefined, true)).toBe(true)
    expect(resolveReduceMotion(undefined, false)).toBe(false)
  })

  it('keeps an explicit choice even when Windows disagrees', () => {
    expect(resolveReduceMotion(false, true)).toBe(false)
    expect(resolveReduceMotion(true, false)).toBe(true)
  })
})

describe('the legacy reduce-motion preference', () => {
  it('carries an old explicit "on" over as the desk choice', () => {
    const prefs = carryLegacyReduceMotion({ reduceMotion: true })
    expect(prefs.reduceMotionChoice).toBe(true)
    expect('reduceMotion' in prefs).toBe(false)
    // The migrated desk reduces even where Windows is set to full.
    expect(resolveReduceMotion(prefs.reduceMotionChoice, false)).toBe(true)
  })

  it('does not turn an old "off" into a choice', () => {
    const prefs = carryLegacyReduceMotion({ reduceMotion: false })
    expect(prefs.reduceMotionChoice == null).toBe(true)
    expect('reduceMotion' in prefs).toBe(false)
    // So it goes back to following Windows, as it was meant to.
    expect(resolveReduceMotion(prefs.reduceMotionChoice, true)).toBe(true)
    expect(resolveReduceMotion(prefs.reduceMotionChoice, false)).toBe(false)
  })

  it('never overrides a choice the desk has since stored', () => {
    const prefs = carryLegacyReduceMotion({ reduceMotion: true, reduceMotionChoice: false })
    expect(prefs.reduceMotionChoice).toBe(false)
    expect('reduceMotion' in prefs).toBe(false)
  })

  it('leaves preferences that never had the old key alone', () => {
    const prefs = carryLegacyReduceMotion({ sound: true })
    expect(prefs.reduceMotionChoice == null).toBe(true)
    expect('reduceMotion' in prefs).toBe(false)
    expect(prefs.sound).toBe(true)
  })
})
