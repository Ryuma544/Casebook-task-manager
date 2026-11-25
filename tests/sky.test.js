import { describe, expect, it } from 'vitest'
import { daylightAt, seasonFor, sunPlacement, sunTimes } from '../src/desk/sky.js'

// Day length is used rather than a clock time so these hold in any timezone.
function dayLength(date, latitude, longitude) {
  const sun = sunTimes(date, latitude, longitude)
  return sun.sunset - sun.sunrise
}

describe('sunTimes', () => {
  it('gives London a long June day and a short December one', () => {
    expect(dayLength(new Date(2026, 5, 21), 51.5072, -0.1276)).toBeCloseTo(16.6, 0)
    expect(dayLength(new Date(2026, 11, 21), 51.5072, -0.1276)).toBeCloseTo(7.8, 0)
  })

  it('keeps a southern-hemisphere December day long', () => {
    // Sydney: the same date that is midwinter in London is midsummer here.
    expect(dayLength(new Date(2026, 11, 21), -33.8688, 151.2093)).toBeCloseTo(14.4, 0)
  })

  it('is steady near the equator', () => {
    expect(dayLength(new Date(2026, 5, 21), 13.0827, 80.2707)).toBeCloseTo(12.85, 0)
    expect(dayLength(new Date(2026, 11, 21), 13.0827, 80.2707)).toBeCloseTo(11.35, 0)
  })

  it('handles the polar day and night', () => {
    expect(sunTimes(new Date(2026, 5, 21), 78.2, 15.6).polar).toBe('day')
    expect(sunTimes(new Date(2026, 11, 21), 78.2, 15.6).polar).toBe('night')
  })
})

describe('daylightAt', () => {
  const sun = sunTimes(new Date(2026, 5, 21), 51.5072, -0.1276)

  it('is full at solar noon and dark at solar midnight', () => {
    expect(daylightAt(sun.noon, sun)).toBe(1)
    expect(daylightAt((sun.noon + 12) % 24, sun)).toBe(0)
  })

  it('is half-light on the edges', () => {
    expect(daylightAt(sun.sunrise, sun)).toBeCloseTo(0.5, 1)
    expect(daylightAt(sun.sunset, sun)).toBeCloseTo(0.5, 1)
  })
})

describe('sunPlacement', () => {
  const sun = sunTimes(new Date(2026, 5, 21), 13.0827, 80.2707)

  it('runs from the horizon at sunrise to overhead at noon', () => {
    expect(sunPlacement(sun.sunrise, sun).height).toBeCloseTo(0, 5)
    expect(sunPlacement(sun.noon, sun).height).toBeCloseTo(1, 2)
    expect(sunPlacement(sun.sunset, sun).height).toBeCloseTo(0, 5)
    expect(sunPlacement(sun.sunrise, sun).arc).toBeCloseTo(0, 5)
    expect(sunPlacement(sun.sunset, sun).arc).toBeCloseTo(1, 5)
  })

  it('is below the horizon before sunrise and after sunset', () => {
    expect(sunPlacement(sun.sunrise - 1, sun).height).toBe(0)
    expect(sunPlacement(sun.sunset + 1, sun).height).toBe(0)
  })

  it('moves continuously, so the disc never jumps', () => {
    let previous = sunPlacement(sun.sunrise - 0.5, sun)
    let biggestStep = 0
    for (let minute = 1; minute <= 24 * 60; minute += 1) {
      const next = sunPlacement(sun.sunrise - 0.5 + minute / 60, sun)
      biggestStep = Math.max(biggestStep, Math.abs(next.height - previous.height))
      previous = next
    }
    // A whole day sampled each minute: no step is bigger than a hair.
    expect(biggestStep).toBeLessThan(0.01)
  })
})

describe('seasonFor', () => {
  it('names the northern seasons', () => {
    expect(seasonFor(new Date(2026, 0, 15), 51.5)).toBe('winter')
    expect(seasonFor(new Date(2026, 3, 15), 51.5)).toBe('spring')
    expect(seasonFor(new Date(2026, 6, 15), 51.5)).toBe('summer')
    expect(seasonFor(new Date(2026, 9, 15), 51.5)).toBe('autumn')
  })

  it('turns the seasons over below the equator', () => {
    expect(seasonFor(new Date(2026, 6, 15), -33.9)).toBe('winter')
    // 25 December, not 15: the astronomical seasons turn on the 21st.
    expect(seasonFor(new Date(2026, 11, 25), -33.9)).toBe('summer')
    expect(seasonFor(new Date(2026, 11, 15), -33.9)).toBe('spring')
  })
})
