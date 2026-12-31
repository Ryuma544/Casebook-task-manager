import * as THREE from 'three'
import cskLogoUrl from '../assets/csk-logo.svg'
import whistlePoduUrl from '../assets/whistle-podu.webp'

// ============================================================================
// The view through the window.
//
// Everything past the glass is built here as one diorama: the sky, its stars,
// sun, moon and cloud, and the Chepauk stadium across the road. Keeping it in
// one place makes the layers explicit — the sky is drawn first and writes no
// depth (so it can never paint over the stands), the stars and sun ride just in
// front of it but still behind the stadium, and the stadium is the only thing
// near enough to hide them. Nothing on the far side of the glass sits in front
// of anything else, which is what used to cut the night horizon across the bowl.
// ============================================================================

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

// A season's own cast on the daytime sky, so the window reads differently in
// June and December even on a clear day.
export const SEASON_TINT = {
  spring: '#a8c39a',
  summer: '#e6c88f',
  autumn: '#c48b4a',
  winter: '#8fa3b8'
}

const clamp01 = (value) => THREE.MathUtils.clamp(value, 0, 1)

// `daylight` is the real figure for the reader's place and date, computed from
// the sun's own times: the canvas must shade dawn and dusk by that, not by a
// fixed pair of hours.
// The two colours the sky is painted from. `bottom` is the horizon, which is
// also what everything standing outside fades toward: the bowl and the street
// have to share the sky's own haze or they read as cut-outs pasted on it.
export function skyColours(hour, kind, season, daylight) {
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
  const light = clamp01(Number.isFinite(daylight) ? daylight : 0.5)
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
  return { top, bottom }
}

export function drawSky(ctx, w, h, hour, kind, season, daylight) {
  const { top, bottom } = skyColours(hour, kind, season, daylight)

  const gradient = ctx.createLinearGradient(0, 0, 0, h)
  gradient.addColorStop(0, '#' + top.getHexString())
  gradient.addColorStop(0.7, '#' + bottom.getHexString())
  gradient.addColorStop(1, '#' + bottom.clone().lerp(top, 0.3).getHexString())
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, w, h)

  const haze = ctx.createLinearGradient(0, h * 0.6, 0, h)
  haze.addColorStop(0, 'rgba(255, 246, 226, 0)')
  const hazeLight = clamp01(Number.isFinite(daylight) ? daylight : 0.5)
  haze.addColorStop(1, 'rgba(255, 240, 214, ' + (0.05 + hazeLight * 0.14) + ')')
  ctx.fillStyle = haze
  ctx.fillRect(0, 0, w, h)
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

// Rows of seats instead of a flat slab: at this distance a plain dark band read
// as a gap between the tiers and the wall rather than as a stand full of people.
function seatRowsTexture() {
  return canvasTexture(512, 256, (ctx, w, h) => {
    ctx.fillStyle = '#26384c'
    ctx.fillRect(0, 0, w, h)
    const rows = 9
    const rowH = h / rows
    for (let r = 0; r < rows; r += 1) {
      const y = r * rowH
      ctx.fillStyle = 'rgba(0, 0, 0, 0.34)'
      ctx.fillRect(0, y, w, rowH * 0.32)
      for (let c = 0; c < 32; c += 1) {
        const x = c * (w / 32) + 1.5
        const seatW = w / 32 - 3
        const gold = (c * 7 + r * 5) % 13 === 0
        if (gold) {
          ctx.fillStyle = 'rgba(246, 208, 74, 0.9)'
        } else {
          const shade = (c + r) % 3
          ctx.fillStyle = 'rgba(' + (66 + shade * 10) + ', ' + (104 + (r % 2) * 12) + ', ' + (140 + (c % 4) * 8) + ', 0.95)'
        }
        ctx.fillRect(x, y + rowH * 0.34, seatW, rowH * 0.42)
        ctx.fillStyle = 'rgba(255, 255, 255, 0.06)'
        ctx.fillRect(x, y + rowH * 0.34, seatW, rowH * 0.1)
      }
    }
    ctx.fillStyle = 'rgba(228, 214, 186, 0.5)'
    for (const x of [0.18, 0.52, 0.86]) ctx.fillRect(w * x, 0, 5, h)
  })
}

function lampTexture() {
  return canvasTexture(128, 96, (ctx, w, h) => {
    ctx.fillStyle = '#1b1a16'
    ctx.fillRect(0, 0, w, h)
    for (let row = 0; row < 4; row += 1) {
      for (let col = 0; col < 6; col += 1) {
        const x = 16 + col * 19
        const y = 16 + row * 19
        const bulb = ctx.createRadialGradient(x, y, 0, x, y, 8)
        bulb.addColorStop(0, 'rgba(255, 250, 226, 1)')
        bulb.addColorStop(0.5, 'rgba(255, 226, 160, 0.7)')
        bulb.addColorStop(1, 'rgba(255, 210, 130, 0)')
        ctx.fillStyle = bulb
        ctx.beginPath()
        ctx.arc(x, y, 8, 0, Math.PI * 2)
        ctx.fill()
      }
    }
  })
}

// ------------------------------------------------------------- the stadium
// M. A. Chidambaram Stadium at Chepauk, Chennai: the banks of seats climbing
// away from the boundary, the white canopy roof on its columns, the four
// floodlight towers and the yellow wall along the road carrying the two pieces
// of club art. There is no outfield: from the desk the near stand is in the way
// of every line of sight that would reach it.
function buildStadium() {
  const group = new THREE.Group()
  const OVAL = 1.28

  const seatMap = seatRowsTexture()
  seatMap.wrapS = THREE.RepeatWrapping
  seatMap.repeat.set(6, 1)
  const seatMat = new THREE.MeshStandardMaterial({
    map: seatMap, roughness: 0.86, metalness: 0.02, side: THREE.DoubleSide
  })
  const stepMat = new THREE.MeshStandardMaterial({ color: 0xbfb39c, roughness: 0.9, side: THREE.DoubleSide })
  const concreteMat = new THREE.MeshStandardMaterial({ color: 0xb2a894, roughness: 0.94 })

  // four banks of seats, each one rising from the top of the last
  const tiers = [
    [1.04, 1.26, 0.02, 0.24],
    [1.26, 1.48, 0.26, 0.26],
    [1.48, 1.68, 0.52, 0.26],
    [1.68, 1.86, 0.78, 0.26]
  ]
  for (const [inner, outer, base, rise] of tiers) {
    const bank = new THREE.Mesh(new THREE.CylinderGeometry(outer, inner, rise, 96, 1, true), seatMat)
    bank.scale.set(OVAL, 1, 1)
    bank.position.y = base + rise / 2
    group.add(bank)

    // a thin pale nosing along the top of every bank
    const nosing = new THREE.Mesh(new THREE.CylinderGeometry(outer + 0.014, outer + 0.014, 0.012, 96, 1, true), stepMat)
    nosing.scale.set(OVAL, 1, 1)
    nosing.position.y = base + rise
    group.add(nosing)
  }

  // the concourse behind the top row, and the columns that hold the roof
  const concourse = new THREE.Mesh(new THREE.CylinderGeometry(1.95, 1.86, 0.08, 96, 1, true), concreteMat)
  concourse.scale.set(OVAL, 1, 1)
  concourse.position.y = 1.08
  group.add(concourse)

  const columnMat = new THREE.MeshStandardMaterial({ color: 0xe9e4d8, roughness: 0.62 })
  for (let i = 0; i < 24; i += 1) {
    const angle = (i / 24) * Math.PI * 2
    const column = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.02, 0.26, 8), columnMat)
    column.position.set(Math.cos(angle) * 1.94 * OVAL, 1.31, Math.sin(angle) * 1.94)
    group.add(column)
  }

  // the white canopy roof: a sloped fascia, a narrow canopy and the dark soffit
  // under it. The canopy is only a rim over the top row — any wider and, from
  // the desk, the roof simply hides the banks of seats below it.
  const roofMat = new THREE.MeshStandardMaterial({
    color: 0xded8c9, roughness: 0.62, metalness: 0.04, side: THREE.DoubleSide
  })
  const fascia = new THREE.Mesh(new THREE.CylinderGeometry(2.14, 2.04, 0.22, 96, 1, true), roofMat)
  fascia.scale.set(OVAL, 1, 1)
  fascia.position.y = 1.5
  group.add(fascia)

  const canopy = new THREE.Mesh(new THREE.RingGeometry(1.88, 2.14, 96), roofMat)
  canopy.rotation.x = -Math.PI / 2
  canopy.scale.set(OVAL, 1, 1)
  canopy.position.y = 1.61
  group.add(canopy)

  const soffit = new THREE.Mesh(
    new THREE.RingGeometry(1.86, 2.04, 96),
    new THREE.MeshStandardMaterial({ color: 0x5d564a, roughness: 0.95, side: THREE.DoubleSide })
  )
  soffit.rotation.x = Math.PI / 2
  soffit.scale.set(OVAL, 1, 1)
  soffit.position.y = 1.39
  group.add(soffit)

  // the yellow wall along the road, and the club art on the arc facing us
  const facadeMat = new THREE.MeshStandardMaterial({
    color: 0xf0df4c, roughness: 0.88, metalness: 0,
    emissive: 0xf0df4c, emissiveIntensity: 0.03
  })
  const facade = new THREE.Mesh(new THREE.CylinderGeometry(1.94, 1.94, 1.06, 96, 1, true), facadeMat)
  facade.scale.set(OVAL, 1, 1)
  facade.position.y = 0.53
  group.add(facade)

  // The art alone, on a cut-out canvas: the wall's yellow shows between and
  // behind the two pieces instead of a painted rectangle sitting on it.
  const muralTexture = canvasTexture(1024, 512, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h)
  })
  const muralMat = new THREE.MeshStandardMaterial({
    map: muralTexture, roughness: 0.8, metalness: 0, transparent: true,
    // The wall is floodlit at night: the art stays legible instead of sinking
    // into the same darkness as the sky behind it.
    emissive: 0xffffff, emissiveMap: muralTexture, emissiveIntensity: 0.05
  })
  const mural = new THREE.Mesh(
    new THREE.CylinderGeometry(1.97, 1.97, 0.72, 40, 1, true, -0.62, 1.24),
    muralMat
  )
  mural.scale.set(OVAL, 1, 1)
  mural.position.y = 0.46
  group.add(mural)

  // repaint the wall whenever one of the two artworks arrives
  const muralCtx = muralTexture.image.getContext('2d')
  const art = [
    { url: cskLogoUrl, x: 48, y: 104, w: 366, h: 302 },
    { url: whistlePoduUrl, x: 560, y: 52, w: 408, h: 408 }
  ]
  const paintMural = () => {
    muralCtx.clearRect(0, 0, 1024, 512)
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
  const lampMap = lampTexture()
  const mastMat = new THREE.MeshStandardMaterial({ color: 0x8d8578, roughness: 0.85 })
  const lampMats = []
  for (const [x, z] of [[-2.42, -1.6], [2.42, -1.6], [-2.42, 1.6], [2.42, 1.6]]) {
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.04, 2.12, 8), mastMat)
    mast.position.set(x, 1.06, z)
    group.add(mast)

    const lampMat = new THREE.MeshStandardMaterial({
      map: lampMap, emissive: 0xffe9c0, emissiveMap: lampMap, emissiveIntensity: 0.2, roughness: 0.5
    })
    const panel = new THREE.Mesh(new THREE.BoxGeometry(0.31, 0.19, 0.05), lampMat)
    panel.position.set(x, 2.1, z)
    panel.lookAt(0, 1.5, 0)
    group.add(panel)
    lampMats.push(lampMat)
  }

  return { group, lampMats, muralMat, facadeMat }
}

// Window rows for the blocks behind the stand: one map for the glass, one for
// the handful of windows that are lit at night.
function cityFacadeTextures() {
  const grid = (ctx, paintWindow) => {
    for (let r = 0; r < 6; r += 1) {
      for (let c = 0; c < 5; c += 1) paintWindow(8 + c * 24, 10 + r * 20, r, c)
    }
  }
  const facade = canvasTexture(128, 128, (ctx, w, h) => {
    ctx.fillStyle = '#b9b1a2'
    ctx.fillRect(0, 0, w, h)
    grid(ctx, (x, y) => {
      ctx.fillStyle = 'rgba(52, 48, 44, 0.5)'
      ctx.fillRect(x, y, 14, 11)
    })
  })
  const lit = canvasTexture(128, 128, (ctx, w, h) => {
    ctx.fillStyle = '#000000'
    ctx.fillRect(0, 0, w, h)
    grid(ctx, (x, y, r, c) => {
      if ((r * 5 + c) % 7 > 1) return
      ctx.fillStyle = 'rgba(255, 214, 150, 0.9)'
      ctx.fillRect(x, y, 14, 11)
    })
  })
  return { facade, lit }
}

// --------------------------------------------------------- the street below
// Chepauk sits in a neighbourhood, not on a plinth in a void. The low blocks
// behind the stand, the row of shops and the trees along the road give the bowl
// something to be seen against, and their lights carry the hour with it.
function buildSurroundings() {
  const group = new THREE.Group()
  const city = new THREE.Group()
  const road = new THREE.Group()
  group.add(city, road)
  const shopWindows = []

  // The road the bowl stands on. Without it every ray that passes under the
  // near wall runs on to the sky, which is what left the stands hanging in
  // mid-air; this plane catches them a hand's width below the wall's base.
  const roadTexture = canvasTexture(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#26262a'
    ctx.fillRect(0, 0, w, h)
    for (let i = 0; i < 2400; i += 1) {
      ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255, 255, 255, 0.03)' : 'rgba(0, 0, 0, 0.12)'
      ctx.fillRect(Math.random() * w, Math.random() * h, 2 + Math.random() * 5, 2 + Math.random() * 4)
    }
  })
  roadTexture.wrapS = THREE.RepeatWrapping
  roadTexture.wrapT = THREE.RepeatWrapping
  roadTexture.repeat.set(7, 2)
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(26, 4.4),
    new THREE.MeshStandardMaterial({ map: roadTexture, color: 0x857e75, roughness: 1 })
  )
  ground.rotation.x = -Math.PI / 2
  ground.position.set(-2.8, 0.55, -6.3)
  road.add(ground)

  // a kerb, so the road and the stand's wall do not meet in one flat edge
  const kerbMat = new THREE.MeshStandardMaterial({ color: 0x716a60, roughness: 0.95 })
  const kerb = new THREE.Mesh(new THREE.BoxGeometry(26, 0.1, 0.16), kerbMat)
  kerb.position.set(-2.8, 0.6, -4.62)
  road.add(kerb)

  // The blocks behind the stands, seen over the roof. Window rows, and a few
  // of them alight after dark, are what stop them reading as grey boxes.
  const skin = cityFacadeTextures()
  const cityTones = [0x8f8577, 0x9c9284, 0x847a6d, 0xa39a8a]
  const cityMats = cityTones.map((tone) => new THREE.MeshStandardMaterial({
    map: skin.facade, color: tone, roughness: 0.94,
    emissive: 0xffcf94, emissiveMap: skin.lit, emissiveIntensity: 0
  }))
  const blocks = [
    [-6.1, -7.62, 0.75, 1.55, 0],
    [-5.25, -7.6, 0.6, 1.72, 1],
    [-4.5, -7.64, 0.7, 1.45, 2],
    [-3.6, -7.61, 0.55, 1.8, 3],
    [-2.75, -7.63, 0.8, 1.6, 1],
    [-1.9, -7.6, 0.65, 1.75, 0],
    [-1.05, -7.64, 0.7, 1.5, 2],
    [-0.2, -7.61, 0.6, 1.85, 3]
  ]
  for (const [x, z, w, top, tone] of blocks) {
    const h = top + 0.45
    const mat = cityMats[tone]
    const block = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.34), mat)
    block.position.set(x, top - h / 2, z)
    city.add(block)

    const parapet = new THREE.Mesh(new THREE.BoxGeometry(w + 0.03, 0.035, 0.38), mat)
    parapet.position.set(x, top + 0.015, z)
    city.add(parapet)
  }

  // rooftop tanks and aerials, the shape of a Chennai skyline
  const tankMat = new THREE.MeshStandardMaterial({ color: 0x6d6a63, roughness: 0.7, metalness: 0.3 })
  const aerialMat = new THREE.MeshStandardMaterial({ color: 0x3a3733, roughness: 0.8 })
  for (const [x, y, z] of [[-5.25, 1.72, -7.6], [-3.6, 1.8, -7.61], [-0.2, 1.85, -7.61]]) {
    const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.11, 10), tankMat)
    tank.position.set(x + 0.14, y + 0.08, z)
    city.add(tank)
    const aerial = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.26, 4), aerialMat)
    aerial.position.set(x - 0.14, y + 0.15, z)
    city.add(aerial)
    const cross = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.005, 0.005), aerialMat)
    cross.position.set(x - 0.14, y + 0.24, z)
    city.add(cross)
  }

  // the row of shops on the left of the road, clear of the club art
  const shopTones = [0x8a6d4f, 0x6f5c49, 0x9a7d5b]
  const awningTones = [0x8d3f36, 0x2f5c52, 0xa8763a]
  const signTones = [0xc46a3a, 0x2f6f86, 0xb99540]
  const shops = [[-5.45, 1.05, 0.62], [-4.88, 0.92, 0.6], [-4.33, 1.12, 0.62]]
  shops.forEach(([x, h, w], i) => {
    const wall = new THREE.MeshStandardMaterial({ color: shopTones[i % 3], roughness: 0.94 })
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.5), wall)
    body.position.set(x, 0.12 + h / 2, -4.55)
    road.add(body)

    const awningMat = new THREE.MeshStandardMaterial({ color: awningTones[i % 3], roughness: 0.9, side: THREE.DoubleSide })
    const awning = new THREE.Mesh(new THREE.BoxGeometry(w + 0.06, 0.02, 0.26), awningMat)
    awning.position.set(x, 0.12 + h * 0.64, -4.34)
    awning.rotation.x = 0.28
    road.add(awning)

    const winMat = new THREE.MeshStandardMaterial({
      color: 0x2a211a, emissive: 0xffb765, emissiveIntensity: 0.05, roughness: 0.6
    })
    const shopWindow = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.62, h * 0.24), winMat)
    shopWindow.position.set(x, 0.12 + h * 0.62, -4.291)
    road.add(shopWindow)
    shopWindows.push(winMat)

    const signMat = new THREE.MeshStandardMaterial({ color: signTones[i % 3], roughness: 0.8 })
    const sign = new THREE.Mesh(new THREE.BoxGeometry(w * 0.8, 0.08, 0.03), signMat)
    sign.position.set(x, 0.12 + h * 0.88, -4.28)
    road.add(sign)
  })

  // the trees along the road
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4a3a2c, roughness: 0.95 })
  const leafMats = [0x33513a, 0x2a4632, 0x3b5a41].map(
    (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.92 })
  )
  const trees = [[-5.42, 0.98, 0.19], [-5.02, 0.9, 0.16], [-2.12, 0.94, 0.15], [-1.84, 0.86, 0.12]]
  trees.forEach(([x, crownY, r], i) => {
    const trunkHeight = crownY - 0.15
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.026, trunkHeight, 6), trunkMat)
    trunk.position.set(x, 0.15 + trunkHeight / 2, -4.5)
    road.add(trunk)
    for (let k = 0; k < 3; k += 1) {
      const angle = (k / 3) * Math.PI * 2 + i
      const leaf = new THREE.Mesh(new THREE.IcosahedronGeometry(r * (0.72 + (k % 2) * 0.2), 0), leafMats[(i + k) % 3])
      leaf.position.set(
        x + Math.cos(angle) * r * 0.45,
        crownY + (k === 0 ? r * 0.35 : 0),
        -4.5 + Math.sin(angle) * r * 0.35
      )
      leaf.scale.y = 0.82
      road.add(leaf)
    }
  })

  // two street lamps, lit after dark
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x33302c, roughness: 0.7, metalness: 0.3 })
  const lampGlassMat = new THREE.MeshStandardMaterial({
    color: 0x2a241c, emissive: 0xffc98a, emissiveIntensity: 0.1, roughness: 0.4
  })
  for (const x of [-4.15, -1.98]) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.017, 1.28, 6), poleMat)
    pole.position.set(x, 0.79, -4.42)
    road.add(pole)
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.032, 10, 8), lampGlassMat)
    head.position.set(x, 1.42, -4.42)
    road.add(head)
    const hood = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.04, 10), poleMat)
    hood.position.set(x, 1.455, -4.42)
    road.add(hood)
  }

  // the wires strung over the road
  const wireMat = new THREE.LineBasicMaterial({ color: 0x1d1a17, transparent: true, opacity: 0.32, fog: false })
  for (let i = 0; i < 3; i += 1) {
    const points = []
    for (let s = 0; s <= 16; s += 1) {
      const t = s / 16
      points.push(new THREE.Vector3(
        -6 + t * 7.4,
        2.62 - i * 0.09 - Math.sin(t * Math.PI) * 0.14,
        -4.6 + i * 0.02
      ))
    }
    road.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), wireMat))
  }

  return { group, city, road, cityMats, shopWindows, lampGlassMat }
}

// ============================================================================

export function buildWindowView({ hour, kind, season, daylight }) {
  const group = new THREE.Group()

  // ---------------------------------------------------------------- the sky
  // Drawn first and without depth: whatever else is out there, the sky is
  // behind it. The plane is well past the stadium and big enough that its
  // edges never reach the opening, so there is no seam to cut across anything.
  const skyCanvas = document.createElement('canvas')
  skyCanvas.width = 512
  skyCanvas.height = 320
  const skyCtx = skyCanvas.getContext('2d')
  const skyTexture = new THREE.CanvasTexture(skyCanvas)
  skyTexture.colorSpace = THREE.SRGBColorSpace
  const sky = new THREE.Mesh(
    new THREE.PlaneGeometry(14, 9),
    new THREE.MeshBasicMaterial({ map: skyTexture, fog: false, depthWrite: false, depthTest: false })
  )
  sky.renderOrder = -1000
  sky.position.set(-2.68, 2.35, -7.8)
  group.add(sky)

  // ----------------------------------------------------------------- stars
  const starPositions = new Float32Array(260 * 3)
  for (let i = 0; i < 260; i += 1) {
    starPositions[i * 3] = -6.6 + Math.random() * 7.8
    starPositions[i * 3 + 1] = 1.2 + Math.pow(Math.random(), 0.7) * 3.2
    starPositions[i * 3 + 2] = -7.72
  }
  const starGeometry = new THREE.BufferGeometry()
  starGeometry.setAttribute('position', new THREE.BufferAttribute(starPositions, 3))
  const stars = new THREE.Points(
    starGeometry,
    new THREE.PointsMaterial({ color: 0xdbe6ff, size: 0.05, transparent: true, opacity: 0, depthWrite: false, fog: false })
  )
  group.add(stars)

  // ---------------------------------------------------------- the sun's disc
  const discTexture = canvasTexture(128, 128, (ctx, w, h) => {
    const glow = ctx.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2)
    glow.addColorStop(0, 'rgba(255,255,255,1)')
    glow.addColorStop(0.32, 'rgba(255,255,255,0.85)')
    glow.addColorStop(0.54, 'rgba(255,255,255,0.2)')
    glow.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = glow
    ctx.fillRect(0, 0, w, h)
  })
  // the disc, the halo around it and the moon are one texture at three sizes
  const disc = (color, size, x, y, extra) => {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: discTexture, color, transparent: true, opacity: 0, depthWrite: false, fog: false, ...extra
    }))
    sprite.scale.set(size, size, 1)
    sprite.position.set(x, y, -7.74)
    group.add(sprite)
    return sprite
  }
  // The moon is a moon, not a glow: the shared disc texture is soft enough
  // to read as haze, so it gets a solid core with only a thin halo round it.
  const moonTexture = canvasTexture(128, 128, (ctx, w, h) => {
    const body = ctx.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2)
    body.addColorStop(0, 'rgba(255,255,255,1)')
    body.addColorStop(0.4, 'rgba(255,255,255,0.98)')
    body.addColorStop(0.46, 'rgba(255,255,255,0.4)')
    body.addColorStop(0.56, 'rgba(255,255,255,0.14)')
    body.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = body
    ctx.fillRect(0, 0, w, h)
  })
  const sunDisc = disc(0xfff3d0, 0.7, -2.68, 2.5)
  const sun = disc(0xffd8a0, 1.9, -2.68, 2.5, { blending: THREE.AdditiveBlending })
  const moon = disc(0xe9f2ff, 1.0, -3.3, 2.55, { map: moonTexture })
  // The moon draws after the cloud sprites rather than behind them: cloud is a
  // veil over the sky, not a lid on the one thing it is hiding. Buildings are
  // opaque and nearer, so the depth test still puts the skyline in front.
  moon.renderOrder = 1

  // ---------------------------------------------------------------- clouds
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
    // Fade the sprite out at its edges: a cloud that runs to the canvas edge
    // draws its own straight border across the sky.
    ctx.globalCompositeOperation = 'destination-in'
    const edgeX = ctx.createLinearGradient(0, 0, w, 0)
    edgeX.addColorStop(0, 'rgba(0,0,0,0)')
    edgeX.addColorStop(0.34, 'rgba(0,0,0,1)')
    edgeX.addColorStop(0.66, 'rgba(0,0,0,1)')
    edgeX.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = edgeX
    ctx.fillRect(0, 0, w, h)
    const edgeY = ctx.createLinearGradient(0, 0, 0, h)
    edgeY.addColorStop(0, 'rgba(0,0,0,0)')
    edgeY.addColorStop(0.3, 'rgba(0,0,0,1)')
    edgeY.addColorStop(0.7, 'rgba(0,0,0,1)')
    edgeY.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = edgeY
    ctx.fillRect(0, 0, w, h)
    ctx.globalCompositeOperation = 'source-over'
  })
  const clouds = []
  for (let i = 0; i < 6; i += 1) {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: cloudTexture, transparent: true, opacity: 0, depthWrite: false, fog: false
    }))
    sprite.position.set(-7.4 + i * 1.55, 2.5 + Math.random() * 1.1, -7.62)
    sprite.scale.set(3.4 + Math.random() * 1.2, 1.35 + Math.random() * 0.5, 1)
    sprite.userData.speed = 0.015 + Math.random() * 0.02
    sprite.userData.reset = -8.4 - Math.random() * 1.6
    group.add(sprite)
    clouds.push(sprite)
  }

  // -------------------------------------------------------------- the bowl
  const stadium = buildStadium()
  // Sized to sit whole inside the opening: the bowl across the road, not a
  // wall of concrete filling the pane.
  stadium.group.position.set(-3.15, 0.58, -5.9)
  stadium.group.scale.setScalar(0.58)
  group.add(stadium.group)

  // the street in front and the city behind
  const surroundings = buildSurroundings()
  group.add(surroundings.group)

  // ------------------------------------------------------------- its light
  // The stadium is across the road, so the room's lamp never reaches it: the
  // sun lights it by day and the floodlights take over as the light goes. Both
  // lights sit on layer 1 with the bowl, so the room is left exactly as it was.
  for (const root of [stadium.group, surroundings.group]) {
    root.traverse((object) => {
      if (object.isMesh) object.layers.enable(1)
    })
  }

  const sunLight = new THREE.DirectionalLight(0xfff0d2, 1)
  sunLight.layers.set(1)
  sunLight.position.set(-6.4, 7.6, -2.2)
  sunLight.target.position.set(-2.68, 0.9, -5.6)
  group.add(sunLight)
  group.add(sunLight.target)

  const bowlLight = new THREE.PointLight(0xfff1cf, 0, 8, 1.5)
  bowlLight.layers.set(1)
  bowlLight.position.set(-2.68, 1.4, -5.6)
  group.add(bowlLight)

  // The room's own light is warm and dim; the bowl needs its own sky light or
  // the concrete and the white roof read brown at noon and vanish at night.
  const bowlFill = new THREE.HemisphereLight(0xdfe6f4, 0x4a4238, 0.6)
  bowlFill.layers.set(1)
  group.add(bowlFill)

  const streetLight = new THREE.PointLight(0xffb877, 0, 3.4, 1.6)
  streetLight.layers.set(1)
  streetLight.position.set(-4.55, 1.5, -4.3)
  group.add(streetLight)

  // Aerial perspective, done by hand. The room's fog is warm and would tint the
  // street brown, so the outside fades toward the sky's own horizon instead:
  // the skyline most, the bowl a little, the road in front hardly at all.
  const faded = []
  const fade = (material, amount) => {
    if (!material?.color || faded.some((entry) => entry.material === material)) return
    material.fog = false
    faded.push({ material, base: material.color.clone(), amount })
  }
  const fadeAll = (root, amount) => root.traverse((object) => {
    if (!object.isMesh) return
    const materials = Array.isArray(object.material) ? object.material : [object.material]
    for (const material of materials) {
      if (material !== stadium.muralMat) fade(material, amount)
    }
  })
  // The wall keeps its own yellow, so it alone is washed a little further. The
  // art is left out: it fades with its own light, not with the sky's haze.
  fade(stadium.facadeMat, 0.28)
  fadeAll(stadium.group, 0.26)
  fadeAll(surroundings.road, 0.16)
  fadeAll(surroundings.city, 0.62)

  // Repaint (and relight) whenever the minute, the weather or the season turns.
  const paint = (h, k, s, d) => {
    drawSky(skyCtx, skyCanvas.width, skyCanvas.height, h, k, s, d)
    skyTexture.needsUpdate = true
    const { bottom } = skyColours(h, k, s, d)
    for (const entry of faded) entry.material.color.copy(entry.base).lerp(bottom, entry.amount)
    stadium.muralMat.emissiveIntensity = 0.05 + (1 - d) * 0.5
    stadium.facadeMat.emissiveIntensity = 0.03 + (1 - d) * 0.38
    for (const material of surroundings.shopWindows) material.emissiveIntensity = 0.06 + (1 - d) * 1.35
    for (const material of surroundings.cityMats) material.emissiveIntensity = 0.02 + (1 - d) * 0.5
    surroundings.lampGlassMat.emissiveIntensity = 0.1 + (1 - d) * 1.3
    streetLight.intensity = 0.1 + (1 - d) * 1.9
    sunLight.intensity = 0.1 + d * 1.15
    bowlFill.intensity = 0.45 + d * 1.15
    sunLight.color.set('#9db6e2').lerp(new THREE.Color('#fff0d2'), THREE.MathUtils.clamp(d, 0, 1))
    bowlLight.intensity = 0.08 + (1 - d) * 2.6
  }
  paint(hour, kind, season, daylight)

  return {
    group,
    repaint: paint,
    stars,
    sunDisc,
    sun,
    moon,
    clouds,
    lampMats: stadium.lampMats
  }
}
