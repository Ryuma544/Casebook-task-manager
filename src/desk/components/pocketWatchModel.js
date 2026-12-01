import * as THREE from 'three'

// The desk pocket watch, built once and reused: DeskScene places it on the
// table and PocketWatchPreview shows the same object inside the timekeeper
// panel. The case is modelled dial-up in its local XY plane, so the caller
// simply lays it down (rotate the case group) and adds it wherever it belongs.

const R = 0.245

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

// The enamel chapter ring is painted into a square texture, but it is mapped
// onto a three.js RingGeometry, whose UVs normalise by the outer radius. So
// the dial is drawn between 0.245 and 0.5 of the canvas: the middle is a real
// hole in the geometry, showing the movement below.
function drawPocketDial(ctx, w, h) {
  const c = w / 2
  const outer = w * 0.5
  const inner = w * 0.245
  ctx.clearRect(0, 0, w, h)

  const enamel = ctx.createRadialGradient(c * 0.86, c * 0.78, inner * 0.2, c, c, outer)
  enamel.addColorStop(0, '#fdfbf3')
  enamel.addColorStop(0.68, '#f4efdf')
  enamel.addColorStop(1, '#dcd0b4')
  ctx.beginPath()
  ctx.arc(c, c, outer, 0, Math.PI * 2)
  ctx.arc(c, c, inner, 0, Math.PI * 2, true)
  ctx.fillStyle = enamel
  ctx.fill('evenodd')

  for (let i = 0; i < 260; i += 1) {
    const angle = Math.random() * Math.PI * 2
    const radius = inner + Math.random() * (outer - inner)
    ctx.fillStyle = 'rgba(122, 100, 64, ' + Math.random() * 0.05 + ')'
    ctx.beginPath()
    ctx.arc(c + Math.cos(angle) * radius, c + Math.sin(angle) * radius, Math.random() * 2.2, 0, Math.PI * 2)
    ctx.fill()
  }

  ctx.strokeStyle = 'rgba(26, 23, 18, 0.85)'
  ctx.lineWidth = 5
  ctx.beginPath()
  ctx.arc(c, c, outer - 6, 0, Math.PI * 2)
  ctx.stroke()
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.arc(c, c, inner + 11, 0, Math.PI * 2)
  ctx.stroke()
  ctx.strokeStyle = 'rgba(70, 60, 44, 0.35)'
  ctx.lineWidth = 1.4
  ctx.beginPath()
  ctx.arc(c, c, inner + 27, 0, Math.PI * 2)
  ctx.stroke()

  for (let i = 0; i < 60; i += 1) {
    const angle = (i / 60) * Math.PI * 2
    const major = i % 5 === 0
    const innerR = outer - (major ? 36 : 22)
    const outerR = outer - 10
    ctx.beginPath()
    ctx.moveTo(c + Math.cos(angle) * innerR, c + Math.sin(angle) * innerR)
    ctx.lineTo(c + Math.cos(angle) * outerR, c + Math.sin(angle) * outerR)
    ctx.strokeStyle = major ? '#1b1813' : 'rgba(42, 36, 27, 0.55)'
    ctx.lineWidth = major ? 3.2 : 1.4
    ctx.stroke()
  }

  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = '#16130f'
  ctx.font = '600 ' + Math.round(w * 0.049) + 'px "Times New Roman", Georgia, serif'
  const numerals = ['XII', 'I', 'II', 'III', 'IIII', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI']
  numerals.forEach((label, i) => {
    const angle = (i / 12) * Math.PI * 2 - Math.PI / 2
    ctx.fillText(label, c + Math.cos(angle) * w * 0.4, c + Math.sin(angle) * w * 0.4)
  })

  ctx.fillStyle = 'rgba(52, 44, 30, 0.55)'
  ctx.font = '600 ' + Math.round(w * 0.012) + 'px Georgia, serif'
  ctx.fillText('C A S E B O O K', c, c + w * 0.315)
}

function gearGeometry(teeth, outer, inner, depth) {
  const shape = new THREE.Shape()
  const step = (Math.PI * 2) / teeth
  for (let i = 0; i < teeth; i += 1) {
    const a = i * step
    const points = [
      [Math.cos(a) * inner, Math.sin(a) * inner],
      [Math.cos(a + step * 0.18) * outer, Math.sin(a + step * 0.18) * outer],
      [Math.cos(a + step * 0.42) * outer, Math.sin(a + step * 0.42) * outer],
      [Math.cos(a + step * 0.6) * inner, Math.sin(a + step * 0.6) * inner]
    ]
    points.forEach(([x, y], j) => {
      if (i === 0 && j === 0) shape.moveTo(x, y)
      else shape.lineTo(x, y)
    })
  }
  shape.closePath()
  const hole = new THREE.Path()
  hole.absarc(0, 0, Math.max(0.002, inner * 0.3), 0, Math.PI * 2, true)
  shape.holes.push(hole)

  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth, bevelEnabled: true, bevelSize: 0.0012, bevelThickness: 0.0011, bevelSegments: 1, curveSegments: 4
  })
  geometry.translate(0, 0, -depth / 2)
  return geometry
}

// A small warm/cool equirect built from the room itself, so polished silver has
// something believable to reflect (there is no HDR environment map in the app).
export function watchEnvironment() {
  const texture = canvasTexture(512, 256, (ctx, w, h) => {
    const sky = ctx.createLinearGradient(0, 0, 0, h)
    sky.addColorStop(0, '#f0e3cc')
    sky.addColorStop(0.4, '#9d8871')
    sky.addColorStop(0.52, '#3c2f24')
    sky.addColorStop(1, '#110b07')
    ctx.fillStyle = sky
    ctx.fillRect(0, 0, w, h)

    let glow = ctx.createRadialGradient(w * 0.28, h * 0.46, 4, w * 0.28, h * 0.46, w * 0.22)
    glow.addColorStop(0, 'rgba(255, 208, 150, 0.95)')
    glow.addColorStop(1, 'rgba(255, 150, 60, 0)')
    ctx.fillStyle = glow
    ctx.fillRect(0, 0, w, h)

    glow = ctx.createRadialGradient(w * 0.76, h * 0.38, 4, w * 0.76, h * 0.38, w * 0.24)
    glow.addColorStop(0, 'rgba(158, 190, 232, 0.5)')
    glow.addColorStop(1, 'rgba(60, 90, 140, 0)')
    ctx.fillStyle = glow
    ctx.fillRect(0, 0, w, h)
  })
  texture.mapping = THREE.EquirectangularReflectionMapping
  return texture
}

// The engine-turned brass of the hunter lid: concentric turning under a fine
// sunburst, with the oval reserved for the owner's initial.
function drawCaseLid(ctx, w, h) {
  const c = w / 2
  const r = w / 2
  ctx.fillStyle = '#c9a35c'
  ctx.fillRect(0, 0, w, h)
  for (let i = 1; i < 90; i += 1) {
    ctx.beginPath()
    ctx.arc(c, c, (i / 90) * r, 0, Math.PI * 2)
    ctx.strokeStyle = i % 2 ? 'rgba(255, 236, 190, 0.13)' : 'rgba(86, 60, 20, 0.17)'
    ctx.lineWidth = r / 105
    ctx.stroke()
  }
  for (let i = 0; i < 180; i += 1) {
    const a = (i / 180) * Math.PI * 2
    ctx.beginPath()
    ctx.moveTo(c, c)
    ctx.lineTo(c + Math.cos(a) * r, c + Math.sin(a) * r)
    ctx.strokeStyle = 'rgba(255, 240, 205, 0.05)'
    ctx.lineWidth = 1
    ctx.stroke()
  }
  ctx.save()
  ctx.translate(c, c)
  ctx.beginPath()
  ctx.ellipse(0, 0, r * 0.42, r * 0.32, 0, 0, Math.PI * 2)
  ctx.strokeStyle = 'rgba(70, 48, 16, 0.5)'
  ctx.lineWidth = r * 0.012
  ctx.stroke()
  ctx.fillStyle = 'rgba(58, 38, 12, 0.5)'
  ctx.font = '600 ' + Math.round(r * 0.3) + 'px "Times New Roman", Georgia, serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText('C', 0, r * 0.02)
  ctx.restore()
  const dome = ctx.createRadialGradient(c, c, r * 0.62, c, c, r)
  dome.addColorStop(0, 'rgba(0, 0, 0, 0)')
  dome.addColorStop(1, 'rgba(42, 27, 8, 0.5)')
  ctx.fillStyle = dome
  ctx.fillRect(0, 0, w, h)
}

// `withLid: false` builds the dial without its cover, for the close-up inside
// the timekeeper, where the face is the whole point.
export function createPocketWatch({ withLid = true } = {}) {
  const watch = new THREE.Group()

  const silver = new THREE.MeshStandardMaterial({ color: 0xf1f5fa, metalness: 0.86, roughness: 0.18, envMapIntensity: 2 })
  const silverWorn = new THREE.MeshStandardMaterial({ color: 0xcdd5de, metalness: 0.84, roughness: 0.3, envMapIntensity: 1.6 })
  const steelDark = new THREE.MeshStandardMaterial({ color: 0x191c21, metalness: 0.92, roughness: 0.26, envMapIntensity: 1.1 })
  const bluedSteel = new THREE.MeshStandardMaterial({ color: 0x28395a, metalness: 0.94, roughness: 0.22, envMapIntensity: 1.3 })
  const giltBrass = new THREE.MeshStandardMaterial({ color: 0xd2a95d, metalness: 0.96, roughness: 0.24, envMapIntensity: 1.4 })
  const cavityMat = new THREE.MeshStandardMaterial({ color: 0x17110a, metalness: 0.5, roughness: 0.6 })

  const watchCase = new THREE.Group()
  watchCase.position.set(0, 0.045, 0)
  watchCase.rotation.x = -Math.PI / 2
  watch.add(watchCase)

  const caseBack = new THREE.Mesh(
    new THREE.CylinderGeometry(R * 0.97, R * 0.92, 0.052, 96),
    silverWorn
  )
  caseBack.rotation.x = Math.PI / 2
  caseBack.position.z = -0.022
  caseBack.castShadow = true
  caseBack.receiveShadow = true
  watchCase.add(caseBack)

  const ridgeCount = 96
  const ridges = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.007, 0.012, 0.052),
    silverWorn,
    ridgeCount
  )
  const ridgeDummy = new THREE.Object3D()
  for (let i = 0; i < ridgeCount; i += 1) {
    const angle = (i / ridgeCount) * Math.PI * 2
    ridgeDummy.position.set(Math.cos(angle) * R * 0.985, Math.sin(angle) * R * 0.985, 0)
    ridgeDummy.rotation.set(0, 0, angle)
    ridgeDummy.updateMatrix()
    ridges.setMatrixAt(i, ridgeDummy.matrix)
  }
  ridges.castShadow = true
  watchCase.add(ridges)

  const caseRing = new THREE.Mesh(new THREE.TorusGeometry(R * 0.985, 0.011, 10, 96), silver)
  caseRing.position.z = 0.002
  watchCase.add(caseRing)

  const bezel = new THREE.Mesh(new THREE.TorusGeometry(R * 0.93, 0.022, 18, 96), silver)
  bezel.position.z = 0.028
  bezel.castShadow = true
  watchCase.add(bezel)
  const bezelInner = new THREE.Mesh(new THREE.TorusGeometry(R * 0.855, 0.011, 12, 96), silverWorn)
  bezelInner.position.z = 0.038
  watchCase.add(bezelInner)

  for (const sign of [1, -1]) {
    const lug = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.05, 0.05), silver)
    lug.position.set(0, sign * R * 0.96, 0.004)
    lug.rotation.z = 0.18 * sign
    lug.castShadow = true
    watchCase.add(lug)
  }

  // The hunter lid, hinged opposite the pendant. Closed it covers the dial and
  // is the whole face of the watch; open it swings back over the hinge and lies
  // flat on the felt beyond the rim, which is all the room a watch on a table
  // has to open into.
  const lid = new THREE.Group()
  lid.position.set(0, -R * 0.99, 0.02)
  watchCase.add(lid)
  if (withLid) {
    const lidTexture = canvasTexture(512, 512, drawCaseLid)
    const lidMat = new THREE.MeshStandardMaterial({
      map: lidTexture, metalness: 0.9, roughness: 0.3, envMapIntensity: 1.6
    })
    const cover = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.995, R * 0.995, 0.016, 96), lidMat)
    cover.rotation.x = Math.PI / 2
    cover.position.set(0, R * 0.99, 0.06)
    cover.castShadow = true
    cover.receiveShadow = true
    lid.add(cover)

    const coverRim = new THREE.Mesh(new THREE.TorusGeometry(R * 0.995, 0.011, 10, 96), silverWorn)
    coverRim.position.set(0, R * 0.99, 0.06)
    lid.add(coverRim)

    // the knuckle of the hinge, and the lip the lid shuts onto
    const knuckle = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.11, 14), silverWorn)
    knuckle.rotation.z = Math.PI / 2
    knuckle.position.z = 0.03
    lid.add(knuckle)
  } else {
    lid.visible = false
  }

  const well = new THREE.Mesh(new THREE.CircleGeometry(R * 0.46, 56), cavityMat)
  well.position.z = -0.002
  watchCase.add(well)
  const wellWall = new THREE.Mesh(
    new THREE.CylinderGeometry(R * 0.46, R * 0.46, 0.03, 56, 1, true),
    cavityMat
  )
  wellWall.rotation.x = Math.PI / 2
  wellWall.position.z = 0.012
  watchCase.add(wellWall)

  const dialTexture = canvasTexture(1024, 1024, drawPocketDial)
  const dial = new THREE.Mesh(
    new THREE.RingGeometry(R * 0.4, R * 0.83, 128),
    new THREE.MeshStandardMaterial({ map: dialTexture, roughness: 0.42, metalness: 0.04, envMapIntensity: 0.5 })
  )
  dial.position.z = 0.026
  watchCase.add(dial)

  const gears = []
  const addGear = (teeth, outer, inner, x, y, z, speed, material = giltBrass) => {
    const mesh = new THREE.Mesh(gearGeometry(teeth, outer, inner, 0.011), material)
    mesh.position.set(x, y, z)
    mesh.userData.speed = speed
    mesh.castShadow = true
    gears.push(mesh)
    watchCase.add(mesh)
    return mesh
  }
  addGear(20, R * 0.29, R * 0.24, R * 0.06, -R * 0.05, 0.004, 0.35)
  addGear(14, R * 0.2, R * 0.155, -R * 0.15, R * 0.06, 0.002, -0.6)
  addGear(11, R * 0.145, R * 0.11, R * 0.22, R * 0.12, 0.003, 1.1)
  addGear(9, R * 0.1, R * 0.072, -R * 0.04, -R * 0.26, 0.002, -1.5)

  const balance = new THREE.Mesh(new THREE.TorusGeometry(R * 0.16, 0.006, 8, 32), bluedSteel)
  balance.position.set(-R * 0.12, R * 0.22, 0.012)
  balance.userData.speed = 3.4
  gears.push(balance)
  watchCase.add(balance)
  const balanceSpoke = new THREE.Mesh(new THREE.BoxGeometry(R * 0.3, 0.005, 0.006), bluedSteel)
  balanceSpoke.position.copy(balance.position)
  balanceSpoke.userData.speed = 3.4
  gears.push(balanceSpoke)
  watchCase.add(balanceSpoke)

  const bridge = new THREE.Mesh(new THREE.BoxGeometry(R * 0.76, 0.02, 0.012), giltBrass)
  bridge.position.set(0, 0, 0.026)
  bridge.rotation.z = -0.28
  watchCase.add(bridge)
  const bridgeFoot = new THREE.Mesh(new THREE.BoxGeometry(0.02, R * 0.4, 0.012), giltBrass)
  bridgeFoot.position.set(-R * 0.26, -R * 0.12, 0.024)
  bridgeFoot.rotation.z = 0.5
  watchCase.add(bridgeFoot)
  const jewel = new THREE.Mesh(
    new THREE.SphereGeometry(0.0095, 14, 10),
    new THREE.MeshStandardMaterial({ color: 0x9e2033, metalness: 0.3, roughness: 0.12, emissive: 0x360811, emissiveIntensity: 0.6 })
  )
  jewel.position.set(R * 0.06, -R * 0.05, 0.036)
  watchCase.add(jewel)

  const hands = new THREE.Group()
  hands.position.z = 0.04
  watchCase.add(hands)
  const extrude = { depth: 0.0035, bevelEnabled: true, bevelSize: 0.0012, bevelThickness: 0.001, bevelSegments: 1, curveSegments: 5 }

  const hourShape = new THREE.Shape()
  hourShape.moveTo(-0.008, 0)
  hourShape.lineTo(-0.011, 0.05)
  hourShape.lineTo(-0.027, 0.072)
  hourShape.lineTo(-0.017, 0.1)
  hourShape.lineTo(0, 0.115)
  hourShape.lineTo(0.017, 0.1)
  hourShape.lineTo(0.027, 0.072)
  hourShape.lineTo(0.011, 0.05)
  hourShape.lineTo(0.008, 0)
  hourShape.closePath()
  const hourHand = new THREE.Mesh(new THREE.ExtrudeGeometry(hourShape, extrude), steelDark)
  hands.add(hourHand)

  const minuteShape = new THREE.Shape()
  minuteShape.moveTo(-0.006, -0.012)
  minuteShape.lineTo(-0.007, 0.085)
  minuteShape.lineTo(-0.015, 0.125)
  minuteShape.lineTo(0, 0.165)
  minuteShape.lineTo(0.015, 0.125)
  minuteShape.lineTo(0.007, 0.085)
  minuteShape.lineTo(0.006, -0.012)
  minuteShape.closePath()
  const minuteHand = new THREE.Mesh(new THREE.ExtrudeGeometry(minuteShape, extrude), steelDark)
  hands.add(minuteHand)

  const secondGroup = new THREE.Group()
  const secondShaft = new THREE.Mesh(new THREE.BoxGeometry(0.0045, 0.2, 0.0028), bluedSteel)
  secondShaft.position.y = 0.062
  const secondRing = new THREE.Mesh(new THREE.TorusGeometry(0.013, 0.0028, 6, 20), bluedSteel)
  secondRing.position.y = 0.1
  const secondWeight = new THREE.Mesh(new THREE.CircleGeometry(0.012, 16), bluedSteel)
  secondWeight.position.y = -0.032
  secondGroup.add(secondShaft, secondRing, secondWeight)
  hands.add(secondGroup)

  const boss = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.02, 0.012, 20), bluedSteel)
  boss.rotation.x = Math.PI / 2
  boss.position.z = 0.047
  watchCase.add(boss)
  const bossJewel = new THREE.Mesh(
    new THREE.SphereGeometry(0.007, 12, 8),
    new THREE.MeshStandardMaterial({ color: 0x9e2033, roughness: 0.15, metalness: 0.3, emissive: 0x2c060d, emissiveIntensity: 0.5 })
  )
  bossJewel.position.z = 0.056
  watchCase.add(bossJewel)

  const crystal = new THREE.Mesh(
    new THREE.SphereGeometry(R * 0.855, 64, 20, 0, Math.PI * 2, 0, Math.PI * 0.1),
    new THREE.MeshPhysicalMaterial({
      color: 0xffffff, metalness: 0, roughness: 0.03, transparent: true, opacity: 0.13,
      clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 2.2, depthWrite: false, side: THREE.DoubleSide
    })
  )
  crystal.rotation.x = Math.PI / 2
  crystal.position.z = 0.048
  watchCase.add(crystal)

  const glintTexture = canvasTexture(256, 256, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h)
    const sweep = ctx.createLinearGradient(0, h, w, 0)
    sweep.addColorStop(0.3, 'rgba(255, 255, 255, 0)')
    sweep.addColorStop(0.44, 'rgba(255, 252, 240, 0.9)')
    sweep.addColorStop(0.5, 'rgba(255, 255, 255, 0.5)')
    sweep.addColorStop(0.58, 'rgba(255, 255, 255, 0)')
    ctx.fillStyle = sweep
    ctx.fillRect(0, 0, w, h)
    const glow = ctx.createRadialGradient(w * 0.34, h * 0.68, 2, w * 0.34, h * 0.68, w * 0.2)
    glow.addColorStop(0, 'rgba(255, 255, 255, 0.9)')
    glow.addColorStop(1, 'rgba(255, 255, 255, 0)')
    ctx.fillStyle = glow
    ctx.fillRect(0, 0, w, h)
  })
  const glintMat = new THREE.MeshBasicMaterial({
    map: glintTexture, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false
  })
  const glint = new THREE.Mesh(new THREE.PlaneGeometry(R * 1.6, R * 1.6), glintMat)
  glint.position.z = 0.085
  glint.rotation.z = 0.35
  watchCase.add(glint)

  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.023, 0.028, 20), silverWorn)
  stem.position.set(0, R + 0.006, 0)
  watchCase.add(stem)
  const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.033, 0.04, 0.036, 16), steelDark)
  crown.position.set(0, R + 0.035, 0)
  crown.castShadow = true
  watchCase.add(crown)
  for (let i = 0; i < 16; i += 1) {
    const angle = (i / 16) * Math.PI * 2
    const knurl = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.026, 0.008), steelDark)
    knurl.position.set(Math.cos(angle) * 0.037, R + 0.035, Math.sin(angle) * 0.037)
    knurl.rotation.y = -angle
    watchCase.add(knurl)
  }
  const crownCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.024, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55),
    silver
  )
  crownCap.position.set(0, R + 0.053, 0)
  watchCase.add(crownCap)
  const bow = new THREE.Mesh(new THREE.TorusGeometry(0.052, 0.011, 12, 44), silver)
  bow.scale.set(1, 1.3, 1)
  bow.position.set(0, R + 0.095, 0)
  bow.castShadow = true
  watchCase.add(bow)
  const bowPin = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.026, 12), silverWorn)
  bowPin.rotation.x = Math.PI / 2
  bowPin.position.set(0, R + 0.062, 0)
  watchCase.add(bowPin)

  // The chain, coiled on the table around the case
  const chainCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.04, 0.018, -0.33),
    new THREE.Vector3(0.2, 0.018, -0.31),
    new THREE.Vector3(0.34, 0.018, -0.19),
    new THREE.Vector3(0.37, 0.018, -0.02),
    new THREE.Vector3(0.3, 0.018, 0.15),
    new THREE.Vector3(0.16, 0.018, 0.24),
    new THREE.Vector3(0.05, 0.018, 0.34),
    new THREE.Vector3(0.18, 0.018, 0.42),
    new THREE.Vector3(0.34, 0.018, 0.4)
  ])
  const linkGeometry = new THREE.TorusGeometry(0.0135, 0.0038, 8, 22)
  const linkMaterial = new THREE.MeshStandardMaterial({ color: 0xbcc3cb, metalness: 0.97, roughness: 0.26, envMapIntensity: 1.4 })
  const chainLinks = 28
  const upVec = new THREE.Vector3(0, 1, 0)
  const chainNormal = new THREE.Vector3()
  const chainTangent = new THREE.Vector3()
  for (let i = 0; i < chainLinks; i += 1) {
    const t = i / (chainLinks - 1)
    const point = chainCurve.getPoint(t)
    chainTangent.copy(chainCurve.getTangent(t)).normalize()
    chainNormal.crossVectors(chainTangent, upVec).normalize()
    if (chainNormal.lengthSq() < 0.01) chainNormal.set(1, 0, 0)
    if (i % 2 === 1) chainNormal.crossVectors(chainTangent, chainNormal).normalize()
    const link = new THREE.Mesh(linkGeometry, linkMaterial)
    link.position.copy(point)
    link.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), chainNormal)
    link.scale.set(1.45, 1, 1)
    link.castShadow = true
    watch.add(link)
  }

  return { group: watch, caseGroup: watchCase, gears, hourHand, minuteHand, secondGroup, glint, glintMat, lid }
}
