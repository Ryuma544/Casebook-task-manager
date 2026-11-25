// The sun's clock for a place and a day, plus the season.
//
// Sunrise and sunset are derived from the solar declination, so the desk's
// window follows the real day length where the reader is: a December afternoon
// in London goes dark long before one in Chennai, and a June evening the other
// way round. Times are local clock hours (0–24); the accuracy is a couple of
// minutes, which is all a window and a set of floodlights need.

const RAD = Math.PI / 180
const DAY_MS = 86400000
const ZENITH = 90.833 // the sun's centre at sunrise, with refraction

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

function dayOfYear(date) {
  const start = Date.UTC(date.getFullYear(), 0, 1)
  const here = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())
  return Math.round((here - start) / DAY_MS) + 1
}

function smoothstep(value, edge0, edge1) {
  const t = clamp((value - edge0) / (edge1 - edge0), 0, 1)
  return t * t * (3 - 2 * t)
}

// { noon, sunrise, sunset, polar } in local clock hours. `polar` is 'day' or
// 'night' when the sun never sets or never rises, and null everywhere else.
export function sunTimes(date, latitude, longitude) {
  const lat = clamp(Number.isFinite(latitude) ? latitude : 0, -89.5, 89.5)
  const lon = Number.isFinite(longitude) ? longitude : 0
  const n = dayOfYear(date)
  const decl = 23.44 * Math.sin(RAD * (360 / 365) * (284 + n))

  const numerator = Math.cos(RAD * ZENITH) - Math.sin(RAD * lat) * Math.sin(RAD * decl)
  const denominator = Math.cos(RAD * lat) * Math.cos(RAD * decl)
  const cosHourAngle = denominator === 0 ? 0 : numerator / denominator
  const polar = cosHourAngle >= 1 ? 'night' : cosHourAngle <= -1 ? 'day' : null
  const halfDay = polar ? (polar === 'day' ? 12 : 0) : Math.acos(cosHourAngle) / RAD / 15

  // The difference between the mean and the true sun, in minutes.
  const b = RAD * (360 / 365) * (n - 81)
  const equation = 9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b)
  const zoneEast = -date.getTimezoneOffset() / 60
  const noon = 12 - lon / 15 + zoneEast - equation / 60

  return { noon, sunrise: noon - halfDay, sunset: noon + halfDay, polar }
}

// 0 at night, 1 in full day, with a soft hour either side of the sun's edge.
export function daylightAt(hour, sun) {
  if (!sun) return 0.5
  if (sun.polar === 'day') return 1
  if (sun.polar === 'night') return 0
  const dawn = smoothstep(hour, sun.sunrise - 0.9, sun.sunrise + 0.9)
  const dusk = 1 - smoothstep(hour, sun.sunset - 0.9, sun.sunset + 0.9)
  return Math.min(dawn, dusk)
}

// Where the sun stands at a local hour: `arc` runs 0 at sunrise to 1 at sunset,
// and `height` is the sine of it (0 on the horizon, 1 overhead). Continuous in
// the hour, so the disc creeps across the pane rather than stepping with the
// sky repaint.
export function sunPlacement(hour, sun) {
  if (!sun || sun.polar === 'night') return { arc: 0, height: 0 }
  if (sun.polar === 'day') return { arc: 0.5, height: 1 }
  const dayLength = Math.max(0.5, sun.sunset - sun.sunrise)
  const arc = (hour - sun.sunrise) / dayLength
  // Exactly zero outside the day, not 1e-16 from sin(pi) at the edges.
  return {
    arc,
    height: arc <= 0 || arc >= 1 ? 0 : Math.sin(Math.PI * arc)
  }
}

// The astronomical season, flipped below the equator.
export function seasonFor(date, latitude) {
  const key = (date.getMonth() + 1) * 100 + date.getDate()
  let season
  if (key >= 320 && key < 621) season = 'spring'
  else if (key >= 621 && key < 923) season = 'summer'
  else if (key >= 923 && key < 1221) season = 'autumn'
  else season = 'winter'
  if (latitude < 0) {
    return { spring: 'autumn', summer: 'winter', autumn: 'spring', winter: 'summer' }[season]
  }
  return season
}
