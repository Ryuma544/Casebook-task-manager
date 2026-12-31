import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { daylightAt, seasonFor, sunPlacement, sunTimes } from '../sky.js'
import { pocketLatch, pocketRing, pocketSnap } from '../sound.js'
import { timekeeper, useTimekeeperAlarm } from './TimekeeperState.jsx'
import { createPocketWatch, watchEnvironment } from './pocketWatchModel.js'
import { SEASON_TINT, buildWindowView } from './windowView.js'
import {
  armchairModel,
  cardCatalogueModel,
  certificateTexture,
  floorLampModel,
  gramophoneTableModel,
  photoTexture,
  pottedPalmModel,
  rugTexture
} from './studyProps.js'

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

const WEATHER_CLEAR = { sun: 1, cloud: 0.45, rain: 0.15, snow: 0.4, storm: 0.08 }
const WEATHER_DIM = { sun: 1, cloud: 0.8, rain: 0.6, snow: 0.72, storm: 0.45 }
const WINDOW_NIGHT = new THREE.Color('#41608f')
const WINDOW_DAY = new THREE.Color('#cfd9e2')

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
  // The pane is a tint, not an occluder: it draws after the sky has, and if it
  // wrote depth it would punch the moon out of the glass it is meant to be
  // seen through.
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x2c4160, roughness: 0.06, metalness: 0.1, transparent: true, opacity: 0.16,
    emissive: 0x16243a, emissiveIntensity: 0.3, side: THREE.DoubleSide, depthWrite: false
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

  // One upright and a single transom near the head of the frame. The old pair
  // of mid-rails ran straight across the bowl, so a dark bar read as the night
  // sky cutting into the stands.
  addBar(0.07, height, 0.12, 0, 0, 0.05, trimMat)
  addBar(width, 0.06, 0.12, 0, height * 0.36, 0.05, trimMat)

  // sill
  const sill = addBar(width + 0.5, 0.1, 0.42, 0, -height / 2 - 0.06, 0.18, trimMat)
  sill.castShadow = true

  return { group, glass, glassMat }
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

// ------------------------------------------------------------- the study
// The rest of the room, so the desk is not furniture floating in a void: a
// bookcase of case files under a paper globe (right), the coat stand with the
// hat and the overcoat (left), the framed city map and the silhouette above
// the pinboard, and the brass station clock that keeps the same hour as the
// watch on the table. Everything is procedural, so the build stays offline.

function chennaiMapTexture() {
  return canvasTexture(512, 384, (ctx, w, h) => {
    const base = ctx.createLinearGradient(0, 0, w, h)
    base.addColorStop(0, '#e9dab8')
    base.addColorStop(0.55, '#ddcba4')
    base.addColorStop(1, '#c8b287')
    ctx.fillStyle = base
    ctx.fillRect(0, 0, w, h)

    for (let i = 0; i < 2400; i += 1) {
      ctx.fillStyle = 'rgba(112, 82, 42, ' + Math.random() * 0.055 + ')'
      ctx.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 2, 1)
    }

    // the streets, a little out of true
    ctx.strokeStyle = 'rgba(96, 72, 42, 0.42)'
    ctx.lineWidth = 1
    for (let i = 0; i < 22; i += 1) {
      const y = 50 + i * 13 + Math.random() * 5
      ctx.beginPath()
      ctx.moveTo(14 + Math.random() * 30, y)
      ctx.lineTo(w - 14 - Math.random() * 40, y + (Math.random() - 0.5) * 9)
      ctx.stroke()
    }
    for (let i = 0; i < 16; i += 1) {
      const x = 24 + i * 29 + Math.random() * 8
      ctx.beginPath()
      ctx.moveTo(x, 46)
      ctx.lineTo(x + (Math.random() - 0.5) * 16, h - 26)
      ctx.stroke()
    }

    // the Bay of Bengal along the east, with the Marina beach on it. The sea
    // goes down after the streets so the grid stops at the water.
    const coast = () => {
      ctx.beginPath()
      ctx.moveTo(w * 0.72, 0)
      ctx.bezierCurveTo(w * 0.68, h * 0.18, w * 0.77, h * 0.34, w * 0.72, h * 0.5)
      ctx.bezierCurveTo(w * 0.69, h * 0.66, w * 0.78, h * 0.82, w * 0.74, h)
    }
    coast()
    ctx.lineTo(w, h)
    ctx.lineTo(w, 0)
    ctx.closePath()
    ctx.fillStyle = 'rgba(126, 152, 154, 0.6)'
    ctx.fill()

    coast()
    ctx.lineCap = 'round'
    ctx.strokeStyle = 'rgba(234, 222, 188, 0.95)'
    ctx.lineWidth = 8
    ctx.stroke()
    ctx.strokeStyle = 'rgba(74, 96, 94, 0.85)'
    ctx.lineWidth = 1.8
    ctx.stroke()

    // the Cooum through the middle, the Adyar across the south
    const river = (points) => {
      ctx.beginPath()
      ctx.moveTo(points[0][0] * w, points[0][1] * h)
      for (let i = 1; i < points.length; i += 3) {
        ctx.bezierCurveTo(
          points[i][0] * w, points[i][1] * h,
          points[i + 1][0] * w, points[i + 1][1] * h,
          points[i + 2][0] * w, points[i + 2][1] * h
        )
      }
      ctx.lineCap = 'round'
      ctx.strokeStyle = 'rgba(126, 150, 148, 0.9)'
      ctx.lineWidth = 10
      ctx.stroke()
      ctx.strokeStyle = 'rgba(78, 100, 98, 0.6)'
      ctx.lineWidth = 1.6
      ctx.stroke()
    }
    river([[0.05, 0.52], [0.18, 0.44], [0.32, 0.6], [0.46, 0.5], [0.56, 0.38], [0.64, 0.48], [0.72, 0.44]])
    river([[0.07, 0.86], [0.18, 0.78], [0.32, 0.92], [0.48, 0.84], [0.58, 0.74], [0.66, 0.88], [0.75, 0.84]])

    // parks and squares
    ctx.fillStyle = 'rgba(122, 138, 100, 0.42)'
    ctx.fillRect(w * 0.14, h * 0.34, 58, 44)
    ctx.fillRect(w * 0.56, h * 0.68, 46, 32)
    ctx.strokeStyle = 'rgba(92, 68, 38, 0.5)'
    ctx.lineWidth = 1.4
    ctx.strokeRect(w * 0.14, h * 0.34, 58, 44)
    ctx.strokeRect(w * 0.56, h * 0.68, 46, 32)

    // the districts a case map names
    ctx.textAlign = 'left'
    ctx.font = '600 9px "Courier New", monospace'
    ctx.fillStyle = 'rgba(66, 50, 28, 0.85)'
    const districts = [
      ['ANNA NAGAR', 0.24, 0.2],
      ['EGMORE', 0.44, 0.3],
      ['CHEPAUK', 0.5, 0.37],
      ['FORT ST. GEORGE', 0.55, 0.48],
      ['MYLAPORE', 0.56, 0.61],
      ['T. NAGAR', 0.32, 0.58],
      ['ADYAR', 0.36, 0.84],
      ['MARINA', 0.78, 0.66]
    ]
    for (const [label, x, y] of districts) {
      ctx.fillText(label, w * x, h * y)
    }

    // compass rose
    const cx = w - 58
    const cy = h - 58
    ctx.strokeStyle = 'rgba(90, 64, 34, 0.5)'
    ctx.lineWidth = 1.2
    ctx.beginPath()
    ctx.arc(cx, cy, 25, 0, Math.PI * 2)
    ctx.stroke()
    ctx.fillStyle = 'rgba(72, 50, 26, 0.75)'
    ctx.beginPath()
    ctx.moveTo(cx, cy - 22)
    ctx.lineTo(cx + 5, cy + 2)
    ctx.lineTo(cx - 5, cy + 2)
    ctx.closePath()
    ctx.fill()
    ctx.beginPath()
    ctx.moveTo(cx, cy + 22)
    ctx.lineTo(cx + 3, cy + 3)
    ctx.lineTo(cx - 3, cy + 3)
    ctx.closePath()
    ctx.fill()

    ctx.textAlign = 'center'
    ctx.fillStyle = '#3a2a16'
    ctx.font = '700 30px Georgia, "Times New Roman", serif'
    ctx.fillText('CHENNAI', w * 0.48, 42)
    ctx.font = '600 11px "Courier New", monospace'
    ctx.fillStyle = '#6b5434'
    ctx.fillText('MADRAS · SHEET IV', w * 0.48, 60)
  })
}

// The spots a filed place can name, in the map's own fractions: u runs across
// the sheet and v runs down it. Chepauk is the desk's own corner — the ground
// across the road from the window — and is where the mark sits until a place
// is filed.
const MAP_PLACES = [
  { label: 'Chepauk', u: 0.68, v: 0.4, pattern: /chepauk|triplicane|wallajah|stadium/i },
  { label: 'Anna Nagar', u: 0.24, v: 0.2, pattern: /anna nagar|arumbakkam|kilpauk/i },
  { label: 'Egmore', u: 0.44, v: 0.3, pattern: /egmore|museum|pantheon/i },
  { label: 'Fort St. George', u: 0.55, v: 0.48, pattern: /fort st\.?\s?george|secretariat|parry/i },
  { label: 'Mylapore', u: 0.56, v: 0.61, pattern: /mylapore|santhome|mandaveli|kapaleeshwar/i },
  { label: 'T. Nagar', u: 0.32, v: 0.58, pattern: /t\.?\s?nagar|thyagaraya|panagal/i },
  { label: 'Adyar', u: 0.36, v: 0.84, pattern: /adyar|gandhi nagar|iit/i },
  { label: 'Marina', u: 0.78, v: 0.66, pattern: /marina|beach|besant/i }
]

// The soonest filed line that names one of the map's places. Events are filed
// with a free-text place, so the map can only mark the ones it knows; a line
// with a place it does not know is skipped rather than guessed at.
function nextFiledPlace(list, now = Date.now()) {
  if (!Array.isArray(list)) return MAP_PLACES[0]
  const dated = list
    .filter((item) => item && typeof item.location === 'string' && item.location.trim())
    .map((item) => ({ item, at: Date.parse(String(item.date) + 'T' + (item.time || '00:00')) }))
    .filter((entry) => Number.isFinite(entry.at) && entry.at >= now - 86400000)
    .sort((a, b) => a.at - b.at)
  for (const entry of dated) {
    const place = MAP_PLACES.find((item) => item.pattern.test(entry.item.location))
    if (place) return place
  }
  return MAP_PLACES[0]
}

function portraitTexture() {
  return canvasTexture(320, 420, (ctx, w, h) => {
    ctx.fillStyle = '#dccaa6'
    ctx.fillRect(0, 0, w, h)
    const glow = ctx.createRadialGradient(w * 0.5, h * 0.42, 20, w * 0.5, h * 0.5, w * 0.8)
    glow.addColorStop(0, 'rgba(255, 247, 226, 0.55)')
    glow.addColorStop(1, 'rgba(72, 52, 28, 0.4)')
    ctx.fillStyle = glow
    ctx.fillRect(0, 0, w, h)

    ctx.fillStyle = '#241a12'
    ctx.beginPath()
    ctx.moveTo(w * 0.06, h)
    ctx.quadraticCurveTo(w * 0.5, h * 0.66, w * 0.94, h)
    ctx.closePath()
    ctx.fill()

    // a collared shoulder, then the profile
    ctx.beginPath()
    ctx.moveTo(w * 0.56, h * 0.7)
    ctx.quadraticCurveTo(w * 0.45, h * 0.64, w * 0.43, h * 0.55)
    ctx.quadraticCurveTo(w * 0.34, h * 0.52, w * 0.38, h * 0.47)
    ctx.quadraticCurveTo(w * 0.36, h * 0.4, w * 0.41, h * 0.33)
    ctx.quadraticCurveTo(w * 0.46, h * 0.23, w * 0.56, h * 0.26)
    ctx.quadraticCurveTo(w * 0.67, h * 0.29, w * 0.68, h * 0.38)
    ctx.quadraticCurveTo(w * 0.69, h * 0.45, w * 0.73, h * 0.47)
    ctx.quadraticCurveTo(w * 0.68, h * 0.51, w * 0.65, h * 0.52)
    ctx.quadraticCurveTo(w * 0.64, h * 0.58, w * 0.61, h * 0.64)
    ctx.quadraticCurveTo(w * 0.58, h * 0.7, w * 0.56, h * 0.7)
    ctx.closePath()
    ctx.fill()
  })
}

function globeTexture() {
  return canvasTexture(512, 256, (ctx, w, h) => {
    const base = ctx.createLinearGradient(0, 0, 0, h)
    base.addColorStop(0, '#c9b184')
    base.addColorStop(0.5, '#ddc9a1')
    base.addColorStop(1, '#c2aa7c')
    ctx.fillStyle = base
    ctx.fillRect(0, 0, w, h)

    ctx.strokeStyle = 'rgba(104, 80, 46, 0.26)'
    ctx.lineWidth = 1
    for (let x = 0; x <= w; x += w / 12) {
      ctx.beginPath()
      ctx.moveTo(x, 0)
      ctx.lineTo(x, h)
      ctx.stroke()
    }
    for (let y = h / 6; y < h; y += h / 6) {
      ctx.beginPath()
      ctx.moveTo(0, y)
      ctx.lineTo(w, y)
      ctx.stroke()
    }

    const blob = (cx, cy, rx, ry, tilt) => {
      ctx.save()
      ctx.translate(cx, cy)
      ctx.rotate(tilt)
      ctx.beginPath()
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2)
      ctx.fillStyle = '#8d7f57'
      ctx.fill()
      ctx.strokeStyle = 'rgba(72, 56, 30, 0.7)'
      ctx.lineWidth = 1.6
      ctx.stroke()
      ctx.restore()
    }
    blob(w * 0.22, h * 0.33, w * 0.08, h * 0.13, -0.16)
    blob(w * 0.27, h * 0.63, w * 0.045, h * 0.14, 0.12)
    blob(w * 0.5, h * 0.34, w * 0.055, h * 0.1, 0.05)
    blob(w * 0.53, h * 0.62, w * 0.07, h * 0.16, -0.06)
    blob(w * 0.72, h * 0.36, w * 0.13, h * 0.15, 0.04)
    blob(w * 0.84, h * 0.7, w * 0.045, h * 0.06, 0.1)
    ctx.fillStyle = '#8d7f57'
    for (const [x, y, r] of [[0.34, 0.25, 0.012], [0.66, 0.5, 0.01], [0.78, 0.52, 0.008], [0.42, 0.78, 0.009]]) {
      ctx.beginPath()
      ctx.arc(w * x, h * y, w * r, 0, Math.PI * 2)
      ctx.fill()
    }
  })
}

function clockFaceTexture() {
  return canvasTexture(512, 512, (ctx, w, h) => {
    const cx = w / 2
    const cy = h / 2
    const r = w * 0.475
    const face = ctx.createRadialGradient(cx * 0.82, cy * 0.72, r * 0.08, cx, cy, r)
    face.addColorStop(0, '#f8f1dd')
    face.addColorStop(0.7, '#ecdfc0')
    face.addColorStop(1, '#d6c39d')
    ctx.beginPath()
    ctx.arc(cx, cy, r, 0, Math.PI * 2)
    ctx.fillStyle = face
    ctx.fill()

    for (let i = 0; i < 60; i += 1) {
      const angle = (i / 60) * Math.PI * 2
      const major = i % 5 === 0
      const outer = r * 0.9
      const inner = r * (major ? 0.82 : 0.86)
      ctx.beginPath()
      ctx.moveTo(cx + Math.cos(angle) * inner, cy + Math.sin(angle) * inner)
      ctx.lineTo(cx + Math.cos(angle) * outer, cy + Math.sin(angle) * outer)
      ctx.strokeStyle = major ? 'rgba(46, 34, 20, 0.85)' : 'rgba(70, 54, 32, 0.5)'
      ctx.lineWidth = major ? 5 : 2
      ctx.stroke()
    }

    const numerals = ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI']
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = '#2b2015'
    for (let i = 0; i < 12; i += 1) {
      const angle = (i / 12) * Math.PI * 2 - Math.PI / 2
      ctx.font = '600 ' + (i % 3 === 0 ? 44 : 38) + 'px Georgia, "Times New Roman", serif'
      ctx.fillText(numerals[i], cx + Math.cos(angle) * r * 0.68, cy + Math.sin(angle) * r * 0.68)
    }

    ctx.font = '500 15px "Courier New", monospace'
    ctx.fillStyle = '#6b5638'
    ctx.fillText('CASEBOOK & CO.', cx, cy + r * 0.42)
  })
}

function bookcaseModel() {
  const group = new THREE.Group()
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x2b1a10, roughness: 0.84, metalness: 0.04 })
  const shelfMat = new THREE.MeshStandardMaterial({ color: 0x3a2618, roughness: 0.8 })
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xc7a15b, roughness: 0.4, metalness: 0.85 })
  const W = 2.05
  const H = 2.9
  const D = 0.4

  const back = new THREE.Mesh(
    new THREE.BoxGeometry(W - 0.12, H - 0.14, 0.03),
    new THREE.MeshStandardMaterial({ color: 0x150d08, roughness: 0.95 })
  )
  back.position.set(0, H / 2, -D / 2 + 0.03)
  group.add(back)

  for (const x of [-W / 2 + 0.055, W / 2 - 0.055]) {
    group.add(makeBox(0.11, H, D, frameMat, x, H / 2, 0))
  }
  group.add(makeBox(W, 0.1, D + 0.04, frameMat, 0, H - 0.05, 0))
  group.add(makeBox(W + 0.12, 0.055, D + 0.09, shelfMat, 0, H + 0.02, 0))
  group.add(makeBox(W, 0.12, D + 0.05, frameMat, 0, 0.06, 0))
  for (const y of [0.78, 1.5, 2.22]) {
    group.add(makeBox(W - 0.16, 0.035, D - 0.03, shelfMat, 0, y, 0))
  }

  // File after file, spine out. Widths, heights and the occasional gap come
  // from the seeded build, so one shelf reads as used rather than listed.
  const palette = [0x4b2018, 0x2c3b2b, 0x3c2a19, 0x1f2d3d, 0x5b3a1f, 0x6c2a22, 0x26333b, 0x513a25]
  const tiers = [
    { base: 0.16, gap: 0.62 },
    { base: 0.815, gap: 0.685 },
    { base: 1.535, gap: 0.685 },
    { base: 2.255, gap: 0.635 }
  ]
  tiers.forEach((tier, tierIndex) => {
    let x = -W / 2 + 0.14
    let count = 0
    while (x < W / 2 - 0.2) {
      if (Math.random() < 0.09) {
        x += 0.05 + Math.random() * 0.12
        continue
      }
      const width = 0.045 + Math.random() * 0.05
      if (x + width > W / 2 - 0.12) break
      const height = Math.min(tier.gap - 0.06, 0.27 + Math.random() * 0.17)
      const depth = 0.23 + Math.random() * 0.07
      const material = new THREE.MeshStandardMaterial({
        color: palette[(tierIndex * 3 + count) % palette.length],
        roughness: 0.78,
        metalness: 0.04
      })
      const book = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material)
      book.position.set(x + width / 2, tier.base + height / 2, 0.03)
      book.rotation.z = (Math.random() - 0.5) * 0.035
      book.receiveShadow = true
      group.add(book)
      if (count % 3 === 1) {
        const band = new THREE.Mesh(new THREE.BoxGeometry(width * 0.92, 0.013, 0.004), goldMat)
        band.position.set(book.position.x, tier.base + height * 0.74, 0.03 + depth / 2 + 0.003)
        group.add(band)
      }
      x += width + 0.004
      count += 1
    }
  })

  // the last few files, laid flat
  for (let i = 0; i < 3; i += 1) {
    const lying = new THREE.Mesh(
      new THREE.BoxGeometry(0.34 - i * 0.02, 0.045, 0.24),
      new THREE.MeshStandardMaterial({ color: palette[(i + 2) % palette.length], roughness: 0.8 })
    )
    lying.position.set(-0.62, 2.285 + i * 0.05, 0.04)
    lying.rotation.y = 0.08
    lying.castShadow = true
    group.add(lying)
  }

  // a paper globe on a brass meridian
  const globe = new THREE.Group()
  globe.position.set(0.6, 2.94, 0.02)
  const globeBase = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.07, 0.03, 20), goldMat)
  globeBase.position.y = 0.015
  globe.add(globeBase)
  const globeStem = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.12, 10), goldMat)
  globeStem.position.y = 0.075
  globe.add(globeStem)
  const meridian = new THREE.Mesh(new THREE.TorusGeometry(0.185, 0.007, 8, 40), goldMat)
  meridian.position.y = 0.28
  meridian.rotation.y = Math.PI / 2
  globe.add(meridian)
  const tilt = new THREE.Group()
  tilt.position.y = 0.28
  tilt.rotation.z = 0.41
  const spin = new THREE.Group()
  const sphere = new THREE.Mesh(
    new THREE.SphereGeometry(0.165, 32, 24),
    new THREE.MeshStandardMaterial({ map: globeTexture(), roughness: 0.78, metalness: 0.04 })
  )
  sphere.castShadow = true
  spin.add(sphere)
  tilt.add(spin)
  globe.add(tilt)
  group.add(globe)

  return { group, globe: spin }
}

function coatStandModel() {
  const group = new THREE.Group()
  const wood = new THREE.MeshStandardMaterial({ color: 0x241609, roughness: 0.72, metalness: 0.08 })
  const brass = new THREE.MeshStandardMaterial({ color: 0xb28a45, roughness: 0.34, metalness: 0.9 })
  const wool = new THREE.MeshStandardMaterial({ color: 0x34373e, roughness: 0.94, side: THREE.DoubleSide })
  const lapelMat = new THREE.MeshStandardMaterial({ color: 0x434750, roughness: 0.9 })
  const felt = new THREE.MeshStandardMaterial({ color: 0x292624, roughness: 0.92 })
  const leather = new THREE.MeshStandardMaterial({ color: 0x4d3520, roughness: 0.72 })

  for (let i = 0; i < 3; i += 1) {
    const angle = (i / 3) * Math.PI * 2
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.05, 0.42), wood)
    foot.position.set(Math.sin(angle) * 0.18, 0.03, Math.cos(angle) * 0.18)
    foot.rotation.y = angle
    foot.castShadow = true
    group.add(foot)
  }
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.09, 14), brass)
  hub.position.y = 0.08
  group.add(hub)
  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.026, 0.034, 1.92, 12),
    new THREE.MeshStandardMaterial({ color: 0x33200f, roughness: 0.68, metalness: 0.1 })
  )
  pole.position.y = 1.02
  pole.castShadow = true
  group.add(pole)
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.014, 8, 20), brass)
  collar.rotation.x = Math.PI / 2
  collar.position.y = 1.52
  group.add(collar)

  // three hooks, so the stand is a stand even with nothing on it
  for (let i = 0; i < 3; i += 1) {
    const angle = (i / 3) * Math.PI * 2 + 0.5
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.016, 0.25, 8), brass)
    arm.position.set(Math.sin(angle) * 0.1, 1.63, Math.cos(angle) * 0.1)
    arm.rotation.set(Math.cos(angle) * 0.7, 0, -Math.sin(angle) * 0.7)
    group.add(arm)
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.021, 10, 8), brass)
    tip.position.set(Math.sin(angle) * 0.2, 1.72, Math.cos(angle) * 0.2)
    group.add(tip)
  }
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.045, 14, 10), brass)
  knob.position.y = 1.99
  group.add(knob)

  // the hat, waiting where it was left
  const hat = new THREE.Group()
  hat.position.set(0.01, 2.02, 0.01)
  hat.rotation.set(0.03, 0.32, 0.05)
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.205, 0.215, 0.012, 28), felt)
  brim.castShadow = true
  hat.add(brim)
  const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.12, 0.13, 22), felt)
  crown.position.y = 0.07
  crown.castShadow = true
  hat.add(crown)
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.121, 0.122, 0.032, 22), leather)
  band.position.y = 0.026
  hat.add(band)
  group.add(hat)

  // the overcoat over the hooks
  const coat = new THREE.Group()
  coat.position.set(0.03, 0, 0.07)
  coat.rotation.y = 0.45
  const shoulders = new THREE.Mesh(new THREE.SphereGeometry(0.17, 14, 10), wool)
  shoulders.scale.set(1.3, 0.52, 0.9)
  shoulders.position.y = 1.55
  shoulders.castShadow = true
  coat.add(shoulders)
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.155, 0.245, 0.78, 16, 1, true), wool)
  body.position.y = 1.17
  body.castShadow = true
  coat.add(body)
  const coatCollar = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.034, 8, 18), wool)
  coatCollar.rotation.x = Math.PI / 2
  coatCollar.position.y = 1.6
  coat.add(coatCollar)
  for (const side of [-1, 1]) {
    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.042, 0.52, 10), wool)
    sleeve.position.set(side * 0.19, 1.3, 0)
    sleeve.rotation.z = side * 0.17
    sleeve.castShadow = true
    coat.add(sleeve)
  }
  const belt = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.022, 8, 20), leather)
  belt.rotation.x = Math.PI / 2
  belt.position.y = 1.03
  coat.add(belt)
  // lapels and buttons, so the coat is a coat and not a dark cone
  for (const side of [-1, 1]) {
    const lapel = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.3, 0.018), lapelMat)
    lapel.position.set(side * 0.062, 1.44, 0.155)
    lapel.rotation.z = side * 0.15
    lapel.rotation.x = -0.08
    coat.add(lapel)
  }
  for (let i = 0; i < 3; i += 1) {
    const button = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.008, 12), brass)
    button.rotation.x = Math.PI / 2
    button.position.set(-0.045, 1.33 - i * 0.115, 0.198 - i * 0.012)
    coat.add(button)
  }
  group.add(coat)

  return group
}

function frameModel(texture, width, height) {
  const group = new THREE.Group()
  const brass = new THREE.MeshStandardMaterial({ color: 0x9a7536, roughness: 0.44, metalness: 0.8 })
  const backing = new THREE.Mesh(
    new THREE.BoxGeometry(width + 0.08, height + 0.08, 0.04),
    new THREE.MeshStandardMaterial({ color: 0x1a120b, roughness: 0.9 })
  )
  backing.position.z = 0.02
  group.add(backing)
  const art = new THREE.Mesh(
    new THREE.PlaneGeometry(width, height),
    new THREE.MeshStandardMaterial({ map: texture, roughness: 0.9, metalness: 0 })
  )
  art.position.z = 0.041
  group.add(art)
  const bar = 0.04
  for (const [bw, bh, x, y] of [
    [width + 0.08, bar, 0, height / 2 + bar / 2],
    [width + 0.08, bar, 0, -height / 2 - bar / 2],
    [bar, height, -width / 2 - bar / 2, 0],
    [bar, height, width / 2 + bar / 2, 0]
  ]) {
    const edge = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, 0.06), brass)
    edge.position.set(x, y, 0.045)
    edge.castShadow = true
    group.add(edge)
  }
  return group
}

function wallClockModel() {
  const group = new THREE.Group()
  const brass = new THREE.MeshStandardMaterial({ color: 0xa8834a, roughness: 0.36, metalness: 0.88 })
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.31, 0.08, 48), brass)
  body.rotation.x = Math.PI / 2
  body.position.z = 0.04
  body.castShadow = true
  group.add(body)
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.022, 10, 48), brass)
  rim.position.z = 0.083
  group.add(rim)
  const face = new THREE.Mesh(
    new THREE.CircleGeometry(0.278, 48),
    new THREE.MeshStandardMaterial({ map: clockFaceTexture(), roughness: 0.7, metalness: 0.02 })
  )
  face.position.z = 0.083
  group.add(face)
  const glass = new THREE.Mesh(
    new THREE.CircleGeometry(0.278, 48),
    new THREE.MeshPhysicalMaterial({
      color: 0xffffff, roughness: 0.06, transparent: true, opacity: 0.12, depthWrite: false
    })
  )
  glass.position.z = 0.092
  group.add(glass)

  const hands = new THREE.Group()
  hands.position.z = 0.1
  group.add(hands)
  const handMat = new THREE.MeshStandardMaterial({ color: 0x1c1610, roughness: 0.5, metalness: 0.3 })
  const hourPivot = new THREE.Group()
  const hour = new THREE.Mesh(new THREE.BoxGeometry(0.019, 0.14, 0.006), handMat)
  hour.position.y = 0.062
  hourPivot.add(hour)
  const minutePivot = new THREE.Group()
  const minute = new THREE.Mesh(new THREE.BoxGeometry(0.013, 0.21, 0.005), handMat)
  minute.position.y = 0.093
  minutePivot.add(minute)
  hands.add(hourPivot, minutePivot)
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.012, 16), brass)
  hub.rotation.x = Math.PI / 2
  hub.position.z = 0.008
  hands.add(hub)

  return { group, hourPivot, minutePivot }
}

// Dust in the air, only really visible where the lamp catches it. The points
// drift up and settle back to the floor of the volume, so the room breathes
// without anything ever needing to be reset.
function dustMotes() {
  const count = 140
  const positions = new Float32Array(count * 3)
  const data = []
  for (let i = 0; i < count; i += 1) {
    const mote = {
      x: -3.4 + Math.random() * 6.8,
      y: 0.7 + Math.random() * 2.4,
      z: -2.8 + Math.random() * 5,
      speed: 0.012 + Math.random() * 0.035,
      phase: Math.random() * Math.PI * 2,
      sway: 0.3 + Math.random() * 0.7
    }
    data.push(mote)
    positions[i * 3] = mote.x
    positions[i * 3 + 1] = mote.y
    positions[i * 3 + 2] = mote.z
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  const texture = canvasTexture(32, 32, (ctx, w, h) => {
    const glow = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2)
    glow.addColorStop(0, 'rgba(255, 236, 200, 1)')
    glow.addColorStop(0.4, 'rgba(255, 220, 170, 0.5)')
    glow.addColorStop(1, 'rgba(255, 210, 150, 0)')
    ctx.fillStyle = glow
    ctx.fillRect(0, 0, w, h)
  })
  const points = new THREE.Points(geometry, new THREE.PointsMaterial({
    map: texture,
    color: 0xffd9a6,
    size: 0.038,
    transparent: true,
    opacity: 0.1,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    sizeAttenuation: true
  }))
  points.frustumCulled = false
  return { points, data }
}

function studyRoom() {
  const group = new THREE.Group()

  const bookcase = bookcaseModel()
  bookcase.group.position.set(4.08, -0.68, -3.42)
  group.add(bookcase.group)

  const stand = coatStandModel()
  stand.position.set(-4.3, -0.68, -2.35)
  group.add(stand)

  const map = frameModel(chennaiMapTexture(), 1.0, 0.74)
  map.position.set(-4.72, 2.62, -3.7)
  group.add(map)

  // The mark is its own mesh, not paint, so a filed place can move it.
  const mapMark = new THREE.Group()
  mapMark.position.set(0, 0, 0.05)
  const markMat = new THREE.MeshBasicMaterial({ color: 0xa33a28, transparent: true, opacity: 0.92 })
  const markRing = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.005, 8, 28), markMat)
  mapMark.add(markRing)
  for (const [mw, mh, mx, my] of [[0.011, 0.058, 0, 0], [0.058, 0.011, 0, 0]]) {
    const tick = new THREE.Mesh(new THREE.BoxGeometry(mw, mh, 0.004), markMat)
    tick.position.set(mx, my, 0.001)
    mapMark.add(tick)
  }
  map.add(mapMark)

  const portrait = frameModel(portraitTexture(), 0.58, 0.76)
  portrait.position.set(1.93, 3.32, -3.7)
  group.add(portrait)

  const clock = wallClockModel()
  clock.group.position.set(0.42, 3.28, -3.69)
  group.add(clock.group)

  // --- the flanks, so dragging the room does not find bare wall
  const rug = new THREE.Mesh(
    new THREE.PlaneGeometry(3.4, 2.6),
    new THREE.MeshStandardMaterial({ map: rugTexture(), roughness: 0.98, metalness: 0 })
  )
  rug.rotation.x = -Math.PI / 2
  rug.position.set(-6.15, -0.672, 1)
  rug.receiveShadow = true
  group.add(rug)

  const chair = armchairModel()
  chair.position.set(-6.4, -0.68, -2.05)
  chair.rotation.y = 1.15
  group.add(chair)

  const gramophone = gramophoneTableModel()
  gramophone.position.set(-7.6, -0.68, -2.7)
  gramophone.rotation.y = 0.6
  group.add(gramophone)

  const photograph = frameModel(photoTexture(), 0.54, 0.66)
  photograph.position.set(-6.65, 2.46, -3.7)
  group.add(photograph)

  const cabinet = cardCatalogueModel()
  cabinet.position.set(6.4, -0.68, -3.38)
  group.add(cabinet)

  const palm = pottedPalmModel()
  palm.position.set(7.9, -0.68, -2.9)
  group.add(palm)

  const certificate = frameModel(certificateTexture(), 0.56, 0.72)
  certificate.position.set(6.4, 2.5, -3.7)
  group.add(certificate)

  const floorLamp = floorLampModel()
  floorLamp.position.set(8.55, -0.68, -1.9)
  group.add(floorLamp)

  const motes = dustMotes()
  group.add(motes.points)

  return {
    group,
    globe: bookcase.globe,
    clock,
    motes: motes.points,
    moteData: motes.data,
    mapMark,
    catalogue: cabinet
  }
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
  watchRef,
  timekeeperOpen = false,
  sound = true,
  reduceMotion = false,
  menuInset = 0,
  scheduleEvents = []
}) {
  const canvasRef = useRef(null)
  const tooltipRef = useRef(null)
  const folioRef = useRef(null)
  const soundRef = useRef(sound)
  const alarmRinging = useTimekeeperAlarm()
  const answeredAlarm = useRef(false)
  const stateRef = useRef({
    lampOn,
    active,
    notes,
    reduceMotion,
    timekeeperOpen: Boolean(timekeeperOpen),
    ringing: alarmRinging && !timekeeperOpen
  })
  const callbacksRef = useRef({ onToggleLamp, onOpenFolio, onOpenNotes, onOpenStopwatch })
  const applyNotesRef = useRef(null)
  const applyWeatherRef = useRef(null)
  const applyPlaceRef = useRef(null)
  const scheduleEventsRef = useRef(scheduleEvents)
  const weatherRef = useRef(weather)
  const menuInsetRef = useRef(menuInset)
  const resizeRef = useRef(null)

  useEffect(() => {
    stateRef.current.lampOn = lampOn
  }, [lampOn])

  useEffect(() => {
    stateRef.current.reduceMotion = Boolean(reduceMotion)
  }, [reduceMotion])

  useEffect(() => {
    menuInsetRef.current = menuInset
    resizeRef.current?.()
  }, [menuInset])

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
    scheduleEventsRef.current = scheduleEvents
    applyPlaceRef.current?.(scheduleEvents)
  }, [scheduleEvents])

  useEffect(() => {
    folioRef.current?.(Boolean(folioOpen))
  }, [folioOpen])

  // The case opens the cover, and so does an alarm nobody has answered yet.
  // The effect below and the scene's first pose both ask this one question, so a
  // restored alarm cannot arrive shut while a live one springs.
  const coverShouldOpen = () => Boolean(timekeeperOpen) || (alarmRinging && !answeredAlarm.current)

  // The case decides the cover, with one exception: an unanswered alarm springs
  // it open and leaves it open until the case has been raised once. After that
  // the ordinary rule is back — shutting the case shuts the lid — and the watch
  // rings on behind it, which is all a shut watch has to say.
  useEffect(() => {
    const caseOpen = Boolean(timekeeperOpen)
    stateRef.current.timekeeperOpen = caseOpen
    if (!alarmRinging) answeredAlarm.current = false
    else if (caseOpen) answeredAlarm.current = true
    const wasRinging = stateRef.current.ringing
    stateRef.current.ringing = alarmRinging && !caseOpen
    // The label under the pointer was written for a watch that was ringing.
    // Once it has been answered it is a lie, and emptying the region also stops
    // a screen reader from reading it out again.
    if (wasRinging && !stateRef.current.ringing && tooltipRef.current) {
      tooltipRef.current.style.opacity = '0'
      tooltipRef.current.textContent = ''
    }
    watchRef?.current?.(coverShouldOpen())
  }, [timekeeperOpen, alarmRinging, watchRef])

  useEffect(() => {
    weatherRef.current = weather
    applyWeatherRef.current?.(weather)
  }, [weather])

  useEffect(() => {
    soundRef.current = sound
  }, [sound])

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
    // The window's head rail stands a few degrees above where the desk alone
    // would aim, so the aim is lifted to take the whole window in. The camera
    // keeps its place: it looks up rather than backing away, which would shrink
    // the desk.
    const aim = target.clone()
    camera.position.copy(basePosition)
    camera.lookAt(aim)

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

    // A corner that is only furniture still has to read: a low warm light on
    // the coat stand and the map, following the lamp like the rest of the room.
    const cornerFill = new THREE.PointLight(0xffcf9a, 5.2, 7.5, 1.3)
    cornerFill.position.set(-5.45, 1.5, -0.9)
    scene.add(cornerFill)

    // the same for the right-hand wall, where the catalogue and the palm stand
    const sideFill = new THREE.PointLight(0xffcf9a, 3.8, 8, 1.4)
    sideFill.position.set(6.5, 1.8, -1.3)
    scene.add(sideFill)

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

    // The view through the glass: sky, stars, sun, moon, cloud and the stadium,
    // built as one diorama so nothing up there can cross the stands.
    const initialDate = new Date()
    const initialHour = initialDate.getHours() + initialDate.getMinutes() / 60
    const initialLat = Number.isFinite(weather?.latitude) ? weather.latitude : 51.5
    const initialLon = Number.isFinite(weather?.longitude) ? weather.longitude : -0.13
    const view = buildWindowView({
      hour: initialHour,
      kind: weather?.kind || 'cloud',
      season: seasonFor(initialDate, initialLat),
      daylight: daylightAt(initialHour, sunTimes(initialDate, initialLat, initialLon))
    })
    scene.add(view.group)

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
    let watchOpenAt = -Infinity
    let watchCloseAt = -Infinity
    let watchOpened = false
    let nextRingAt = 0
    let lidOpenFrom = 0
    let lidCloseFrom = Math.PI
    let folioOpening = false
    folioRef.current = (open) => { folioTarget = open ? 1 : 0 }

    // The case and the watch are one mechanism: raising either springs the
    // cover off its catch, and putting the case away latches it shut again.
    if (watchRef) watchRef.current = (open) => {
      if (open) {
        if (watchOpened) return
        watchOpened = true
        lidOpenFrom = Number.isFinite(lid.rotation.x) ? lid.rotation.x : 0
        watchOpenAt = performance.now() * 0.001
        pocketSnap(soundRef.current)
      } else {
        if (!watchOpened) return
        watchOpened = false
        lidCloseFrom = lid.rotation.x
        watchCloseAt = performance.now() * 0.001
        pocketLatch(soundRef.current)
      }
    }

    // ------------------------------------------------------- pocket watch
    // The same watch the timekeeper panel displays, laid face up on the table
    // with its chain coiled beside it. Tapping it lifts the case and turns the
    // dial toward you, then the timekeeper opens.
    const {
      group: watch,
      gears,
      hourHand,
      minuteHand,
      secondGroup,
      glint,
      glintMat,
      lid
    } = createPocketWatch()
    watch.position.set(1.62, TABLE_Y, 1.02)
    watch.rotation.y = -0.45
    scene.add(watch)

    // The case effect above runs before this scene exists, so a cover that is
    // already up when the room arrives — an alarm that finished while the desk
    // was shut, or a case left standing — has to start there. There is no
    // spring to hear and no transition left to wait for.
    if (coverShouldOpen()) {
      watchOpened = true
      // finite on purpose: the settle below multiplies a decay by a sine, and
      // an infinite age would hand NaN to the cover's rotation
      watchOpenAt = -10
      lid.rotation.x = Math.PI
    }

    // a cool glint light where the viewer sits, so the silver case reads
    const watchFill = new THREE.PointLight(0xd9e4ff, 1.1, 3.4, 1.6)
    watchFill.position.set(1.25, 2.4, 2.3)
    scene.add(watchFill)

    // The cover carries its own warm light while the alarm rings, so a lid that
    // springs open in a dark room still reads from across it. It rides with the
    // watch, so the glow hops with the rattle.
    const alarmLight = new THREE.PointLight(0xffb877, 0, 1, 2)
    alarmLight.position.set(0, 0.26, 0.06)
    watch.add(alarmLight)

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

    // ------------------------------------------------------------- the study
    // The bookcase, the coat stand, the framed papers, the wall clock and the
    // dust are built last so the desk's own objects keep their place in front.
    const study = studyRoom()
    scene.add(study.group)

    // ----------------------------------------------------------- interactives
    const interactive = []
    const register = (root, action, label) => {
      root.userData.action = action
      root.userData.label = label
      root.userData.hovered = false
      interactive.push(root)
    }
    // The mark on the case map follows the soonest filed place, and stays on
    // Chepauk when nothing is filed.
    const placeMapMark = (list) => {
      const spot = nextFiledPlace(list)
      study.mapMark.position.set((spot.u - 0.5) * 1.0, (0.5 - spot.v) * 0.74, 0.05)
    }
    placeMapMark(scheduleEventsRef.current)
    applyPlaceRef.current = placeMapMark

    register(lamp, 'lamp', 'Lamp — switch the light')
    register(folio, 'folio', 'Open the casebook')
    register(study.catalogue, 'catalogue', 'Card catalogue — open the casebook')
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
    let yawLimit = 0.5
    const turnBy = (delta) => {
      yawTarget = THREE.MathUtils.clamp(yawTarget + delta, -yawLimit, yawLimit)
    }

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
        turnBy(delta * 0.0045)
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
        } else if (root.userData.action === 'watch' && stateRef.current.ringing) {
          label = 'Silence the alarm'
        }
        setTooltip(label, event.clientX, event.clientY)
      } else {
        setTooltip('', 0, 0)
      }
    }

    const onPointerDown = (event) => {
      if (!stateRef.current.active && !stateRef.current.timekeeperOpen) return
      dragging = true
      dragDistance = 0
      lastPointerX = event.clientX
      renderer.domElement.style.cursor = 'grabbing'
    }

    const onPointerUp = (event) => {
      const live = stateRef.current.active
      if (!live && !stateRef.current.timekeeperOpen) return
      const wasDragging = dragging
      dragging = false
      renderer.domElement.style.cursor = hoveredRoot ? 'pointer' : 'grab'
      if (!wasDragging || dragDistance > 7) return
      const root = pick(event)
      if (!root) return
      const action = root.userData.action
      const callbacks = callbacksRef.current
      // With the timekeeper up, the watch still answers a tap and puts it away.
      if (!live) {
        if (action === 'watch') callbacks.onOpenStopwatch?.()
        return
      }
      if (action === 'lamp') callbacks.onToggleLamp?.()
      else if (action === 'catalogue') callbacks.onOpenFolio?.()
      else if (action === 'folio') {
        // Let the leather covers swing out first, then hand over to the paper.
        // Reduced motion has no swing to wait for, so the paper comes at once.
        if (stateRef.current.reduceMotion) {
          callbacks.onOpenFolio?.()
        } else if (folioMix < 0.35 && !folioOpening) {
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
        // A tap on a ringing watch is the answer to it: the alarm clears where
        // it lies and the cover latches, without the case being raised.
        if (stateRef.current.ringing) {
          timekeeper.resetTimer()
          return
        }
        if (watchOpened) callbacks.onOpenStopwatch?.()
        else {
          watchRef?.current?.(true)
          callbacks.onOpenStopwatch?.()
        }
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

    // Arrow keys turn the room and Home faces the desk again, so the look
    // around does not need a mouse. Keys typed into a field are left alone.
    const onKeyDown = (event) => {
      if (!stateRef.current.active) return
      if (event.ctrlKey || event.metaKey || event.altKey) return
      const target = event.target
      const tag = String(target?.tagName || '').toLowerCase()
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) return
      const turn = { ArrowLeft: -0.125, ArrowRight: 0.125, Home: 0, 0: 0 }[event.key]
      if (turn === undefined) return
      turnBy(turn)
      event.preventDefault()
    }

    renderer.domElement.style.cursor = 'grab'
    window.addEventListener('keydown', onKeyDown)
    renderer.domElement.addEventListener('pointermove', onPointerMove)
    renderer.domElement.addEventListener('pointerdown', onPointerDown)
    renderer.domElement.addEventListener('pointerup', onPointerUp)
    renderer.domElement.addEventListener('pointerleave', onPointerLeave)

    // ------------------------------------------------------------- resizing
    // The menu bar sits on top of the canvas, so the room is framed for the
    // strip below it: the view offset lifts the frame's top to the bar's lower
    // edge, and the bar covers the overscan above it instead of the window and
    // the moon. The offset also keeps the strip's own scale rather than
    // stretching the room over the taller canvas.
    const applyCamera = () => {
      const width = Math.max(1, Math.round(window.innerWidth))
      const height = Math.max(1, Math.round(window.innerHeight))
      const inset = Math.min(Math.max(0, Math.round(menuInsetRef.current)), Math.floor(height * 0.4))
      const stage = Math.max(1, height - inset)
      const aspect = width / stage
      const portrait = aspect < 0.95
      const fit = THREE.MathUtils.clamp(1.5 / aspect, 1, 1.55)
      basePosition.copy(target).add(CAMERA_OFFSET.clone().multiplyScalar(fit))
      camera.fov = portrait ? 60 : 46
      yawLimit = portrait ? 0.72 : 0.5
      turnBy(0)
      // Both views lift the aim to take in the window head. The narrow view
      // lifts harder: its frame runs further down the desk's front, and without
      // it the floor below the desk is the lower third of the window.
      aim.copy(target)
      aim.y += Math.tan(portrait ? 0.13 : 0.085) * CAMERA_OFFSET.length() * fit
      camera.setViewOffset(width, stage, 0, -inset, width, height)
      renderer.setSize(width, height)
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.8))
      camera.position.copy(basePosition)
      camera.lookAt(aim)
    }
    applyCamera()
    resizeRef.current = applyCamera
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
        view.repaint(hour, kind, season, daylight)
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
      cornerFill.intensity = 2 + 7.4 * lampMix
      sideFill.intensity = 0.7 + 3.6 * lampMix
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
      view.sunDisc.position.set(
        -3.6 + (sunPos.arc - 0.5) * 1.6,
        1.75 + sunPos.height * 1.3,
        -7.74
      )
      // Sunny means the sun itself is on the glass; cloud, rain and storm hide
      // it behind the weather, and it is gone once it is below the horizon.
      // The disc fades over its first fifth of brightness: a threshold made it
      // pop in and out at the edges of the day.
      const sunShown = daylight > 0.01 ? sunPos.height * clearness : 0
      view.sun.position.copy(view.sunDisc.position)
      // The core follows the same figure, softened: a hazy sun through cloud, a
      // bright one in clear air, almost nothing in a storm. Cloud lifts it a
      // little, or it vanishes into a grey sky instead of showing through.
      view.sunDisc.material.opacity = Math.min(1, sunShown * 1.8)
      view.sun.material.opacity = sunShown * 0.8
      view.sun.scale.setScalar(1.9 + 1 * clearness)
      // The night is the moon's day: sunset to sunrise, wrapped past midnight.
      const nightLength = Math.max(0.5, 24 - (today.sunset - today.sunrise))
      const nightHour = hour >= today.sunset ? hour : hour + 24
      const moonPos = sunPlacement(nightHour, {
        sunrise: today.sunset, sunset: today.sunset + nightLength, polar: null
      })
      // The night window comes from the app's clock, but the weather place can
      // keep another timezone's day: that reading put the arc at 1.47 and the
      // disc beyond the pane. It is kept on the glass whatever the window says,
      // and it rides above the skyline, never half behind the city.
      const moonArc = THREE.MathUtils.clamp(moonPos.arc, 0.16, 0.84)
      view.moon.position.set(
        -3.6 + (moonArc - 0.5) * 1.4,
        2.6 + Math.min(1, moonPos.height) * 0.65,
        -7.73
      )
      // Weather dims the moon without ever hiding it: even a storm leaves the
      // disc readable through the cloud, and a stray daytime reading (the app's
      // clock) does not fade it out of the window entirely.
      view.moon.material.opacity =
        (0.6 + 0.4 * (1 - daylight)) * (0.75 + 0.25 * clearness)
      view.stars.material.opacity = Math.pow(1 - daylight, 2) * (kind === 'sun' ? 1 : kind === 'cloud' ? 0.3 : 0.06) * 0.9

      // clouds thicken and thin with the weather
      const cloudTarget = { sun: 0.1, cloud: 0.72, rain: 0.86, snow: 0.7, storm: 1 }[kind] ?? 0.6
      const cloudTint = 0.42 + daylight * 0.52
      for (const cloud of view.clouds) {
        cloud.material.opacity += (cloudTarget * (0.5 + daylight * 0.5) - cloud.material.opacity) * Math.min(1, dt * 1.6)
        cloud.material.color.setScalar(cloudTint)
        if (!still) {
          cloud.position.x += dt * cloud.userData.speed
          if (cloud.position.x > 1.8) cloud.position.x = cloud.userData.reset
        }
      }

      // the floodlights come up as the light goes
      const nightness = 1 - daylight
      for (const lampMat of view.lampMats) lampMat.emissiveIntensity = 0.18 + nightness * 1.9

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
      // the brass clock on the wall keeps the same hour as the watch
      study.clock.minutePivot.rotation.z = -(minutes / 60) * Math.PI * 2
      study.clock.hourPivot.rotation.z = -(hours / 12) * Math.PI * 2

      // The cover is a mechanism, not a tween. Opening: the bow is pressed, the
      // catch lets go and the spring throws the cover back past the hinge in
      // one hard beat, then it rocks down onto the felt. Shutting: it falls
      // under its own weight, the latch takes it, and it shivers once. Both
      // start from wherever the cover actually is, so a change of mind mid-way
      // is a change of direction rather than a jump.
      if (still) {
        lid.rotation.x = watchOpened ? Math.PI : 0
      } else if (watchOpened) {
        const trip = Math.max(0, elapsed - watchOpenAt - 0.05)
        const thrown = Math.min(trip / 0.18, 1)
        // the spring comes off its stop hard, which is what a sprung cover does
        const open = 1 - Math.pow(1 - thrown, 4)
        const rockAge = Math.max(0, trip - 0.18)
        // it overshoots onto the felt, fetches up against the case, and settles
        const rock = Math.exp(-rockAge * 9) * Math.sin(rockAge * 22) * 0.03
        lid.rotation.x = lidOpenFrom + (Math.PI - lidOpenFrom) * (open + rock * open)
      } else {
        const fall = Math.min(Math.max(0, elapsed - watchCloseAt) / 0.2, 1)
        const shut = Math.pow(fall, 1.7)
        // clamped: before the watch is ever touched the age is unbounded, and
        // an infinite settle would multiply zero decay by a NaN sine
        const settle = Math.min(Math.max(0, elapsed - watchCloseAt - 0.2), 3)
        const shiver = Math.exp(-settle * 14) * Math.sin(settle * 38) * 0.03
        lid.rotation.x = lidCloseFrom * Math.max(0, (1 - shut) + shiver * fall)
      }
      // the dial catches the lamplight as the cover clears it
      glintMat.opacity = 0.14 * (lid.rotation.x / Math.PI)
      glint.rotation.z = 0.35 + (lid.rotation.x / Math.PI) * 0.5
      for (const gear of gears) gear.rotation.z += dt * gear.userData.speed

      // A finished timer rings the watch where it lies: the rattle of the
      // hammer, a buzz off the felt and a rock on its edge, for as long as the
      // alarm stands. The case shows the alarm itself when it is up, so the
      // ringing is the shut room's. Reduced motion keeps the sound and drops
      // the shake.
      const ringing = stateRef.current.ringing
      if (ringing && elapsed >= nextRingAt) {
        pocketRing(soundRef.current)
        nextRingAt = elapsed + 0.3
      } else if (!ringing) {
        nextRingAt = 0
      }
      const buzz = ringing && !still ? Math.sin(elapsed * 35) : 0
      watch.position.y = TABLE_Y + Math.abs(buzz) * 0.012
      watch.rotation.z = buzz * 0.02
      const darkness = 1 - Math.max(daylight, lampMix)
      alarmLight.intensity = ringing ? 1.2 + 2.2 * darkness : 0

      // the weather needle settles onto the new reading
      needleAngle += (needleTarget - needleAngle) * Math.min(1, dt * 5)
      needlePivot.rotation.z = -(needleAngle * Math.PI) / 180

      // The study, quietly: the globe keeps turning, the dust hangs in the
      // lamp, and neither moves when the desk has been asked to keep still.
      study.motes.material.opacity = 0.03 + 0.17 * lampMix
      if (!still) {
        study.globe.rotation.y += dt * 0.055
        const motePositions = study.motes.geometry.attributes.position.array
        for (let i = 0; i < study.moteData.length; i += 1) {
          const mote = study.moteData[i]
          mote.y += mote.speed * dt
          mote.x += Math.sin(elapsed * mote.sway + mote.phase) * dt * 0.012
          if (mote.y > 3.1) {
            mote.y = 0.7
            mote.x = -3.2 + Math.random() * 6.4
            mote.z = -2.6 + Math.random() * 4.6
          }
          motePositions[i * 3] = mote.x
          motePositions[i * 3 + 1] = mote.y
          motePositions[i * 3 + 2] = mote.z
        }
        study.motes.geometry.attributes.position.needsUpdate = true
      }

      // the trifold: shut on the table, unfolding into the open spread. With
      // reduced motion it is simply already there, the way the page folio
      // cuts instead of animating.
      folioMix = still ? folioTarget : folioMix + (folioTarget - folioMix) * Math.min(1, dt * 2.6)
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
      camera.lookAt(aim)

      renderer.render(scene, camera)
    }
    raf = requestAnimationFrame(animate)

    return () => {
      cancelAnimationFrame(raf)
      resizeRef.current = null
      window.removeEventListener('resize', applyCamera)
      window.removeEventListener('keydown', onKeyDown)
      renderer.domElement.removeEventListener('pointermove', onPointerMove)
      renderer.domElement.removeEventListener('pointerdown', onPointerDown)
      renderer.domElement.removeEventListener('pointerup', onPointerUp)
      renderer.domElement.removeEventListener('pointerleave', onPointerLeave)
      applyNotesRef.current = null
      applyWeatherRef.current = null
      applyPlaceRef.current = null
      folioRef.current = null
      if (watchRef) watchRef.current = null
      window.clearTimeout(folioTimer)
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
