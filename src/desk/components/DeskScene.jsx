import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { daylightAt, seasonFor, sunPlacement, sunTimes } from '../sky.js'
import { createPocketWatch, watchEnvironment } from './pocketWatchModel.js'
import cskLogoUrl from '../assets/csk-logo.svg'
import whistlePoduUrl from '../assets/whistle-podu.webp'

// ============================================================================
// The room behind the casebook.
//
// One persistent WebGL scene: a rainy London window, a scarred oak table and
// the objects of the desk. Everything the desk is for is modelled here — the
// trifold folio, the pocket stopwatch and the notes pinned to the wall — and
// every one of them answers to a tap. The lamp is also the light/dark switch.
// ============================================================================

const TABLE_Y = 0.63
const LOOK_AT = new THREE.Vector3(0, 1.05, -0.45)
const CAMERA_OFFSET = new THREE.Vector3(0, 2.85, 6.6)
const UP = new THREE.Vector3(0, 1, 0)

const ON_BG = new THREE.Color('#1a130f')
const OFF_BG = new THREE.Color('#080b12')
const ON_FOG = new THREE.Color('#1a130f')
const OFF_FOG = new THREE.Color('#0a0e17')
const ON_SKY = new THREE.Color('#5a4a3a')
const OFF_SKY = new THREE.Color('#243248')
const ON_GROUND = new THREE.Color('#120b07')
const OFF_GROUND = new THREE.Color('#070a10')

const NOTE_TONES = { cream: '#e8d7b2', manila: '#d8c08c', sage: '#cfceb0', blush: '#dec0ad' }

// Where the brass weather needle rests for each kind of sky, in degrees from
// upright (positive is clockwise).
const WEATHER_ANGLE = { sun: 58, cloud: 18, rain: -22, snow: -38, storm: -62 }

// The sky behind the window through the day. Each stop is a zenith and horizon
// colour; drawSky() interpolates between them and greys the lot for bad weather.
const SKY_STOPS = [
  { h: 0, top: '#060c1b', bottom: '#16223a' },
  { h: 5, top: '#0e1730', bottom: '#35405c' },
  { h: 6.5, top: '#4c5f86', bottom: '#d9986e' },
  { h: 9, top: '#7d9ab7', bottom: '#cfd9dc' },
  { h: 15, top: '#7a9ab8', bottom: '#d4dade' },
  { h: 18, top: '#55617f', bottom: '#e0a26a' },
  { h: 19.5, top: '#2c3350', bottom: '#a86a4b' },
  { h: 21, top: '#0b1224', bottom: '#1c2839' },
  { h: 24, top: '#060c1b', bottom: '#16223a' }
]

const WEATHER_SHADE = { sun: 1, cloud: 0.8, rain: 0.62, snow: 0.88, storm: 0.45 }
const WEATHER_TINT = { cloud: '#9aa5ad', rain: '#6d7883', snow: '#cfd9de', storm: '#4c565e' }
const WEATHER_CLEAR = { sun: 1, cloud: 0.45, rain: 0.15, snow: 0.4, storm: 0.08 }
const WEATHER_DIM = { sun: 1, cloud: 0.8, rain: 0.6, snow: 0.72, storm: 0.45 }
const WINDOW_NIGHT = new THREE.Color('#41608f')
const WINDOW_DAY = new THREE.Color('#cfd9e2')

// A season's own cast on the daytime sky, so the window reads differently in
// June and December even on a clear day.
const SEASON_TINT = {
  spring: '#a8c39a',
  summer: '#e6c88f',
  autumn: '#c48b4a',
  winter: '#8fa3b8'
}

// `daylight` is the real figure for the reader's place and date, computed from
// the sun's own times: the canvas must shade dawn and dusk by that, not by a
// fixed pair of hours.
function drawSky(ctx, w, h, hour, kind, season, daylight) {
  let from = SKY_STOPS[0]
  let to = SKY_STOPS[1]
  for (let i = 0; i < SKY_STOPS.length - 1; i += 1) {
    if (hour >= SKY_STOPS[i].h && hour <= SKY_STOPS[i + 1].h) {
      from = SKY_STOPS[i]
      to = SKY_STOPS[i + 1]
      break
    }
  }
  const span = Math.max(0.001, to.h - from.h)
  const t = THREE.MathUtils.clamp((hour - from.h) / span, 0, 1)
  const top = new THREE.Color(from.top).lerp(new THREE.Color(to.top), t)
  const bottom = new THREE.Color(from.bottom).lerp(new THREE.Color(to.bottom), t)
  const light = THREE.MathUtils.clamp(Number.isFinite(daylight) ? daylight : 0.5, 0, 1)
  const shade = WEATHER_SHADE[kind] ?? 0.8
  const seasonalHex = SEASON_TINT[season]
  if (seasonalHex) {
    const seasonal = new THREE.Color(seasonalHex)
    const amount = 0.22 * light
    top.lerp(seasonal, amount)
    bottom.lerp(seasonal, amount * 1.35)
  }
  const tintHex = WEATHER_TINT[kind]
  if (tintHex) {
    const tint = new THREE.Color(tintHex)
    const amount = 0.26 * (0.25 + light * 0.75)
    top.lerp(tint, amount)
    bottom.lerp(tint, amount * 1.25)
  }
  top.multiplyScalar(shade)
  bottom.multiplyScalar(shade)

  const gradient = ctx.createLinearGradient(0, 0, 0, h)
  gradient.addColorStop(0, '#' + top.getHexString())
  gradient.addColorStop(0.7, '#' + bottom.getHexString())
  gradient.addColorStop(1, '#' + bottom.clone().lerp(top, 0.3).getHexString())
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, w, h)

  const haze = ctx.createLinearGradient(0, h * 0.6, 0, h)
  haze.addColorStop(0, 'rgba(255, 246, 226, 0)')
  haze.addColorStop(1, 'rgba(255, 240, 214, ' + (0.05 + light * 0.14) + ')')
  ctx.fillStyle = haze
  ctx.fillRect(0, 0, w, h)
}

function drawWeatherFace(ctx, w, h, weather) {
  const cx = w / 2
  const cy = h / 2
  const r = w * 0.475
  ctx.clearRect(0, 0, w, h)

  const face = ctx.createRadialGradient(cx * 0.82, cy * 0.74, r * 0.08, cx, cy, r)
  face.addColorStop(0, '#fbf3de')
  face.addColorStop(0.66, '#f1e4c6')
  face.addColorStop(1, '#dccba5')
  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, Math.PI * 2)
  ctx.fillStyle = face
  ctx.fill()

  for (let i = 0; i < 180; i += 1) {
    const angle = Math.random() * Math.PI * 2
    const radius = Math.sqrt(Math.random()) * r
    ctx.fillStyle = 'rgba(120, 92, 48, ' + Math.random() * 0.04 + ')'
    ctx.beginPath()
    ctx.arc(cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius, Math.random() * 1.8, 0, Math.PI * 2)
    ctx.fill()
  }

  ctx.strokeStyle = 'rgba(96, 70, 34, 0.55)'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.arc(cx, cy, r * 0.93, 0, Math.PI * 2)
  ctx.stroke()

  for (let a = -60; a <= 60; a += 15) {
    const radians = (a * Math.PI) / 180
    const major = a % 30 === 0
    ctx.beginPath()
    ctx.moveTo(cx + Math.sin(radians) * r * 0.84, cy - Math.cos(radians) * r * 0.84)
    ctx.lineTo(cx + Math.sin(radians) * r * (major ? 0.7 : 0.75), cy - Math.cos(radians) * r * (major ? 0.7 : 0.75))
    ctx.strokeStyle = major ? '#54401f' : 'rgba(93, 68, 35, 0.6)'
    ctx.lineWidth = major ? 4 : 2.4
    ctx.stroke()
  }

  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = '#241b10'
  ctx.font = '600 ' + Math.round(w * 0.19) + 'px "Special Elite", "Courier New", serif'
  ctx.fillText(String(weather?.temp ?? '--') + '°', cx, cy + r * 0.27)

  ctx.fillStyle = '#725437'
  ctx.font = '700 ' + Math.round(w * 0.032) + 'px "Courier New", monospace'
  ctx.fillText(String(weather?.label || 'Clear').toUpperCase(), cx, cy + r * 0.5)

  ctx.beginPath()
  ctx.arc(cx + r * 0.55, cy + r * 0.5, w * 0.006, 0, Math.PI * 2)
  ctx.fillStyle = weather?.kind === 'sun' ? '#b9872f' : '#8e2b22'
  ctx.fill()
}

function canvasTexture(width, height, paint) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  paint(ctx, width, height)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  return texture
}

function woodTexture() {
  const texture = canvasTexture(1024, 512, (ctx, w, h) => {
    const base = ctx.createLinearGradient(0, 0, 0, h)
    base.addColorStop(0, '#4a2b16')
    base.addColorStop(0.34, '#3b2211')
    base.addColorStop(0.68, '#472a16')
    base.addColorStop(1, '#2b180c')
    ctx.fillStyle = base
    ctx.fillRect(0, 0, w, h)

    for (let i = 0; i < 560; i += 1) {
      const y = Math.random() * h
      const phase = Math.random() * Math.PI * 2
      const amp = 1.5 + Math.random() * 8
      ctx.beginPath()
      for (let x = 0; x <= w; x += 12) {
        const yy = y + Math.sin(x * 0.006 + phase) * amp + Math.sin(x * 0.019 + phase * 1.7) * amp * 0.35
        if (x === 0) ctx.moveTo(x, yy)
        else ctx.lineTo(x, yy)
      }
      const dark = Math.random() > 0.44
      ctx.strokeStyle = dark
        ? 'rgba(22, 11, 5, ' + (0.04 + Math.random() * 0.15) + ')'
        : 'rgba(201, 150, 88, ' + (0.02 + Math.random() * 0.07) + ')'
      ctx.lineWidth = 0.5 + Math.random() * 2.4
      ctx.stroke()
    }

    for (let k = 0; k < 6; k += 1) {
      const x = Math.random() * w
      const y = Math.random() * h
      for (let ring = 8; ring > -1; ring -= 1) {
        ctx.beginPath()
        ctx.ellipse(x, y, 6 + ring * 5, 3 + ring * 2.1, 0, 0, Math.PI * 2)
        ctx.strokeStyle = 'rgba(26, 13, 6, ' + (0.025 + ring * 0.011) + ')'
        ctx.lineWidth = 1
        ctx.stroke()
      }
    }

    ctx.strokeStyle = 'rgba(18, 9, 4, 0.55)'
    ctx.lineWidth = 2
    for (let i = 1; i < 4; i += 1) {
      const y = (h / 4) * i
      ctx.beginPath()
      ctx.moveTo(0, y)
      ctx.lineTo(w, y + 5)
      ctx.stroke()
    }
  })
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  texture.repeat.set(2.3, 1.15)
  return texture
}

function wallTexture() {
  const texture = canvasTexture(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#2a211a'
    ctx.fillRect(0, 0, w, h)
    for (let i = 0; i < 12000; i += 1) {
      const light = Math.random() > 0.5
      ctx.fillStyle = light
        ? 'rgba(255, 232, 196, ' + Math.random() * 0.035 + ')'
        : 'rgba(0, 0, 0, ' + Math.random() * 0.06 + ')'
      ctx.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 2, 1 + Math.random() * 2)
    }
    for (let i = 0; i < 22; i += 1) {
      ctx.beginPath()
      const x = Math.random() * w
      ctx.moveTo(x, 0)
      ctx.lineTo(x + (Math.random() - 0.5) * 40, h)
      ctx.strokeStyle = 'rgba(12, 8, 6, ' + (0.03 + Math.random() * 0.05) + ')'
      ctx.lineWidth = 1 + Math.random() * 3
      ctx.stroke()
    }
    const glow = ctx.createRadialGradient(w * 0.32, h * 0.34, 20, w * 0.32, h * 0.34, w * 0.75)
    glow.addColorStop(0, 'rgba(255, 208, 154, 0.06)')
    glow.addColorStop(1, 'rgba(0, 0, 0, 0.18)')
    ctx.fillStyle = glow
    ctx.fillRect(0, 0, w, h)
  })
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  texture.repeat.set(3, 2)
  return texture
}

function leatherTexture() {
  const texture = canvasTexture(512, 512, (ctx, w, h) => {
    const base = ctx.createLinearGradient(0, 0, w, h)
    base.addColorStop(0, '#55351f')
    base.addColorStop(0.45, '#452916')
    base.addColorStop(1, '#2c190d')
    ctx.fillStyle = base
    ctx.fillRect(0, 0, w, h)

    for (let i = 0; i < 7000; i += 1) {
      ctx.fillStyle = Math.random() > 0.5
        ? 'rgba(255, 218, 168, ' + Math.random() * 0.045 + ')'
        : 'rgba(16, 8, 3, ' + Math.random() * 0.08 + ')'
      ctx.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 2.5, 1 + Math.random() * 2)
    }
    for (let i = 0; i < 90; i += 1) {
      ctx.beginPath()
      const x = Math.random() * w
      const y = Math.random() * h
      ctx.ellipse(x, y, 1 + Math.random() * 3, 0.6 + Math.random() * 1.6, Math.random() * Math.PI, 0, Math.PI * 2)
      ctx.strokeStyle = 'rgba(20, 10, 4, ' + (0.06 + Math.random() * 0.09) + ')'
      ctx.lineWidth = 0.8
      ctx.stroke()
    }
  })
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  return texture
}

function paperBase(ctx, w, h) {
  const base = ctx.createLinearGradient(0, 0, w, h)
  base.addColorStop(0, '#f4e9d1')
  base.addColorStop(0.55, '#ead9b8')
  base.addColorStop(1, '#d9c39c')
  ctx.fillStyle = base
  ctx.fillRect(0, 0, w, h)

  for (let i = 0; i < 3400; i += 1) {
    ctx.fillStyle = 'rgba(120, 88, 45, ' + Math.random() * 0.05 + ')'
    ctx.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 2, 1)
  }
  const vignette = ctx.createRadialGradient(w * 0.5, h * 0.45, Math.min(w, h) * 0.3, w * 0.5, h * 0.45, Math.max(w, h) * 0.76)
  vignette.addColorStop(0, 'rgba(90, 60, 22, 0)')
  vignette.addColorStop(1, 'rgba(82, 52, 20, 0.34)')
  ctx.fillStyle = vignette
  ctx.fillRect(0, 0, w, h)
}

function drawTaskPage(ctx, w, h) {
  paperBase(ctx, w, h)
  ctx.textAlign = 'center'
  ctx.fillStyle = '#302314'
  ctx.font = '700 34px Georgia, "Times New Roman", serif'
  ctx.fillText('TASK MANAGER', w / 2, 62)
  ctx.font = '600 12px "Courier New", monospace'
  ctx.fillStyle = '#8a4a37'
  ctx.fillText('FOCUS.  PRIORITIZE.  GET IT DONE.', w / 2, 86)
  ctx.strokeStyle = 'rgba(94, 60, 30, 0.5)'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(46, 102)
  ctx.lineTo(w - 46, 102)
  ctx.stroke()

  ctx.textAlign = 'left'
  ctx.font = '700 14px "Courier New", monospace'
  ctx.fillStyle = '#5a432a'
  const times = ['09:00', '11:30', '14:00', '16:00', '17:30', '18:00']
  for (let i = 0; i < 6; i += 1) {
    const y = 144 + i * 36
    if (i === 3) {
      ctx.fillStyle = '#5a432a'
      ctx.fillText('— TOMORROW —', 46, y - 6)
      ctx.fillStyle = '#5a432a'
    }
    ctx.strokeStyle = 'rgba(74, 52, 28, 0.55)'
    ctx.lineWidth = 1.6
    ctx.strokeRect(48, y - 10, 12, 12)
    ctx.fillStyle = 'rgba(54, 38, 22, 0.55)'
    ctx.fillRect(70, y - 5, 150 + ((i * 37) % 90), 2)
    ctx.fillStyle = 'rgba(86, 62, 36, 0.75)'
    ctx.fillText(times[i], w - 82, y)
  }

  ctx.font = 'italic 21px Georgia, serif'
  ctx.fillStyle = '#6b5234'
  ctx.textAlign = 'center'
  ctx.fillText('Discipline is the bridge between', w / 2, h - 68)
  ctx.fillText('goals and progress.', w / 2, h - 44)
}

function drawCalendarPage(ctx, w, h) {
  paperBase(ctx, w, h)
  ctx.textAlign = 'center'
  ctx.fillStyle = '#302314'
  ctx.font = '700 34px Georgia, "Times New Roman", serif'
  ctx.fillText('CALENDAR', w / 2, 62)
  ctx.font = '600 13px "Courier New", monospace'
  ctx.fillStyle = '#6c5438'
  ctx.fillText('MAY 2025', w / 2, 86)

  const left = 34
  const top = 116
  const cellW = (w - left * 2) / 7
  const cellH = 74
  ctx.strokeStyle = 'rgba(86, 60, 32, 0.42)'
  ctx.lineWidth = 1.2
  ctx.font = '600 11px "Courier New", monospace'
  const days = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN']
  for (let c = 0; c < 7; c += 1) {
    ctx.fillStyle = '#71583a'
    ctx.fillText(days[c], left + cellW * c + cellW / 2, 108)
  }
  for (let r = 0; r <= 5; r += 1) {
    ctx.beginPath()
    ctx.moveTo(left, top + r * cellH)
    ctx.lineTo(w - left, top + r * cellH)
    ctx.stroke()
  }
  for (let c = 0; c <= 7; c += 1) {
    ctx.beginPath()
    ctx.moveTo(left + c * cellW, top)
    ctx.lineTo(left + c * cellW, top + cellH * 5)
    ctx.stroke()
  }
  ctx.textAlign = 'left'
  ctx.font = '600 12px Georgia, serif'
  for (let r = 0; r < 5; r += 1) {
    for (let c = 0; c < 7; c += 1) {
      ctx.fillStyle = 'rgba(72, 52, 30, 0.6)'
      ctx.fillText(String(6 + r * 7 + c), left + c * cellW + 7, top + r * cellH + 17)
    }
  }
  // a few sticky events
  const events = [
    [2, 1, '#c9d8c8'], [4, 0, '#e7d3b0'], [3, 3, '#e0bfb3'], [6, 2, '#cbd5dc'], [1, 3, '#e0bfb3']
  ]
  for (const [c, r, color] of events) {
    ctx.fillStyle = color
    ctx.fillRect(left + c * cellW + 5, top + r * cellH + 26, cellW - 10, 32)
    ctx.strokeStyle = 'rgba(70, 48, 26, 0.35)'
    ctx.strokeRect(left + c * cellW + 5, top + r * cellH + 26, cellW - 10, 32)
    ctx.fillStyle = 'rgba(58, 42, 25, 0.7)'
    ctx.fillRect(left + c * cellW + 11, top + r * cellH + 36, cellW - 24, 2)
    ctx.fillRect(left + c * cellW + 11, top + r * cellH + 44, cellW - 34, 2)
  }
  ctx.textAlign = 'center'
  ctx.font = 'italic 21px Georgia, serif'
  ctx.fillStyle = '#6b5234'
  ctx.fillText('Stay focused. Small steps every day.', w / 2, h - 34)
}

function drawTimetablePage(ctx, w, h) {
  paperBase(ctx, w, h)
  ctx.textAlign = 'center'
  ctx.fillStyle = '#302314'
  ctx.font = '700 32px Georgia, "Times New Roman", serif'
  ctx.fillText('PDF TIMETABLE', w / 2, 60)
  ctx.font = '600 12px "Courier New", monospace'
  ctx.fillStyle = '#6c5438'
  ctx.fillText('ACADEMIC TIMETABLE · SPRING 2025', w / 2, 82)

  const left = 30
  const top = 112
  const cols = 6
  const rows = 8
  const cellW = (w - left * 2) / cols
  const cellH = 62
  ctx.strokeStyle = 'rgba(84, 58, 30, 0.46)'
  ctx.lineWidth = 1.1
  for (let r = 0; r <= rows; r += 1) {
    ctx.beginPath()
    ctx.moveTo(left, top + r * cellH)
    ctx.lineTo(w - left, top + r * cellH)
    ctx.stroke()
  }
  for (let c = 0; c <= cols; c += 1) {
    ctx.beginPath()
    ctx.moveTo(left + c * cellW, top)
    ctx.lineTo(left + c * cellW, top + cellH * rows)
    ctx.stroke()
  }

  const heads = ['TIME', 'MON', 'TUE', 'WED', 'THU', 'FRI']
  ctx.font = '700 10px "Courier New", monospace'
  ctx.fillStyle = '#5d4529'
  for (let c = 0; c < cols; c += 1) {
    ctx.fillText(heads[c], left + c * cellW + cellW / 2, top + 16)
  }

  ctx.font = '500 9px "Courier New", monospace'
  const subjects = [
    ['', 'Data\nSystems', 'Algorithms', 'Operating\nSystems', 'Statistics'],
    ['', 'Discrete\nMaths', 'Algorithms', 'Logic', 'Statistics'],
    ['', 'Discrete\nMaths', 'Databases', 'Operating\nSystems', 'Software\nEng.'],
    ['', 'Databases', 'Computer\nNetworks', 'Operating\nSystems', 'Software\nEng.'],
    ['', 'Databases', 'Computer\nNetworks', 'Project\nLab', 'Software\nEng.'],
    ['', 'Discrete\nMaths', 'Project\nLab', 'Project\nLab', 'Statistics'],
    ['', 'Data\nSystems', 'Project\nLab', 'Project\nLab', 'Statistics']
  ]
  ctx.fillStyle = 'rgba(58, 42, 25, 0.78)'
  for (let r = 0; r < 7; r += 1) {
    const y = top + (r + 1) * cellH
    ctx.textAlign = 'center'
    ctx.font = '500 8px "Courier New", monospace'
    ctx.fillStyle = 'rgba(92, 68, 40, 0.72)'
    ctx.fillText(['09:00', '10:00', '11:00', '13:00', '14:00', '15:00', '16:00'][r], left + cellW / 2, y + cellH / 2 + 2)
    for (let c = 1; c < cols; c += 1) {
      const label = subjects[r][c - 1]
      if (!label) continue
      ctx.fillStyle = 'rgba(55, 40, 23, 0.74)'
      const lines = label.split('\n')
      lines.forEach((line, i) => {
        ctx.fillText(line, left + c * cellW + cellW / 2, y + cellH / 2 - (lines.length - 1) * 5 + i * 10 + 2)
      })
    }
  }
  ctx.fillStyle = '#8a4a37'
  ctx.font = '700 12px "Courier New", monospace'
  ctx.save()
  ctx.translate(w - 92, h - 62)
  ctx.rotate(-0.12)
  ctx.strokeStyle = 'rgba(138, 74, 55, 0.7)'
  ctx.lineWidth = 2
  ctx.strokeRect(-56, -18, 112, 34)
  ctx.fillText('FOR REFERENCE', -48, -2)
  ctx.fillText('ONLY', -20, 14)
  ctx.restore()
}

function noteCanvas() {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 192
  return canvas
}

function drawNote(canvas, note) {
  const ctx = canvas.getContext('2d')
  const w = canvas.width
  const h = canvas.height
  ctx.clearRect(0, 0, w, h)
  ctx.fillStyle = NOTE_TONES[note?.tone] || NOTE_TONES.cream
  ctx.fillRect(0, 0, w, h)

  const sheen = ctx.createLinearGradient(0, 0, 0, h)
  sheen.addColorStop(0, 'rgba(255, 255, 255, 0.35)')
  sheen.addColorStop(0.24, 'rgba(255, 255, 255, 0)')
  sheen.addColorStop(1, 'rgba(78, 56, 26, 0.18)')
  ctx.fillStyle = sheen
  ctx.fillRect(0, 0, w, h)

  for (let i = 0; i < 900; i += 1) {
    ctx.fillStyle = 'rgba(84, 62, 34, ' + Math.random() * 0.05 + ')'
    ctx.fillRect(Math.random() * w, Math.random() * h, 1, 1)
  }

  // the pin hole at the top
  ctx.beginPath()
  ctx.arc(w / 2, 10, 4, 0, Math.PI * 2)
  ctx.fillStyle = 'rgba(70, 50, 26, 0.32)'
  ctx.fill()

  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = '#5b4227'
  ctx.font = '700 13px "Special Elite", "Courier New", monospace'
  ctx.fillText(String(note?.title || 'A NOTE').toUpperCase().slice(0, 26), 18, 36)

  ctx.font = '500 26px Caveat, "Segoe Script", cursive'
  ctx.fillStyle = '#443327'
  const words = String(note?.body || '').replace(/\n/g, ' \n ').split(/\s+/)
  const lines = []
  let current = ''
  for (const word of words) {
    if (word === '\n') {
      lines.push(current)
      current = ''
      continue
    }
    const next = current ? current + ' ' + word : word
    if (ctx.measureText(next).width > w - 38 && current) {
      lines.push(current)
      current = word
    } else {
      current = next
    }
  }
  if (current) lines.push(current)
  lines.slice(0, 4).forEach((line, index) => {
    ctx.fillText(line.slice(0, 34), 18, 70 + index * 27)
  })
}

// ------------------------------------------------------------- scene parts

function buildWindow() {
  const group = new THREE.Group()
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x2b1b10, roughness: 0.72, metalness: 0.08 })
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x3b2515, roughness: 0.6, metalness: 0.1 })
  // Clear enough to see the sky through: the pane's own glow is animated with
  // the daylight, so the window goes dark at night instead of staying lit.
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x2c4160, roughness: 0.06, metalness: 0.1, transparent: true, opacity: 0.16,
    emissive: 0x16243a, emissiveIntensity: 0.3, side: THREE.DoubleSide
  })

  const width = 2.6
  const height = 3.1
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(width - 0.2, height - 0.2), glassMat)
  glass.position.z = 0.02
  group.add(glass)

  const addBar = (w, h, d, x, y, z, mat = frameMat) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat)
    mesh.position.set(x, y, z)
    mesh.castShadow = true
    mesh.receiveShadow = true
    group.add(mesh)
    return mesh
  }

  // outer frame
  addBar(width + 0.18, 0.16, 0.22, 0, height / 2, 0.08)
  addBar(width + 0.18, 0.16, 0.22, 0, -height / 2, 0.08)
  addBar(0.16, height, 0.22, -width / 2, 0, 0.08)
  addBar(0.16, height, 0.22, width / 2, 0, 0.08)

  // mullions
  addBar(0.075, height, 0.12, 0, 0, 0.05, trimMat)
  addBar(width, 0.06, 0.12, 0, height * 0.16, 0.05, trimMat)
  addBar(width, 0.06, 0.12, 0, -height * 0.16, 0.05, trimMat)

  // sill
  const sill = addBar(width + 0.5, 0.1, 0.42, 0, -height / 2 - 0.06, 0.18, trimMat)
  sill.castShadow = true

  return { group, glass, glassMat }
}

// ------------------------------------------------------------- the stadium
// M. A. Chidambaram Stadium at Chepauk, Chennai: the oval field with its
// pitch, the steep tiers of seats, the white canopies over the stands and the
// four floodlight towers, seen from the room across the rooftops.
function buildStadium() {
  const group = new THREE.Group()

  const fieldTexture = canvasTexture(512, 512, (ctx, w, h) => {
    const cx = w / 2
    const cy = h / 2
    ctx.fillStyle = '#2f6b3d'
    ctx.fillRect(0, 0, w, h)
    for (let i = 0; i < 10; i += 1) {
      ctx.beginPath()
      ctx.arc(cx, cy, 26 + i * 25, 0, Math.PI * 2)
      ctx.strokeStyle = i % 2 ? 'rgba(255, 255, 255, 0.045)' : 'rgba(0, 0, 0, 0.055)'
      ctx.lineWidth = 25
      ctx.stroke()
    }
    ctx.beginPath()
    ctx.arc(cx, cy, 242, 0, Math.PI * 2)
    ctx.strokeStyle = 'rgba(240, 242, 226, 0.85)'
    ctx.lineWidth = 3
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(cx, cy, 150, 0, Math.PI * 2)
    ctx.setLineDash([9, 9])
    ctx.strokeStyle = 'rgba(244, 246, 236, 0.32)'
    ctx.lineWidth = 2
    ctx.stroke()
    ctx.setLineDash([])

    ctx.save()
    ctx.translate(cx, cy)
    const pitch = ctx.createLinearGradient(-17, 0, 17, 0)
    pitch.addColorStop(0, '#c2ab7f')
    pitch.addColorStop(0.5, '#d8c49a')
    pitch.addColorStop(1, '#bfa77a')
    ctx.fillStyle = pitch
    ctx.fillRect(-17, -46, 34, 92)
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)'
    ctx.lineWidth = 2
    ctx.strokeRect(-17, -46, 34, 92)
    ctx.beginPath()
    ctx.moveTo(-17, -27)
    ctx.lineTo(17, -27)
    ctx.moveTo(-17, 27)
    ctx.lineTo(17, 27)
    ctx.stroke()
    for (const side of [-1, 1]) {
      for (let i = -1; i <= 1; i += 1) {
        ctx.fillStyle = '#f2ecda'
        ctx.fillRect(i * 3 - 1, side * 40 - 1.5, 1.8, 5)
      }
    }
    ctx.restore()

    const vignette = ctx.createRadialGradient(cx, cy, w * 0.3, cx, cy, w * 0.52)
    vignette.addColorStop(0, 'rgba(0, 0, 0, 0)')
    vignette.addColorStop(1, 'rgba(0, 0, 0, 0.26)')
    ctx.fillStyle = vignette
    ctx.fillRect(0, 0, w, h)
  })
  const field = new THREE.Mesh(
    new THREE.CircleGeometry(1.02, 80),
    new THREE.MeshStandardMaterial({ map: fieldTexture, roughness: 0.95, metalness: 0 })
  )
  field.rotation.x = -Math.PI / 2
  field.scale.set(1.28, 1, 1)
  field.position.y = 0.025
  field.receiveShadow = true
  group.add(field)

  const concrete = new THREE.MeshStandardMaterial({ color: 0x8f8576, roughness: 0.92 })
  const seatMat = new THREE.MeshStandardMaterial({ color: 0x345574, roughness: 0.88, side: THREE.DoubleSide })
  const seatRows = new THREE.MeshStandardMaterial({ color: 0xd7c9a9, roughness: 0.9, side: THREE.DoubleSide })
  const tiers = [
    [1.04, 1.2, 0.02, 0.17],
    [1.2, 1.38, 0.19, 0.2],
    [1.38, 1.58, 0.39, 0.22],
    [1.58, 1.78, 0.61, 0.24]
  ]
  for (const [inner, outer, base, height] of tiers) {
    const wall = new THREE.Mesh(new THREE.CylinderGeometry(outer, inner, height, 80, 1, true), seatMat)
    wall.scale.set(1.28, 1, 1)
    wall.position.y = base + height / 2
    wall.receiveShadow = true
    group.add(wall)
    const lip = new THREE.Mesh(new THREE.TorusGeometry(outer, 0.012, 4, 90), seatRows)
    lip.rotation.x = -Math.PI / 2
    lip.scale.set(1.28, 1, 1)
    lip.position.y = base + height
    group.add(lip)
  }

  const facade = new THREE.Mesh(
    new THREE.CylinderGeometry(1.94, 1.9, 0.82, 80, 1, true),
    // Lit, not glowing: an unlit facade stayed bright yellow all night and
    // washed out any difference between day and dark.
    new THREE.MeshStandardMaterial({ color: 0xfff603, roughness: 0.68 })
  )
  facade.scale.set(1.28, 1, 1)
  facade.position.y = 0.41
  group.add(facade)

  // the pale canopies that give Chepauk its look
  const canopyMaterial = new THREE.MeshStandardMaterial({ color: 0xeeeae0, roughness: 0.6, metalness: 0.04, side: THREE.DoubleSide })
  const columnMaterial = new THREE.MeshStandardMaterial({ color: 0xe6e2d8, roughness: 0.6 })
  const canopies = 16
  for (let i = 0; i < canopies; i += 1) {
    const angle = (i / canopies) * Math.PI * 2
    const holder = new THREE.Group()
    holder.position.set(Math.cos(angle) * 1.62 * 1.28, 0, Math.sin(angle) * 1.62)
    holder.rotation.y = -angle
    const panel = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.035, 0.72), canopyMaterial)
    panel.position.y = 0.96
    panel.rotation.z = -0.16
    holder.add(panel)
    const column = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.24, 8), columnMaterial)
    column.position.set(0.27, 0.85, 0)
    holder.add(column)
    group.add(holder)
  }

  // the near wall, painted CSK yellow and carrying the two pieces of club art
  const WALL_YELLOW = '#fff603'
  const muralTexture = canvasTexture(1024, 512, (ctx, w, h) => {
    ctx.fillStyle = WALL_YELLOW
    ctx.fillRect(0, 0, w, h)
  })

  const mural = new THREE.Mesh(
    new THREE.CylinderGeometry(1.952, 1.952, 0.7, 32, 1, true, -0.46, 0.92),
    new THREE.MeshBasicMaterial({ map: muralTexture })
  )
  mural.scale.set(1.28, 1, 1)
  mural.position.y = 0.44
  group.add(mural)

  // repaint the wall whenever one of the two artworks arrives
  const muralCtx = muralTexture.image.getContext('2d')
  const art = [
    { url: cskLogoUrl, x: 48, y: 104, w: 366, h: 302 },
    { url: whistlePoduUrl, x: 560, y: 52, w: 408, h: 408 }
  ]
  const paintMural = () => {
    muralCtx.fillStyle = WALL_YELLOW
    muralCtx.fillRect(0, 0, 1024, 512)
    for (const { image, x, y, w, h } of art) {
      if (image.complete && image.naturalWidth) muralCtx.drawImage(image, x, y, w, h)
    }
    muralTexture.needsUpdate = true
  }
  for (const piece of art) {
    piece.image = new Image()
    piece.image.onload = paintMural
    piece.image.src = piece.url
  }

  // four floodlight towers
  const lampCanvas = document.createElement('canvas')
  lampCanvas.width = 128
  lampCanvas.height = 96
  const lampCtx = lampCanvas.getContext('2d')
  lampCtx.fillStyle = '#1b1a16'
  lampCtx.fillRect(0, 0, 128, 96)
  for (let row = 0; row < 4; row += 1) {
    for (let col = 0; col < 6; col += 1) {
      const x = 16 + col * 19
      const y = 16 + row * 19
      const bulb = lampCtx.createRadialGradient(x, y, 0, x, y, 8)
      bulb.addColorStop(0, 'rgba(255, 250, 226, 1)')
      bulb.addColorStop(0.5, 'rgba(255, 226, 160, 0.7)')
      bulb.addColorStop(1, 'rgba(255, 210, 130, 0)')
      lampCtx.fillStyle = bulb
      lampCtx.beginPath()
      lampCtx.arc(x, y, 8, 0, Math.PI * 2)
      lampCtx.fill()
    }
  }
  const lampTexture = new THREE.CanvasTexture(lampCanvas)
  lampTexture.colorSpace = THREE.SRGBColorSpace
  const lampMats = []
  for (const [x, z] of [[-2.0, -1.4], [2.0, -1.4], [-2.0, 1.4], [2.0, 1.4]]) {
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.03, 1.42, 8), concrete)
    mast.position.set(x, 0.71, z)
    group.add(mast)
    const lampMat = new THREE.MeshStandardMaterial({
      map: lampTexture, emissive: 0xffe9c0, emissiveMap: lampTexture, emissiveIntensity: 0.2, roughness: 0.5
    })
    const panel = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.2, 0.05), lampMat)
    panel.position.set(x, 1.46, z)
    panel.lookAt(0, 1.2, 0)
    group.add(panel)
    lampMats.push(lampMat)
  }

  return { group, lampMats }
}

function buildRain() {
  const count = 220
  const positions = new Float32Array(count * 2 * 3)
  const speeds = new Float32Array(count)
  const drops = []
  for (let i = 0; i < count; i += 1) {
    const x = -3.95 + Math.random() * 2.6
    const y = 0.7 + Math.random() * 3.4
    const z = -0.55 + Math.random() * 0.2
    const length = 0.12 + Math.random() * 0.22
    positions[i * 6] = x
    positions[i * 6 + 1] = y
    positions[i * 6 + 2] = z
    positions[i * 6 + 3] = x + 0.01
    positions[i * 6 + 4] = y - length
    positions[i * 6 + 5] = z
    speeds[i] = 1.2 + Math.random() * 2.4
    drops.push({ x, y, z, length, speed: speeds[i] })
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  const material = new THREE.LineBasicMaterial({ color: 0x9fc2dd, transparent: true, opacity: 0.3 })
  const lines = new THREE.LineSegments(geometry, material)
  lines.position.set(0, 0, 0)
  return { lines, drops, positions, geometry }
}

function buildSnow() {
  const count = 320
  const positions = new Float32Array(count * 3)
  const flakes = []
  for (let i = 0; i < count; i += 1) {
    const x = -3.95 + Math.random() * 2.6
    const y = 0.7 + Math.random() * 3.4
    const z = -0.55 + Math.random() * 0.2
    positions[i * 3] = x
    positions[i * 3 + 1] = y
    positions[i * 3 + 2] = z
    flakes.push({ x, y, z, speed: 0.2 + Math.random() * 0.35, sway: Math.random() * Math.PI * 2 })
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  const flakeTexture = canvasTexture(32, 32, (ctx, w, h) => {
    const glow = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2)
    glow.addColorStop(0, 'rgba(255,255,255,1)')
    glow.addColorStop(0.45, 'rgba(255,255,255,0.7)')
    glow.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = glow
    ctx.fillRect(0, 0, w, h)
  })
  const material = new THREE.PointsMaterial({
    map: flakeTexture, color: 0xe9f2ff, size: 0.055, transparent: true, opacity: 0.9, depthWrite: false
  })
  const points = new THREE.Points(geometry, material)
  points.visible = false
  return { points, flakes }
}

// ----------------------------------------------------------- compatibility

function makeBox(w, h, d, material, x, y, z) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material)
  mesh.position.set(x, y, z)
  mesh.castShadow = true
  mesh.receiveShadow = true
  return mesh
}

export default function DeskScene({
  lampOn = true,
  active = false,
  notes = [],
  weather = null,
  folioOpen = false,
  onToggleLamp,
  onOpenFolio,
  onOpenNotes,
  onOpenStopwatch,
  reduceMotion = false
}) {
  const canvasRef = useRef(null)
  const tooltipRef = useRef(null)
  const folioRef = useRef(null)
  const stateRef = useRef({ lampOn, active, notes, reduceMotion })
  const callbacksRef = useRef({ onToggleLamp, onOpenFolio, onOpenNotes, onOpenStopwatch })
  const applyNotesRef = useRef(null)
  const applyWeatherRef = useRef(null)
  const weatherRef = useRef(weather)

  useEffect(() => {
    stateRef.current.lampOn = lampOn
  }, [lampOn])

  useEffect(() => {
    stateRef.current.reduceMotion = Boolean(reduceMotion)
  }, [reduceMotion])

  useEffect(() => {
    stateRef.current.active = active
    if (!active && tooltipRef.current) tooltipRef.current.style.opacity = '0'
  }, [active])

  useEffect(() => {
    callbacksRef.current = { onToggleLamp, onOpenFolio, onOpenNotes, onOpenStopwatch }
  }, [onToggleLamp, onOpenFolio, onOpenNotes, onOpenStopwatch])

  useEffect(() => {
    stateRef.current.notes = notes
    applyNotesRef.current?.(notes)
  }, [notes])

  useEffect(() => {
    folioRef.current?.(Boolean(folioOpen))
  }, [folioOpen])

  useEffect(() => {
    weatherRef.current = weather
    applyWeatherRef.current?.(weather)
  }, [weather])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return undefined

    let renderer
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
    } catch (error) {
      canvas.style.display = 'none'
      return undefined
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.8))
    renderer.setSize(window.innerWidth, window.innerHeight)
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFShadowMap
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.08
    renderer.outputColorSpace = THREE.SRGBColorSpace

    const scene = new THREE.Scene()
    scene.background = ON_BG.clone()
    scene.fog = new THREE.Fog(ON_FOG.clone(), 9.5, 20)
    // polished silver needs something to reflect: a tiny procedural room probe
    const environment = watchEnvironment()
    scene.environment = environment
    scene.environmentIntensity = 0.6

    const camera = new THREE.PerspectiveCamera(38, window.innerWidth / window.innerHeight, 0.1, 60)
    const basePosition = LOOK_AT.clone().add(CAMERA_OFFSET)
    const target = LOOK_AT.clone()
    camera.position.copy(basePosition)
    camera.lookAt(target)

    // -------------------------------------------------------------- lights
    const hemisphere = new THREE.HemisphereLight(ON_SKY.clone(), ON_GROUND.clone(), 0.55)
    scene.add(hemisphere)

    const windowLight = new THREE.DirectionalLight(0x7e9ccb, 0.7)
    windowLight.position.set(-4.4, 4.2, -2.2)
    windowLight.target.position.set(-0.4, 0.4, 0.8)
    scene.add(windowLight)
    scene.add(windowLight.target)

    const lampSpot = new THREE.SpotLight(0xffb26a, 30, 9, 0.95, 0.62, 1.4)
    lampSpot.position.set(2.35, 1.68, 0.05)
    lampSpot.target.position.set(0.4, TABLE_Y, 0.7)
    lampSpot.castShadow = true
    lampSpot.shadow.mapSize.set(1024, 1024)
    lampSpot.shadow.bias = -0.0006
    lampSpot.shadow.camera.near = 0.4
    lampSpot.shadow.camera.far = 10
    scene.add(lampSpot)
    scene.add(lampSpot.target)

    const lampFill = new THREE.PointLight(0xffa559, 2.4, 4.5, 1.6)
    lampFill.position.set(2.3, 1.18, 0.3)
    scene.add(lampFill)

    // A soft room bounce and a picture light over the pinboard keep the wall
    // and its paper notes readable when the lamp is the only light on.
    const roomBounce = new THREE.PointLight(0xffd2a2, 9, 11, 1.2)
    roomBounce.position.set(0, 3.4, 1.8)
    scene.add(roomBounce)

    const wallWash = new THREE.PointLight(0xffc78c, 4.5, 6.5, 1.35)
    wallWash.position.set(1.2, 2.55, -1.9)
    scene.add(wallWash)

    // -------------------------------------------------------------- the room
    const wood = woodTexture()
    const wallMap = wallTexture()
    const leatherMap = leatherTexture()

    const wallMaterial = new THREE.MeshStandardMaterial({ map: wallMap, color: 0x9d8f80, roughness: 0.96, metalness: 0.02 })
    // Four panels leave a real opening for the window: the stadium and sky are
    // physically behind the wall, so they can only be seen through the glass.
    const wallPanels = [
      [-6.49, 3.15, 5.02, 7.5],
      [3.81, 3.15, 10.38, 7.5],
      [-2.68, 5.41, 2.6, 2.99],
      [-2.68, 0.11, 2.6, 1.42]
    ]
    for (const [x, y, w, h] of wallPanels) {
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(w, h), wallMaterial)
      panel.position.set(x, y, -3.72)
      panel.receiveShadow = true
      scene.add(panel)
    }

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(24, 20),
      new THREE.MeshStandardMaterial({ color: 0x120c08, roughness: 0.97 })
    )
    floor.rotation.x = -Math.PI / 2
    floor.position.y = -0.68
    floor.receiveShadow = true
    scene.add(floor)

    // skirting board grounds the wall on the table line
    const skirting = makeBox(14, 0.16, 0.06, new THREE.MeshStandardMaterial({ color: 0x21150d, roughness: 0.85 }), 0, 0.47, -3.66)
    scene.add(skirting)

    const tableMat = new THREE.MeshStandardMaterial({ map: wood, color: 0xffffff, roughness: 0.52, metalness: 0.06 })
    const tableTop = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.16, 4.1), tableMat)
    tableTop.position.set(0, TABLE_Y - 0.08, 0.16)
    tableTop.receiveShadow = true
    tableTop.castShadow = true
    scene.add(tableTop)

    const apronMat = new THREE.MeshStandardMaterial({ map: wood, color: 0xb08f6c, roughness: 0.7 })
    const apronFront = makeBox(9.2, 0.34, 0.1, apronMat, 0, TABLE_Y - 0.31, 2.14)
    scene.add(apronFront)
    const legMat = new THREE.MeshStandardMaterial({ map: wood, color: 0x8d7154, roughness: 0.72 })
    for (const x of [-4.4, 4.4]) {
      for (const z of [-1.7, 1.7]) {
        scene.add(makeBox(0.22, 1.3, 0.22, legMat, x, TABLE_Y - 0.73, z))
      }
    }

    // window + stadium, on the back wall at the left
    const windowParts = buildWindow()
    const windowGroup = new THREE.Group()
    windowGroup.add(windowParts.group)
    windowGroup.position.set(-2.68, 2.36, -3.62)
    scene.add(windowGroup)

    // The sky behind the stadium, repainted as the hour and the weather change.
    const skyCanvas = document.createElement('canvas')
    skyCanvas.width = 256
    skyCanvas.height = 256
    const skyCtx = skyCanvas.getContext('2d')
    const initialDate = new Date()
    const initialHour = initialDate.getHours() + initialDate.getMinutes() / 60
    const initialLat = Number.isFinite(weather?.latitude) ? weather.latitude : 51.5
    const initialLon = Number.isFinite(weather?.longitude) ? weather.longitude : -0.13
    const initialSun = sunTimes(initialDate, initialLat, initialLon)
    drawSky(
      skyCtx, 256, 256, initialHour, weather?.kind || 'cloud',
      seasonFor(initialDate, initialLat), daylightAt(initialHour, initialSun)
    )
    const skyTexture = new THREE.CanvasTexture(skyCanvas)
    skyTexture.colorSpace = THREE.SRGBColorSpace
    const skyPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(14, 9),
      new THREE.MeshBasicMaterial({ map: skyTexture, fog: false, depthWrite: false })
    )
    // Behind the stadium, not level with it, so the sky shows above the stands.
    skyPlane.position.set(-2.68, 2.35, -7.8)
    scene.add(skyPlane)

    // soft cloud banks drifting over the roofs
    const cloudTexture = canvasTexture(256, 160, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h)
      for (let i = 0; i < 9; i += 1) {
        const x = w * (0.15 + Math.random() * 0.7)
        const y = h * (0.35 + Math.random() * 0.35)
        const r = w * (0.1 + Math.random() * 0.16)
        const blob = ctx.createRadialGradient(x, y, r * 0.1, x, y, r)
        blob.addColorStop(0, 'rgba(255,255,255,0.7)')
        blob.addColorStop(0.55, 'rgba(240,244,248,0.28)')
        blob.addColorStop(1, 'rgba(230,238,244,0)')
        ctx.fillStyle = blob
        ctx.beginPath()
        ctx.arc(x, y, r, 0, Math.PI * 2)
        ctx.fill()
      }
    })
    const clouds = []
    for (let i = 0; i < 5; i += 1) {
      const material = new THREE.SpriteMaterial({ map: cloudTexture, transparent: true, opacity: 0, depthWrite: false, fog: false })
      const sprite = new THREE.Sprite(material)
      sprite.position.set(-5.3 + i * 1.15, 3.05 + Math.random() * 0.8, -5.5)
      sprite.scale.set(2.6 + Math.random() * 1.2, 1.05 + Math.random() * 0.5, 1)
      sprite.userData.speed = 0.015 + Math.random() * 0.02
      sprite.userData.reset = -6.4 - Math.random() * 2
      scene.add(sprite)
      clouds.push(sprite)
    }

    // sun and moon
    const discTexture = canvasTexture(128, 128, (ctx, w, h) => {
      const glow = ctx.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2)
      glow.addColorStop(0, 'rgba(255,255,255,1)')
      glow.addColorStop(0.32, 'rgba(255,255,255,0.85)')
      glow.addColorStop(0.54, 'rgba(255,255,255,0.2)')
      glow.addColorStop(1, 'rgba(255,255,255,0)')
      ctx.fillStyle = glow
      ctx.fillRect(0, 0, w, h)
    })
    // A soft-edged disc with a glow behind it. A flat circle read as a hard
    // blob on a grey sky; the same radial texture as the glow, drawn normally,
    // gives a hazy sun that fades at its edge instead.
    const sunDisc = new THREE.Sprite(new THREE.SpriteMaterial({
      map: discTexture, color: 0xfff3d0, transparent: true, opacity: 0, depthWrite: false, fog: false
    }))
    sunDisc.scale.set(0.55, 0.55, 1)
    scene.add(sunDisc)
    const sun = new THREE.Sprite(new THREE.SpriteMaterial({
      map: discTexture, color: 0xffd8a0, transparent: true, opacity: 0, depthWrite: false, fog: false, blending: THREE.AdditiveBlending
    }))
    sun.scale.set(1.5, 1.5, 1)
    sun.position.set(-2.4, 3.4, -5.5)
    scene.add(sun)
    const moon = new THREE.Sprite(new THREE.SpriteMaterial({
      map: discTexture, color: 0xdce8fb, transparent: true, opacity: 0, depthWrite: false, fog: false
    }))
    moon.scale.set(0.8, 0.8, 1)
    moon.position.set(-3.3, 3.5, -5.4)
    scene.add(moon)

    // stars on the clear nights
    const starPositions = new Float32Array(200 * 3)
    for (let i = 0; i < 200; i += 1) {
      starPositions[i * 3] = -5.2 + Math.random() * 5.1
      starPositions[i * 3 + 1] = 1.5 + Math.pow(Math.random(), 0.8) * 2.6
      starPositions[i * 3 + 2] = -5.35
    }
    const starGeometry = new THREE.BufferGeometry()
    starGeometry.setAttribute('position', new THREE.BufferAttribute(starPositions, 3))
    const starMaterial = new THREE.PointsMaterial({ color: 0xdbe6ff, size: 0.035, transparent: true, opacity: 0, depthWrite: false, fog: false })
    const stars = new THREE.Points(starGeometry, starMaterial)
    scene.add(stars)

    const stadium = buildStadium()
    stadium.group.position.set(-2.68, 0.62, -5.6)
    stadium.group.scale.setScalar(0.82)
    scene.add(stadium.group)

    // the ground the stadium stands in
    const groundTexture = canvasTexture(512, 512, (ctx, w, h) => {
      ctx.fillStyle = '#3a332b'
      ctx.fillRect(0, 0, w, h)
      for (let i = 0; i < 2600; i += 1) {
        ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255, 226, 180, 0.03)' : 'rgba(0, 0, 0, 0.06)'
        ctx.fillRect(Math.random() * w, Math.random() * h, 2 + Math.random() * 6, 2 + Math.random() * 4)
      }
      for (let i = 0; i < 16; i += 1) {
        ctx.strokeStyle = 'rgba(20, 16, 12, 0.45)'
        ctx.lineWidth = 1.5
        ctx.beginPath()
        const y = Math.random() * h
        ctx.moveTo(0, y)
        ctx.lineTo(w, y + (Math.random() - 0.5) * 20)
        ctx.stroke()
      }
    })
    groundTexture.wrapS = THREE.RepeatWrapping
    groundTexture.wrapT = THREE.RepeatWrapping
    groundTexture.repeat.set(5, 4)
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(24, 12),
      new THREE.MeshStandardMaterial({ map: groundTexture, color: 0x8d7d69, roughness: 1 })
    )
    ground.rotation.x = -Math.PI / 2
    ground.position.set(-2.68, 0.92, -9.8)
    scene.add(ground)


    const rain = buildRain()
    rain.lines.position.z = -4.02
    scene.add(rain.lines)

    const snow = buildSnow()
    snow.points.position.z = -4.06
    scene.add(snow.points)

    // four rainy glass panes get a faint specular streak
    const paneStreak = new THREE.Mesh(
      new THREE.PlaneGeometry(0.55, 1.2),
      new THREE.MeshBasicMaterial({ color: 0xbcd6ea, transparent: true, opacity: 0.08, blending: THREE.AdditiveBlending, depthWrite: false })
    )
    paneStreak.position.set(-3.2, 2.9, -3.55)
    paneStreak.rotation.z = -0.22
    scene.add(paneStreak)

    // ------------------------------------------------------------- the folio
    // A shut leather trifold on the table. The two wings are hinged on the
    // creases: folded flat over the centre they are the closed CASEBOOK, and a
    // tap swings both covers out to lay the three pages open.
    const folio = new THREE.Group()
    folio.position.set(-0.68, TABLE_Y, 0.42)
    folio.rotation.y = 0.1

    const leatherMat = new THREE.MeshStandardMaterial({ map: leatherMap, color: 0xffffff, roughness: 0.78, metalness: 0.06 })
    const brassMat = new THREE.MeshStandardMaterial({ color: 0xc7a15b, roughness: 0.32, metalness: 0.92 })
    const pageMaterials = [
      new THREE.MeshStandardMaterial({ map: canvasTexture(512, 700, drawTaskPage), roughness: 0.94, metalness: 0 }),
      new THREE.MeshStandardMaterial({ map: canvasTexture(512, 700, drawCalendarPage), roughness: 0.94, metalness: 0 }),
      new THREE.MeshStandardMaterial({ map: canvasTexture(512, 700, drawTimetablePage), roughness: 0.94, metalness: 0 })
    ]
    const pageEdgeMat = new THREE.MeshStandardMaterial({ color: 0xe7d7b7, roughness: 0.95 })
    const FOLIO_HALF = 0.56
    const FOLIO_DEPTH = 1.98

    const folioHit = new THREE.Mesh(
      new THREE.BoxGeometry(1.26, 0.28, 2.06),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })
    )
    folioHit.position.y = 0.12
    folio.add(folioHit)

    const cornerFor = (parent, x, y, z) => {
      const corner = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.012, 0.14), brassMat)
      corner.position.set(x, y, z)
      parent.add(corner)
    }

    // centre panel: leather board, paper stack, calendar page
    const centerCover = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.04, FOLIO_DEPTH), leatherMat)
    centerCover.position.y = 0.02
    centerCover.castShadow = true
    centerCover.receiveShadow = true
    folio.add(centerCover)
    const centerStack = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.02, 1.84), pageEdgeMat)
    centerStack.position.y = 0.05
    folio.add(centerStack)
    const centerPage = new THREE.Mesh(new THREE.PlaneGeometry(0.98, 1.8), pageMaterials[1])
    centerPage.rotation.x = -Math.PI / 2
    centerPage.position.y = 0.061
    centerPage.receiveShadow = true
    folio.add(centerPage)
    cornerFor(folio, -0.45, 0.069, -0.86)
    cornerFor(folio, 0.45, 0.069, -0.86)
    cornerFor(folio, -0.45, 0.069, 0.86)
    cornerFor(folio, 0.45, 0.069, 0.86)

    const makeWing = (side, pageMaterial) => {
      const wing = new THREE.Group()
      wing.position.x = side * FOLIO_HALF

      const cover = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.04, FOLIO_DEPTH), leatherMat)
      cover.position.set(side * FOLIO_HALF, 0.02, 0)
      cover.castShadow = true
      cover.receiveShadow = true
      wing.add(cover)

      const stack = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.02, 1.84), pageEdgeMat)
      stack.position.set(side * FOLIO_HALF, 0.05, 0)
      wing.add(stack)

      const page = new THREE.Mesh(new THREE.PlaneGeometry(0.98, 1.8), pageMaterial)
      page.rotation.x = -Math.PI / 2
      page.position.set(side * FOLIO_HALF, 0.061, 0)
      page.receiveShadow = true
      wing.add(page)

      cornerFor(wing, side * 1.01, 0.069, -0.86)
      cornerFor(wing, side * 1.01, 0.069, 0.86)
      return wing
    }

    const leftWing = makeWing(-1, pageMaterials[0])
    const rightWing = makeWing(1, pageMaterials[2])
    folio.add(leftWing, rightWing)

    // The gold CASEBOOK plate lives on the underside of the top cover, so it
    // is what the shut book shows. The canvas is painted mirrored because the
    // cover turns over as it closes.
    const titleTexture = canvasTexture(512, 256, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h)
      ctx.save()
      ctx.translate(w, 0)
      ctx.scale(-1, 1)
      ctx.textAlign = 'center'
      ctx.fillStyle = 'rgba(233, 201, 139, 0.92)'
      ctx.strokeStyle = 'rgba(147, 105, 52, 0.85)'
      ctx.lineWidth = 2
      ctx.font = '600 64px Georgia, serif'
      ctx.fillText('CASEBOOK', w / 2, 118)
      ctx.beginPath()
      ctx.moveTo(w / 2 - 120, 144)
      ctx.lineTo(w / 2 + 120, 144)
      ctx.stroke()
      ctx.font = '500 22px "Courier New", monospace'
      ctx.fillStyle = 'rgba(203, 164, 100, 0.74)'
      ctx.fillText('PRIVATE PAPERS', w / 2, 184)
      ctx.restore()
    })
    const titlePlate = new THREE.Mesh(
      new THREE.PlaneGeometry(0.92, 0.46),
      new THREE.MeshStandardMaterial({ map: titleTexture, transparent: true, roughness: 0.55, metalness: 0.35 })
    )
    titlePlate.position.set(-FOLIO_HALF, -0.003, 0)
    titlePlate.rotation.x = Math.PI / 2
    leftWing.add(titlePlate)

    // a brass strap and stud on the cover, and brass shoes on its corners
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.007, 0.075), brassMat)
    strap.position.set(-FOLIO_HALF, -0.006, 0.82)
    leftWing.add(strap)
    const stud = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.014, 18), brassMat)
    stud.position.set(-FOLIO_HALF, -0.012, 0.82)
    leftWing.add(stud)
    for (const z of [-0.91, 0.91]) {
      for (const x of [-1.01, -0.11]) {
        const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.008, 0.1), brassMat)
        shoe.position.set(x, -0.003, z)
        leftWing.add(shoe)
      }
    }

    const ribbon = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 0.012, 0.52),
      new THREE.MeshStandardMaterial({ color: 0x7c2b22, roughness: 0.7 })
    )
    ribbon.position.set(0.32, 0.075, 0.72)
    folio.add(ribbon)

    // start shut: each wing lies over the centre, clear of the paper below
    const FOLIO_CLOSED_Y = { left: 0.17, right: 0.1 }
    leftWing.rotation.z = Math.PI
    rightWing.rotation.z = Math.PI
    leftWing.position.y = FOLIO_CLOSED_Y.left
    rightWing.position.y = FOLIO_CLOSED_Y.right
    scene.add(folio)

    let folioTarget = 0
    let folioMix = 0
    let folioTimer = 0
    let watchClickedAt = -100
    let watchTimer = 0
    let folioOpening = false
    folioRef.current = (open) => { folioTarget = open ? 1 : 0 }

    // ------------------------------------------------------- pocket watch
    // The same watch the timekeeper panel displays, laid face up on the table
    // with its chain coiled beside it. Tapping it lifts the case and turns the
    // dial toward you, then the timekeeper opens.
    const {
      group: watch,
      caseGroup: watchCase,
      gears,
      hourHand,
      minuteHand,
      secondGroup,
      glint,
      glintMat,
      ripple,
      rippleMat
    } = createPocketWatch()
    watch.position.set(1.62, TABLE_Y, 1.02)
    watch.rotation.y = -0.45
    scene.add(watch)

    // a cool glint light where the viewer sits, so the silver case reads
    const watchFill = new THREE.PointLight(0xd9e4ff, 1.1, 3.4, 1.6)
    watchFill.position.set(1.25, 2.4, 2.3)
    scene.add(watchFill)

    // ------------------------------------------------------------- the lamp
    const lamp = new THREE.Group()
    lamp.position.set(2.6, TABLE_Y, 0.15)
    lamp.rotation.y = -0.2

    const lampBrass = new THREE.MeshStandardMaterial({ color: 0xb28a45, roughness: 0.32, metalness: 0.9 })
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 0.06, 36), lampBrass)
    base.position.y = 0.03
    base.castShadow = true
    base.receiveShadow = true
    lamp.add(base)
    const baseRim = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.016, 8, 40), lampBrass)
    baseRim.rotation.x = Math.PI / 2
    baseRim.position.y = 0.06
    lamp.add(baseRim)

    const armCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.06, 0),
      new THREE.Vector3(0, 0.52, 0),
      new THREE.Vector3(-0.03, 0.92, 0.02),
      new THREE.Vector3(-0.15, 1.16, 0.04),
      new THREE.Vector3(-0.3, 1.22, 0.04)
    ])
    const arm = new THREE.Mesh(new THREE.TubeGeometry(armCurve, 48, 0.03, 10, false), lampBrass)
    arm.castShadow = true
    lamp.add(arm)

    const shadeMat = new THREE.MeshStandardMaterial({
      color: 0x264233, roughness: 0.38, metalness: 0.55, side: THREE.DoubleSide,
      emissive: 0xffa75c, emissiveIntensity: 0.12
    })
    const shade = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.36, 40, 1, true), shadeMat)
    shade.position.set(-0.31, 1.13, 0.04)
    shade.castShadow = false
    lamp.add(shade)

    const shadeRim = new THREE.Mesh(new THREE.TorusGeometry(0.335, 0.016, 8, 40), lampBrass)
    shadeRim.rotation.x = Math.PI / 2
    shadeRim.position.set(-0.31, 0.95, 0.04)
    lamp.add(shadeRim)

    const bulbMat = new THREE.MeshStandardMaterial({
      color: 0xffe0ae, emissive: 0xffb35f, emissiveIntensity: 1.6, roughness: 0.2
    })
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.075, 18, 14), bulbMat)
    bulb.position.set(-0.31, 1.0, 0.04)
    lamp.add(bulb)
    scene.add(lamp)

    // a halo billboard so the light reads on the page
    const haloTexture = canvasTexture(128, 128, (ctx, w, h) => {
      const gradient = ctx.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2)
      gradient.addColorStop(0, 'rgba(255, 203, 133, 0.85)')
      gradient.addColorStop(0.4, 'rgba(255, 176, 94, 0.25)')
      gradient.addColorStop(1, 'rgba(255, 160, 70, 0)')
      ctx.fillStyle = gradient
      ctx.fillRect(0, 0, w, h)
    })
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: haloTexture, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.8
    }))
    halo.scale.set(1.15, 1.15, 1)
    halo.position.set(-0.31, 1.0, 0.05)
    lamp.add(halo)

    // ---------------------------------------------------------- wall notes
    const wallNotes = new THREE.Group()
    wallNotes.position.set(0, 0, 0)
    scene.add(wallNotes)

    const noteLayout = [
      { x: 0.18, y: 2.04, rot: -0.055 },
      { x: 1.06, y: 2.38, rot: 0.04 },
      { x: 1.94, y: 1.96, rot: -0.025 }
    ]
    const noteCanvases = []
    const noteTextures = []
    const noteMeshes = []
    for (let i = 0; i < noteLayout.length; i += 1) {
      const canvas = noteCanvas()
      const texture = new THREE.CanvasTexture(canvas)
      texture.colorSpace = THREE.SRGBColorSpace
      texture.anisotropy = 4
      noteCanvases.push(canvas)
      noteTextures.push(texture)

      const group = new THREE.Group()
      group.position.set(noteLayout[i].x, noteLayout[i].y, -3.64)
      group.rotation.z = noteLayout[i].rot
      const paper = new THREE.Mesh(
        new THREE.PlaneGeometry(0.86, 0.64),
        new THREE.MeshStandardMaterial({
          map: texture, roughness: 0.94, metalness: 0,
          emissive: 0x2a1d10, emissiveIntensity: 0.62
        })
      )
      paper.castShadow = false
      group.add(paper)

      const pin = new THREE.Mesh(
        new THREE.SphereGeometry(0.024, 12, 10),
        new THREE.MeshStandardMaterial({ color: 0xd8b979, roughness: 0.22, metalness: 0.95 })
      )
      pin.position.set(0, 0.26, 0.02)
      group.add(pin)
      wallNotes.add(group)
      noteMeshes.push({ group, texture, paper })
    }

    applyNotesRef.current = (list) => {
      noteMeshes.forEach((entry, index) => {
        const note = list?.[index]
        entry.group.visible = Boolean(note)
        if (!note) return
        drawNote(noteCanvases[index], note)
        entry.texture.needsUpdate = true
      })
    }
    applyNotesRef.current(stateRef.current.notes)
    if (document.fonts?.ready) {
      document.fonts.ready.then(() => applyNotesRef.current?.(stateRef.current.notes)).catch(() => {})
    }

    // ------------------------------------------------------- weather dial
    // The old temperature readout, rebuilt as a brass desk instrument: a
    // cream dial, a red needle and the live reading, standing under the window.
    const gauge = new THREE.Group()
    gauge.position.set(-2.45, TABLE_Y, 1.08)
    gauge.rotation.y = 0.34
    scene.add(gauge)

    const gaugeBrass = new THREE.MeshStandardMaterial({ color: 0xcaa260, metalness: 0.9, roughness: 0.28, envMapIntensity: 1.25 })
    const gaugeBrassDark = new THREE.MeshStandardMaterial({ color: 0x7c5a2a, metalness: 0.85, roughness: 0.38 })
    // A flat foot, a short pedestal and a straight stem: the dial sits square
    // on the table instead of leaning back on the mount.
    const gaugeBase = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.028, 0.18), gaugeBrass)
    gaugeBase.position.y = 0.014
    gaugeBase.castShadow = true
    gaugeBase.receiveShadow = true
    gauge.add(gaugeBase)
    const gaugePedestal = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.075, 0.09), gaugeBrassDark)
    gaugePedestal.position.y = 0.065
    gaugePedestal.castShadow = true
    gaugePedestal.receiveShadow = true
    gauge.add(gaugePedestal)
    const gaugeStem = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.028, 0.06, 18), gaugeBrass)
    gaugeStem.position.y = 0.13
    gauge.add(gaugeStem)

    const gaugeHead = new THREE.Group()
    gaugeHead.position.set(0, 0.34, 0)
    gauge.add(gaugeHead)

    const gaugeBack = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.055, 64), gaugeBrass)
    gaugeBack.rotation.x = Math.PI / 2
    gaugeBack.position.z = -0.018
    gaugeBack.castShadow = true
    gaugeHead.add(gaugeBack)
    const gaugeRim = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.014, 12, 72), gaugeBrass)
    gaugeRim.position.z = 0.012
    gaugeHead.add(gaugeRim)
    const gaugeInner = new THREE.Mesh(new THREE.TorusGeometry(0.168, 0.008, 10, 72), gaugeBrassDark)
    gaugeInner.position.z = 0.02
    gaugeHead.add(gaugeInner)

    const gaugeCanvas = document.createElement('canvas')
    gaugeCanvas.width = 512
    gaugeCanvas.height = 512
    const gaugeCtx = gaugeCanvas.getContext('2d')
    drawWeatherFace(gaugeCtx, 512, 512, weather)
    const gaugeTexture = new THREE.CanvasTexture(gaugeCanvas)
    gaugeTexture.colorSpace = THREE.SRGBColorSpace
    gaugeTexture.anisotropy = 8
    const gaugeFace = new THREE.Mesh(
      new THREE.CircleGeometry(0.168, 64),
      new THREE.MeshStandardMaterial({ map: gaugeTexture, roughness: 0.76, metalness: 0.02 })
    )
    gaugeFace.position.z = 0.023
    gaugeHead.add(gaugeFace)

    const gaugeGlass = new THREE.Mesh(
      new THREE.CircleGeometry(0.17, 64),
      new THREE.MeshPhysicalMaterial({
        color: 0xffffff, roughness: 0.04, transparent: true, opacity: 0.1,
        clearcoat: 1, depthWrite: false, side: THREE.DoubleSide
      })
    )
    gaugeGlass.position.z = 0.045
    gaugeHead.add(gaugeGlass)

    const needlePivot = new THREE.Group()
    needlePivot.position.z = 0.04
    gaugeHead.add(needlePivot)
    const needleMat = new THREE.MeshStandardMaterial({ color: 0x9c2a20, roughness: 0.38, metalness: 0.2, emissive: 0x240403, emissiveIntensity: 0.35 })
    const needle = new THREE.Mesh(new THREE.BoxGeometry(0.007, 0.13, 0.004), needleMat)
    needle.position.y = 0.06
    needlePivot.add(needle)
    const needleTail = new THREE.Mesh(new THREE.BoxGeometry(0.007, 0.03, 0.004), needleMat)
    needleTail.position.y = -0.022
    needlePivot.add(needleTail)
    const needleHub = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.01, 18), gaugeBrass)
    needleHub.rotation.x = Math.PI / 2
    needleHub.position.z = 0.004
    needlePivot.add(needleHub)
    const needlePin = new THREE.Mesh(new THREE.SphereGeometry(0.005, 10, 8), gaugeBrassDark)
    needlePin.position.z = 0.012
    needlePivot.add(needlePin)

    let needleTarget = WEATHER_ANGLE[weather?.kind] ?? 12
    let needleAngle = needleTarget
    needlePivot.rotation.z = -(needleAngle * Math.PI) / 180

    const plaqueTexture = canvasTexture(256, 64, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h)
      ctx.fillStyle = 'rgba(20, 13, 6, 0.88)'
      ctx.fillRect(0, 0, w, h)
      ctx.strokeStyle = 'rgba(208, 168, 96, 0.8)'
      ctx.lineWidth = 3
      ctx.strokeRect(3, 3, w - 6, h - 6)
      ctx.fillStyle = '#d8b779'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.font = '600 24px "Courier New", monospace'
      ctx.fillText('W E A T H E R', w / 2, h / 2 + 1)
    })
    const plaque = new THREE.Mesh(
      new THREE.PlaneGeometry(0.14, 0.035),
      new THREE.MeshBasicMaterial({ map: plaqueTexture, transparent: true })
    )
    plaque.position.set(0, 0.066, 0.0465)
    gauge.add(plaque)

    // a little pool of light so the cream dial reads in the lamplit room
    const gaugeGlow = new THREE.PointLight(0xffd9a8, 1.5, 2.2, 1.7)
    gaugeGlow.position.set(0.15, 0.62, 0.55)
    gauge.add(gaugeGlow)

    applyWeatherRef.current = (next) => {
      drawWeatherFace(gaugeCtx, 512, 512, next)
      gaugeTexture.needsUpdate = true
      needleTarget = WEATHER_ANGLE[next?.kind] ?? 12
    }

    const pen = new THREE.Group()
    pen.position.set(-1.5, TABLE_Y + 0.035, 1.62)
    pen.rotation.y = 0.42
    const penBody = new THREE.Mesh(
      new THREE.CylinderGeometry(0.017, 0.019, 0.78, 12),
      new THREE.MeshStandardMaterial({ color: 0x0d0b09, roughness: 0.28, metalness: 0.5 })
    )
    penBody.rotation.z = Math.PI / 2
    penBody.castShadow = true
    pen.add(penBody)
    const nib = new THREE.Mesh(new THREE.ConeGeometry(0.02, 0.09, 10), brassMat)
    nib.rotation.z = Math.PI / 2
    nib.position.x = 0.42
    pen.add(nib)
    scene.add(pen)

    // ----------------------------------------------------------- interactives
    const interactive = []
    const register = (root, action, label) => {
      root.userData.action = action
      root.userData.label = label
      root.userData.hovered = false
      interactive.push(root)
    }
    register(lamp, 'lamp', 'Lamp — switch the light')
    register(folio, 'folio', 'Open the casebook')
    register(watch, 'watch', 'Pocket watch — open the timekeeper')
    noteMeshes.forEach((entry) => register(entry.group, 'notes', 'Read the notes on the wall'))

    const raycaster = new THREE.Raycaster()
    const pointer = new THREE.Vector2()
    const parallax = { x: 0, y: 0, tx: 0, ty: 0 }
    let hoveredRoot = null
    let dragging = false
    let dragDistance = 0
    let lastPointerX = 0
    let yaw = 0
    let yawTarget = 0

    const tooltip = tooltipRef.current
    const setTooltip = (text, x, y) => {
      if (!tooltip) return
      if (!text) {
        tooltip.style.opacity = '0'
        return
      }
      tooltip.textContent = text
      tooltip.style.opacity = '1'
      tooltip.style.transform = `translate3d(${Math.min(x + 18, window.innerWidth - 250)}px, ${Math.max(y - 38, 8)}px, 0)`
    }

    const pick = (event) => {
      const rect = renderer.domElement.getBoundingClientRect()
      pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1
      pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1
      raycaster.setFromCamera(pointer, camera)
      const hits = raycaster.intersectObjects(interactive, true)
      if (!hits.length) return null
      let object = hits[0].object
      while (object && !object.userData.action) object = object.parent
      return object || null
    }

    const onPointerMove = (event) => {
      if (!stateRef.current.active) return
      const rect = renderer.domElement.getBoundingClientRect()
      parallax.tx = ((event.clientX - rect.left) / rect.width) * 2 - 1
      parallax.ty = ((event.clientY - rect.top) / rect.height) * 2 - 1

      if (dragging) {
        const delta = event.clientX - lastPointerX
        lastPointerX = event.clientX
        dragDistance += Math.abs(delta)
        yawTarget = THREE.MathUtils.clamp(yawTarget + delta * 0.0045, -0.5, 0.5)
        if (tooltip) tooltip.style.opacity = '0'
        return
      }

      const root = pick(event)
      if (root !== hoveredRoot) {
        if (hoveredRoot) hoveredRoot.userData.hovered = false
        hoveredRoot = root
        if (root) root.userData.hovered = true
      }
      renderer.domElement.style.cursor = root ? 'pointer' : 'grab'
      if (root) {
        let label = root.userData.label
        if (root.userData.action === 'lamp') {
          label = stateRef.current.lampOn ? 'Lamp — turn the light off' : 'Lamp — turn the light on'
        }
        setTooltip(label, event.clientX, event.clientY)
      } else {
        setTooltip('', 0, 0)
      }
    }

    const onPointerDown = (event) => {
      if (!stateRef.current.active) return
      dragging = true
      dragDistance = 0
      lastPointerX = event.clientX
      renderer.domElement.style.cursor = 'grabbing'
    }

    const onPointerUp = (event) => {
      if (!stateRef.current.active) return
      const wasDragging = dragging
      dragging = false
      renderer.domElement.style.cursor = hoveredRoot ? 'pointer' : 'grab'
      if (!wasDragging || dragDistance > 7) return
      const root = pick(event)
      if (!root) return
      const action = root.userData.action
      const callbacks = callbacksRef.current
      if (action === 'lamp') callbacks.onToggleLamp?.()
      else if (action === 'folio') {
        // Let the leather covers swing out first, then hand over to the paper.
        if (folioMix < 0.35 && !folioOpening) {
          folioOpening = true
          folioTarget = 1
          folioTimer = window.setTimeout(() => {
            folioOpening = false
            callbacksRef.current.onOpenFolio?.()
          }, 420)
        } else if (!folioOpening) {
          callbacks.onOpenFolio?.()
        }
      }
      else if (action === 'watch') {
        // The case lifts and turns first; the timekeeper sheet follows it in.
        watchClickedAt = performance.now() * 0.001
        window.clearTimeout(watchTimer)
        watchTimer = window.setTimeout(() => callbacksRef.current.onOpenStopwatch?.(), 560)
      }
      else if (action === 'notes') callbacks.onOpenNotes?.()
    }

    const onPointerLeave = () => {
      dragging = false
      if (hoveredRoot) hoveredRoot.userData.hovered = false
      hoveredRoot = null
      setTooltip('', 0, 0)
      parallax.tx = 0
      parallax.ty = 0
      renderer.domElement.style.cursor = 'grab'
    }

    renderer.domElement.style.cursor = 'grab'
    renderer.domElement.addEventListener('pointermove', onPointerMove)
    renderer.domElement.addEventListener('pointerdown', onPointerDown)
    renderer.domElement.addEventListener('pointerup', onPointerUp)
    renderer.domElement.addEventListener('pointerleave', onPointerLeave)

    // ------------------------------------------------------------- resizing
    const applyCamera = () => {
      const width = window.innerWidth
      const height = Math.max(1, window.innerHeight)
      const aspect = width / height
      const portrait = aspect < 0.95
      const fit = THREE.MathUtils.clamp(1.5 / aspect, 1, 1.55)
      basePosition.copy(target).add(CAMERA_OFFSET.clone().multiplyScalar(fit))
      camera.fov = portrait ? 60 : 40
      camera.aspect = aspect
      camera.updateProjectionMatrix()
      renderer.setSize(width, height)
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.8))
      camera.position.copy(basePosition)
      camera.lookAt(target)
    }
    applyCamera()
    window.addEventListener('resize', applyCamera)

    // ----------------------------------------------------------- animation
    let lampMix = stateRef.current.lampOn ? 1 : 0
    let lastSkyKey = ''
    let lastSeason = ''
    const seasonTintColor = new THREE.Color('#9fb0c4')
    let raf = 0
    let lastFrame = performance.now()
    let lastPaint = 0

    const animate = (frameTime) => {
      raf = requestAnimationFrame(animate)
      // The room is scenery: 30 fps is smooth enough for the rain, while the
      // desk (or a reduced-motion request) does not need a fresh WebGL frame
      // sixty times a second. Skipped frames leave lastFrame alone, so the
      // next paint advances by the real elapsed time.
      const interval = stateRef.current.reduceMotion
        ? 250
        : stateRef.current.active ? 1000 / 30 : 100
      if (frameTime - lastPaint < interval) return
      lastPaint = frameTime
      const dt = Math.min((frameTime - lastFrame) / 1000, 0.1)
      lastFrame = frameTime
      const elapsed = frameTime * 0.001
      const still = Boolean(stateRef.current.reduceMotion)
      const lampTarget = stateRef.current.lampOn ? 1 : 0
      lampMix += (lampTarget - lampMix) * Math.min(1, dt * 5)

      // time of day and the live sky
      const date = new Date()
      const hour = date.getHours() + date.getMinutes() / 60 + date.getSeconds() / 3600
      const skyNow = weatherRef.current || {}
      const kind = skyNow.kind || 'cloud'
      // The sun's own clock where the reader is, not one shared nine-to-five.
      const latitude = Number.isFinite(skyNow.latitude) ? skyNow.latitude : 51.5
      const longitude = Number.isFinite(skyNow.longitude) ? skyNow.longitude : -0.13
      const today = sunTimes(date, latitude, longitude)
      const season = seasonFor(date, latitude)
      const daylight = daylightAt(hour, today)
      const clearness = WEATHER_CLEAR[kind] ?? 0.5
      const windowLevel = daylight * (WEATHER_DIM[kind] ?? 0.8)
      // Repaint every minute, not every quarter hour: the gradient then walks
      // with the sun instead of stepping under it.
      const skyKey = Math.floor(hour * 60) + '|' + kind + '|' + season
      if (skyKey !== lastSkyKey) {
        lastSkyKey = skyKey
        drawSky(skyCtx, 256, 256, hour, kind, season, daylight)
        skyTexture.needsUpdate = true
      }
      if (season !== lastSeason) {
        lastSeason = season
        seasonTintColor.set(SEASON_TINT[season] || '#9fb0c4')
      }

      lampSpot.intensity = 30 * lampMix
      lampFill.intensity = 2.4 * lampMix
      bulbMat.emissiveIntensity = 0.12 + (2.1 + Math.sin(elapsed * 7.3) * 0.08) * lampMix
      shadeMat.emissiveIntensity = 0.02 + 0.42 * lampMix
      halo.material.opacity = 0.04 + 0.75 * lampMix
      windowParts.glassMat.emissiveIntensity = (0.1 + daylight * 0.5) * (1.15 - 0.3 * lampMix)
      windowParts.glassMat.opacity = 0.16 + daylight * 0.1
      windowParts.glassMat.color.copy(WINDOW_NIGHT).lerp(WINDOW_DAY, daylight)
      windowParts.glassMat.color.lerp(seasonTintColor, 0.18 * daylight)
      windowLight.intensity = (1.15 - 0.45 * lampMix) * (0.32 + windowLevel * 1.2)
      windowLight.color.copy(WINDOW_NIGHT).lerp(WINDOW_DAY, daylight)
      // The light through the glass carries the season too.
      windowLight.color.lerp(seasonTintColor, 0.22 * daylight)
      hemisphere.intensity = 0.46 + 0.1 * lampMix
      roomBounce.intensity = 2.2 + 6.8 * lampMix
      wallWash.intensity = 2.6 + 1.9 * lampMix
      scene.background.copy(OFF_BG).lerp(ON_BG, lampMix)
      scene.fog.color.copy(OFF_FOG).lerp(ON_FOG, lampMix)
      hemisphere.color.copy(OFF_SKY).lerp(ON_SKY, lampMix)
      hemisphere.groundColor.copy(OFF_GROUND).lerp(ON_GROUND, lampMix)
      renderer.toneMappingExposure = 1.02 + 0.14 * lampMix

      // The sun and moon ride the arcs the day actually has. Both are placed
      // from the same computed daylight every frame, so the disc travels
      // smoothly through the pane instead of jumping when the sky repaints.
      const sunPos = sunPlacement(hour, today)
      // The camera looks down at the desk, so the pane's visible sky is the low
      // band just above the stands: the arc has to stay inside it, or the sun
      // rides off the top edge of the window.
      // The sweep is narrower than the pane: a wider arc carried the disc past
      // the frame, where it showed through the wall beside the window.
      sunDisc.position.set(
        -2.68 + (sunPos.arc - 0.5) * 2,
        2.45 + sunPos.height * 0.3,
        -3.68
      )
      // Sunny means the sun itself is on the glass; cloud, rain and storm hide
      // it behind the weather, and it is gone once it is below the horizon.
      // The disc fades over its first fifth of brightness: a threshold made it
      // pop in and out at the edges of the day.
      const sunShown = daylight > 0.01 ? sunPos.height * clearness : 0
      sun.position.copy(sunDisc.position)
      // The core follows the same figure, softened: a hazy sun through cloud, a
      // bright one in clear air, almost nothing in a storm. Cloud lifts it a
      // little, or it vanishes into a grey sky instead of showing through.
      sunDisc.material.opacity = Math.min(1, sunShown * 1.8)
      sun.material.opacity = sunShown * 0.8
      sun.scale.setScalar(1.3 + 0.7 * clearness)
      // The night is the moon's day: sunset to sunrise, wrapped past midnight.
      const nightLength = Math.max(0.5, 24 - (today.sunset - today.sunrise))
      const nightHour = hour >= today.sunset ? hour : hour + 24
      const moonPos = sunPlacement(nightHour, {
        sunrise: today.sunset, sunset: today.sunset + nightLength, polar: null
      })
      moon.position.set(
        -2.68 + (moonPos.arc - 0.5) * 1.9,
        2.5 + moonPos.height * 0.26,
        -3.68
      )
      moon.material.opacity = (1 - daylight) * clearness * 0.95
      stars.material.opacity = Math.pow(1 - daylight, 2) * (kind === 'sun' ? 1 : kind === 'cloud' ? 0.3 : 0.06) * 0.9

      // clouds thicken and thin with the weather
      const cloudTarget = { sun: 0.1, cloud: 0.72, rain: 0.86, snow: 0.7, storm: 1 }[kind] ?? 0.6
      const cloudTint = 0.42 + daylight * 0.52
      for (const cloud of clouds) {
        cloud.material.opacity += (cloudTarget * (0.5 + daylight * 0.5) - cloud.material.opacity) * Math.min(1, dt * 1.6)
        cloud.material.color.setScalar(cloudTint)
        if (!still) {
          cloud.position.x += dt * cloud.userData.speed
          if (cloud.position.x > 1.8) cloud.position.x = cloud.userData.reset
        }
      }

      // the floodlights come up as the light goes
      const nightness = 1 - daylight
      for (const lampMat of stadium.lampMats) lampMat.emissiveIntensity = 0.18 + nightness * 1.9

      // rain over the glass, heavier in a storm
      const rainy = kind === 'rain' || kind === 'storm'
      rain.lines.visible = rainy && !still
      rain.lines.material.opacity += ((kind === 'storm' ? 0.52 : 0.32) - rain.lines.material.opacity) * Math.min(1, dt * 2)
      if (rainy && !still) {
        const positions = rain.geometry.attributes.position.array
        const fall = kind === 'storm' ? 1.8 : 1
        for (let i = 0; i < rain.drops.length; i += 1) {
          const drop = rain.drops[i]
          drop.y -= drop.speed * fall * dt
          if (drop.y < 0.7) drop.y = 4.1
          const index = i * 6
          positions[index + 1] = drop.y
          positions[index + 4] = drop.y - drop.length
        }
        rain.geometry.attributes.position.needsUpdate = true
      }
      paneStreak.material.opacity += ((rainy ? 0.08 : 0) - paneStreak.material.opacity) * Math.min(1, dt * 2)

      // snow, drifting down instead of falling
      const snowy = kind === 'snow'
      snow.points.visible = snowy && !still
      if (snowy && !still) {
        const flakePositions = snow.points.geometry.attributes.position.array
        for (let i = 0; i < snow.flakes.length; i += 1) {
          const flake = snow.flakes[i]
          flake.y -= flake.speed * dt
          flake.x += Math.sin(elapsed * 0.8 + flake.sway) * dt * 0.09
          if (flake.y < 0.7) {
            flake.y = 4.1
            flake.x = -3.95 + Math.random() * 2.6
          }
          flakePositions[i * 3] = flake.x
          flakePositions[i * 3 + 1] = flake.y
        }
        snow.points.geometry.attributes.position.needsUpdate = true
      }

      // a live pocket watch: hands on real time, gears whirring, and a flourish
      // that lifts and turns the case when it is tapped
      const now = new Date()
      const seconds = now.getSeconds() + now.getMilliseconds() / 1000
      const minutes = now.getMinutes() + seconds / 60
      const hours = (now.getHours() % 12) + minutes / 60
      secondGroup.rotation.z = -(seconds / 60) * Math.PI * 2
      minuteHand.rotation.z = -(minutes / 60) * Math.PI * 2
      hourHand.rotation.z = -(hours / 12) * Math.PI * 2

      const clickAge = elapsed - watchClickedAt
      const clickOn = !still && clickAge >= 0 && clickAge < 0.9
      const clickLift = clickOn ? Math.sin((clickAge / 0.9) * Math.PI) : 0
      const clickFade = clickOn ? 1 - clickAge / 0.9 : 0
      watchCase.position.y = 0.045 + clickLift * 0.16
      watchCase.rotation.x = -Math.PI / 2 + clickLift * 1.15
      watchCase.rotation.z = Math.sin(clickAge * 13) * 0.05 * clickFade + clickLift * 0.55
      watch.rotation.y = -0.45 + clickLift * 0.3
      glintMat.opacity = 0.14 + clickLift * 0.55
      glint.rotation.z = 0.35 + clickLift * 0.7
      for (const gear of gears) gear.rotation.z += dt * gear.userData.speed * (1 + clickLift * 9)
      const rippleAge = clickOn ? clickAge / 0.9 : 1
      ripple.visible = clickOn
      rippleMat.opacity = clickOn ? (1 - rippleAge) * 0.5 : 0
      ripple.scale.setScalar(0.6 + rippleAge * 3.4)

      // the weather needle settles onto the new reading
      needleAngle += (needleTarget - needleAngle) * Math.min(1, dt * 5)
      needlePivot.rotation.z = -(needleAngle * Math.PI) / 180

      // the trifold: shut on the table, unfolding into the open spread
      folioMix += (folioTarget - folioMix) * Math.min(1, dt * 2.6)
      // The top cover lifts first, the lower wing follows it open. Closing runs
      // the same easing backwards, so the lower wing is tucked in first.
      const smooth = (value) => {
        const t = THREE.MathUtils.clamp(value, 0, 1)
        return t * t * (3 - 2 * t)
      }
      const leftFold = smooth(folioMix / 0.55)
      const rightFold = smooth((folioMix - 0.15) / 0.85)
      leftWing.rotation.z = Math.PI * (1 - leftFold)
      rightWing.rotation.z = Math.PI * (1 - rightFold)
      leftWing.position.y = FOLIO_CLOSED_Y.left * (1 - leftFold)
      rightWing.position.y = FOLIO_CLOSED_Y.right * (1 - rightFold)

      // notes stir in the window draught
      noteMeshes.forEach((entry, index) => {
        entry.group.rotation.z = noteLayout[index].rot +
          (still ? 0 : Math.sin(elapsed * 0.7 + index * 1.7) * 0.006)
      })

      // hover lift
      for (const root of interactive) {
        const scale = root.userData.hovered && !still ? 1.022 : 1
        root.scale.lerp(new THREE.Vector3(scale, scale, scale), Math.min(1, dt * 10))
      }

      // drag to look, pointer to lean
      yaw += (yawTarget - yaw) * Math.min(1, dt * 8)
      parallax.x += ((still ? 0 : parallax.tx) - parallax.x) * Math.min(1, dt * 4)
      parallax.y += ((still ? 0 : parallax.ty) - parallax.y) * Math.min(1, dt * 4)
      const offset = basePosition.clone().sub(target)
      offset.applyAxisAngle(UP, yaw)
      const desired = target.clone().add(offset)
      desired.x += parallax.x * 0.18
      desired.y -= parallax.y * 0.1
      camera.position.lerp(desired, Math.min(1, dt * 6))
      camera.lookAt(target)

      renderer.render(scene, camera)
    }
    raf = requestAnimationFrame(animate)

    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', applyCamera)
      renderer.domElement.removeEventListener('pointermove', onPointerMove)
      renderer.domElement.removeEventListener('pointerdown', onPointerDown)
      renderer.domElement.removeEventListener('pointerup', onPointerUp)
      renderer.domElement.removeEventListener('pointerleave', onPointerLeave)
      applyNotesRef.current = null
      applyWeatherRef.current = null
      folioRef.current = null
      window.clearTimeout(folioTimer)
      window.clearTimeout(watchTimer)
      if (scene.environment === environment) scene.environment = null
      environment.dispose()
      scene.traverse((object) => {
        if (object.geometry) object.geometry.dispose()
        if (object.material) {
          const materials = Array.isArray(object.material) ? object.material : [object.material]
          for (const material of materials) {
            if (material.map) material.map.dispose()
            material.dispose()
          }
        }
      })
      renderer.dispose()
      wood.dispose()
      wallMap.dispose()
      leatherMap.dispose()
    }
  }, [])

  return (
    <>
      <canvas ref={canvasRef} className="desk-scene" aria-hidden="true" />
      <div ref={tooltipRef} className="room-tooltip" role="status" aria-live="polite" />
    </>
  )
}
