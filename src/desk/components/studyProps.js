// The study's furniture at either end of the room: the armchair and the
// gramophone on the left, the card catalogue, the palm and the floor lamp on
// the right, with the rug and the two framed prints between them. Built from
// primitives and painted canvases, so the room still needs no assets.
//
// The flanks only come into view when the room is dragged around, so they stay
// cheap: a handful of boxes and cylinders each, and no motion of their own.
//
// To add a prop:
// 1. Write one builder that returns a Group, or an object with the parts the
//    scene has to move. Paint textures with the local canvasTexture.
// 2. Stand the group on y = 0 and face its front toward +z. The caller sets the
//    position and the rotation, and adds it to the study group.
// 3. Keep it still. A prop that moves needs its own ref in DeskScene, and the
//    frame loop is already busy with the desk.
// 4. Keep it near its neighbours. These props are behind the desk, so the drag
//    has to find them at the edge of the view, not the middle.

import * as THREE from 'three'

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

export function photoTexture() {
  return canvasTexture(320, 400, (ctx, w, h) => {
    const sky = ctx.createLinearGradient(0, 0, 0, h)
    sky.addColorStop(0, '#d9c5a3')
    sky.addColorStop(0.6, '#c1ab88')
    sky.addColorStop(1, '#a08b6b')
    ctx.fillStyle = sky
    ctx.fillRect(0, 0, w, h)

    // a wet street and the blocks along it
    ctx.fillStyle = '#4a3a29'
    ctx.fillRect(0, h * 0.62, w, h * 0.38)
    const blocks = [
      [0.0, 0.3, 0.22, 0.34],
      [0.26, 0.22, 0.18, 0.42],
      [0.48, 0.34, 0.22, 0.3],
      [0.74, 0.26, 0.26, 0.4]
    ]
    for (const [x, y, bw, bh] of blocks) {
      ctx.fillStyle = '#33261a'
      ctx.fillRect(w * x, h * y, w * bw, h * bh)
      ctx.fillStyle = 'rgba(255, 210, 150, 0.5)'
      for (let r = 0; r < 3; r += 1) {
        for (let c = 0; c < 2; c += 1) {
          if ((r + c + Math.round(x * 10)) % 3 === 0) continue
          ctx.fillRect(w * (x + 0.03 + c * 0.07), h * (y + 0.06 + r * 0.08), w * 0.025, h * 0.02)
        }
      }
    }

    // the lamp on the corner
    ctx.strokeStyle = '#241b12'
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.moveTo(w * 0.17, h * 0.98)
    ctx.lineTo(w * 0.17, h * 0.52)
    ctx.stroke()
    const glow = ctx.createRadialGradient(w * 0.17, h * 0.5, 2, w * 0.17, h * 0.5, w * 0.17)
    glow.addColorStop(0, 'rgba(255, 226, 168, 0.95)')
    glow.addColorStop(0.4, 'rgba(255, 206, 130, 0.35)')
    glow.addColorStop(1, 'rgba(255, 200, 120, 0)')
    ctx.fillStyle = glow
    ctx.fillRect(0, h * 0.3, w, h * 0.45)

    // mist off the river
    ctx.fillStyle = 'rgba(226, 214, 190, 0.22)'
    ctx.fillRect(0, h * 0.58, w, h * 0.16)

    for (let i = 0; i < 1600; i += 1) {
      ctx.fillStyle = 'rgba(80, 58, 30, ' + Math.random() * 0.05 + ')'
      ctx.fillRect(Math.random() * w, Math.random() * h, 1, 1)
    }
  })
}

export function certificateTexture() {
  return canvasTexture(384, 480, (ctx, w, h) => {
    const base = ctx.createLinearGradient(0, 0, w, h)
    base.addColorStop(0, '#f0e5cb')
    base.addColorStop(1, '#d9c8a4')
    ctx.fillStyle = base
    ctx.fillRect(0, 0, w, h)
    ctx.strokeStyle = 'rgba(96, 70, 38, 0.7)'
    ctx.lineWidth = 2
    ctx.strokeRect(16, 16, w - 32, h - 32)
    ctx.lineWidth = 1
    ctx.strokeRect(24, 24, w - 48, h - 48)

    ctx.textAlign = 'center'
    ctx.fillStyle = '#3f2e18'
    ctx.font = '600 13px "Courier New", monospace'
    ctx.fillText('CASEBOOK & CO.', w / 2, 70)
    ctx.font = '700 30px Georgia, "Times New Roman", serif'
    ctx.fillText('CERTIFICATE', w / 2, 116)
    ctx.font = '500 12px "Courier New", monospace'
    ctx.fillStyle = '#6a5535'
    ctx.fillText('OF SERVICE', w / 2, 138)

    ctx.strokeStyle = 'rgba(96, 70, 38, 0.4)'
    ctx.beginPath()
    ctx.moveTo(70, 160)
    ctx.lineTo(w - 70, 160)
    ctx.stroke()

    ctx.fillStyle = 'rgba(80, 60, 36, 0.55)'
    for (let i = 0; i < 6; i += 1) {
      ctx.fillRect(55, 186 + i * 26, w - 110 - (i % 3) * 40, 3)
    }

    ctx.font = 'italic 15px Georgia, serif'
    ctx.fillStyle = '#5a4529'
    ctx.fillText('for services rendered', w / 2, 372)
    ctx.strokeStyle = 'rgba(96, 70, 38, 0.5)'
    ctx.beginPath()
    ctx.moveTo(w / 2 - 60, 396)
    ctx.lineTo(w / 2 + 60, 396)
    ctx.stroke()

    ctx.beginPath()
    ctx.arc(w - 86, h - 74, 26, 0, Math.PI * 2)
    ctx.fillStyle = 'rgba(140, 44, 34, 0.7)'
    ctx.fill()
    ctx.strokeStyle = 'rgba(90, 26, 20, 0.8)'
    ctx.lineWidth = 2
    ctx.stroke()

    for (let i = 0; i < 2000; i += 1) {
      ctx.fillStyle = 'rgba(110, 82, 42, ' + Math.random() * 0.05 + ')'
      ctx.fillRect(Math.random() * w, Math.random() * h, 1, 1)
    }
  })
}

export function rugTexture() {
  return canvasTexture(512, 384, (ctx, w, h) => {
    ctx.fillStyle = '#8a4231'
    ctx.fillRect(0, 0, w, h)
    ctx.fillStyle = '#a85c42'
    ctx.fillRect(24, 24, w - 48, h - 48)
    ctx.strokeStyle = 'rgba(236, 208, 158, 0.8)'
    ctx.lineWidth = 5
    ctx.strokeRect(38, 38, w - 76, h - 76)
    ctx.lineWidth = 2
    ctx.strokeRect(54, 54, w - 108, h - 108)

    ctx.save()
    ctx.translate(w / 2, h / 2)
    ctx.strokeStyle = 'rgba(238, 210, 160, 0.62)'
    ctx.lineWidth = 3
    for (let i = 0; i < 4; i += 1) {
      ctx.rotate(Math.PI / 2)
      ctx.beginPath()
      ctx.moveTo(0, -86)
      ctx.quadraticCurveTo(46, -46, 0, 0)
      ctx.stroke()
    }
    ctx.beginPath()
    ctx.arc(0, 0, 22, 0, Math.PI * 2)
    ctx.stroke()
    ctx.restore()

    ctx.fillStyle = 'rgba(238, 208, 152, 0.68)'
    for (let x = 70; x < w - 60; x += 46) {
      ctx.save()
      ctx.translate(x, 46)
      ctx.rotate(Math.PI / 4)
      ctx.fillRect(-5, -5, 10, 10)
      ctx.restore()
      ctx.save()
      ctx.translate(x, h - 46)
      ctx.rotate(Math.PI / 4)
      ctx.fillRect(-5, -5, 10, 10)
      ctx.restore()
    }

    for (let i = 0; i < 5000; i += 1) {
      ctx.fillStyle = 'rgba(20, 8, 4, ' + Math.random() * 0.06 + ')'
      ctx.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 2, 1)
    }
  })
}

export function armchairModel() {
  const group = new THREE.Group()
  const leather = new THREE.MeshStandardMaterial({ color: 0x7a4b2c, roughness: 0.58, metalness: 0.04 })
  const leatherDark = new THREE.MeshStandardMaterial({ color: 0x5b3520, roughness: 0.64 })
  const wood = new THREE.MeshStandardMaterial({ color: 0x2c1b10, roughness: 0.7 })

  for (const x of [-0.34, 0.34]) {
    for (const z of [-0.32, 0.32]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.055, 0.28, 10), wood)
      leg.position.set(x, 0.14, z)
      group.add(leg)
    }
  }

  const base = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.26, 0.8), leatherDark)
  base.position.y = 0.38
  base.castShadow = true
  base.receiveShadow = true
  group.add(base)

  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.16, 0.66), leather)
  seat.position.set(0, 0.55, 0.02)
  seat.castShadow = true
  group.add(seat)

  const back = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.82, 0.16), leather)
  back.position.set(0, 0.78, -0.35)
  back.rotation.x = -0.1
  back.castShadow = true
  group.add(back)

  for (const x of [-0.2, 0.2]) {
    const cushion = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.34, 0.1), leatherDark)
    cushion.position.set(x, 0.74, -0.24)
    cushion.rotation.x = -0.12
    group.add(cushion)
  }

  for (const side of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.34, 0.72), leather)
    arm.position.set(side * 0.46, 0.62, 0.02)
    arm.castShadow = true
    group.add(arm)
    const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.72, 14), leatherDark)
    roll.rotation.x = Math.PI / 2
    roll.position.set(side * 0.46, 0.8, 0.02)
    group.add(roll)
  }

  for (const x of [-0.18, 0.18]) {
    const button = new THREE.Mesh(new THREE.SphereGeometry(0.012, 8, 6), leatherDark)
    button.position.set(x, 0.85, -0.265)
    group.add(button)
  }

  return group
}

export function gramophoneTableModel() {
  const group = new THREE.Group()
  const wood = new THREE.MeshStandardMaterial({ color: 0x2e1d12, roughness: 0.66, metalness: 0.06 })
  const brass = new THREE.MeshStandardMaterial({
    color: 0xb8914d, roughness: 0.3, metalness: 0.9, side: THREE.DoubleSide
  })
  const dark = new THREE.MeshStandardMaterial({ color: 0x120d09, roughness: 0.9 })

  const top = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.4, 0.05, 28), wood)
  top.position.y = 0.76
  top.castShadow = true
  top.receiveShadow = true
  group.add(top)
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 0.7, 12), wood)
  stem.position.y = 0.4
  group.add(stem)
  for (let i = 0; i < 3; i += 1) {
    const angle = (i / 3) * Math.PI * 2
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.04, 0.4), wood)
    foot.position.set(Math.sin(angle) * 0.17, 0.03, Math.cos(angle) * 0.17)
    foot.rotation.y = angle
    group.add(foot)
  }

  const box = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.2, 0.32), wood)
  box.position.set(0, 0.885, -0.02)
  box.castShadow = true
  group.add(box)
  const lid = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.03, 0.32), dark)
  lid.position.set(0, 0.995, -0.02)
  group.add(lid)

  const platter = new THREE.Mesh(
    new THREE.CylinderGeometry(0.13, 0.13, 0.012, 24),
    new THREE.MeshStandardMaterial({ color: 0x3a3630, roughness: 0.5, metalness: 0.5 })
  )
  platter.position.set(0.02, 1.005, 0.02)
  group.add(platter)
  const record = new THREE.Mesh(
    new THREE.CylinderGeometry(0.125, 0.125, 0.004, 24),
    new THREE.MeshStandardMaterial({ color: 0x0d0d10, roughness: 0.35, metalness: 0.2 })
  )
  record.position.set(0.02, 1.012, 0.02)
  group.add(record)

  // the horn, leaning out over the room
  const hornGroup = new THREE.Group()
  hornGroup.position.set(0.02, 1.0, 0.03)
  hornGroup.rotation.x = 0.5
  const horn = new THREE.Mesh(new THREE.ConeGeometry(0.19, 0.44, 24, 1, true), brass)
  horn.rotation.x = Math.PI
  horn.position.y = 0.25
  hornGroup.add(horn)
  const hornStem = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.24, 10), brass)
  hornStem.position.y = 0.11
  hornGroup.add(hornStem)
  group.add(hornGroup)

  return group
}

export function cardCatalogueModel() {
  const group = new THREE.Group()
  const wood = new THREE.MeshStandardMaterial({ color: 0x33200f, roughness: 0.68, metalness: 0.06 })
  const drawerMat = new THREE.MeshStandardMaterial({ color: 0x452c16, roughness: 0.72 })
  const brass = new THREE.MeshStandardMaterial({ color: 0xb08a45, roughness: 0.34, metalness: 0.9 })
  const W = 1.4
  const H = 1.7
  const D = 0.54

  const body = new THREE.Mesh(new THREE.BoxGeometry(W, H, D), wood)
  body.position.y = H / 2 + 0.1
  body.castShadow = true
  body.receiveShadow = true
  group.add(body)

  const plinth = new THREE.Mesh(new THREE.BoxGeometry(W + 0.08, 0.12, D + 0.06), wood)
  plinth.position.y = 0.06
  group.add(plinth)
  const cap = new THREE.Mesh(new THREE.BoxGeometry(W + 0.1, 0.06, D + 0.08), wood)
  cap.position.y = H + 0.13
  cap.castShadow = true
  group.add(cap)

  const cols = 3
  const rows = 4
  const dw = (W - 0.2) / cols
  const dh = (H - 0.22) / rows
  const front = D / 2 + 0.005
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const x = -W / 2 + 0.1 + dw * (c + 0.5)
      const y = 0.1 + 0.11 + dh * (rows - 1 - r + 0.5)
      const drawer = new THREE.Mesh(new THREE.BoxGeometry(dw - 0.035, dh - 0.035, 0.03), drawerMat)
      drawer.position.set(x, y, front)
      group.add(drawer)
      const plate = new THREE.Mesh(new THREE.BoxGeometry(dw * 0.52, 0.045, 0.008), brass)
      plate.position.set(x, y + dh * 0.18, front + 0.02)
      group.add(plate)
      const handle = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.007, 8, 16), brass)
      handle.rotation.x = Math.PI / 2
      handle.position.set(x, y - dh * 0.18, front + 0.025)
      group.add(handle)
    }
  }

  // on top: the files that would not fit, and the bell
  for (let i = 0; i < 2; i += 1) {
    const file = new THREE.Mesh(
      new THREE.BoxGeometry(0.32 - i * 0.02, 0.07, 0.24),
      new THREE.MeshStandardMaterial({ color: i ? 0xb59a6c : 0xc9b184, roughness: 0.9 })
    )
    file.position.set(-0.34, H + 0.18 + i * 0.075, 0.02)
    file.rotation.y = i ? 0.12 : -0.04
    file.castShadow = true
    group.add(file)
  }
  const bell = new THREE.Mesh(
    new THREE.SphereGeometry(0.055, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2),
    brass
  )
  bell.position.set(0.34, H + 0.3, 0.04)
  group.add(bell)
  const bellFoot = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.062, 0.012, 18), brass)
  bellFoot.position.set(0.34, H + 0.3, 0.04)
  group.add(bellFoot)
  const bellKnob = new THREE.Mesh(new THREE.SphereGeometry(0.016, 10, 8), brass)
  bellKnob.position.set(0.34, H + 0.37, 0.04)
  group.add(bellKnob)

  return group
}

function palmLeafTexture() {
  return canvasTexture(128, 256, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h)
    ctx.fillStyle = '#33512f'
    ctx.beginPath()
    ctx.moveTo(w / 2, 4)
    ctx.quadraticCurveTo(w * 0.98, h * 0.45, w / 2, h - 4)
    ctx.quadraticCurveTo(w * 0.02, h * 0.45, w / 2, 4)
    ctx.fill()
    ctx.strokeStyle = 'rgba(160, 190, 130, 0.5)'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(w / 2, 12)
    ctx.lineTo(w / 2, h - 12)
    ctx.stroke()
    ctx.lineWidth = 1
    for (let i = 0; i < 8; i += 1) {
      const y = 30 + i * 26
      ctx.beginPath()
      ctx.moveTo(w / 2, y)
      ctx.lineTo(w * 0.16, y + 18)
      ctx.moveTo(w / 2, y)
      ctx.lineTo(w * 0.84, y + 18)
      ctx.stroke()
    }
  })
}

export function pottedPalmModel() {
  const group = new THREE.Group()
  const pot = new THREE.Mesh(
    new THREE.CylinderGeometry(0.24, 0.17, 0.34, 18),
    new THREE.MeshStandardMaterial({ color: 0x6b3f2a, roughness: 0.9 })
  )
  pot.position.y = 0.17
  pot.castShadow = true
  group.add(pot)
  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(0.235, 0.022, 8, 22),
    new THREE.MeshStandardMaterial({ color: 0x7b4a32, roughness: 0.85 })
  )
  rim.rotation.x = Math.PI / 2
  rim.position.y = 0.34
  group.add(rim)
  const soil = new THREE.Mesh(
    new THREE.CircleGeometry(0.21, 18),
    new THREE.MeshStandardMaterial({ color: 0x1e140c, roughness: 1 })
  )
  soil.rotation.x = -Math.PI / 2
  soil.position.y = 0.332
  group.add(soil)
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.035, 0.05, 0.7, 8),
    new THREE.MeshStandardMaterial({ color: 0x4a3520, roughness: 0.95 })
  )
  trunk.position.y = 0.66
  group.add(trunk)

  const leafMaterial = new THREE.MeshStandardMaterial({
    map: palmLeafTexture(), transparent: true, alphaTest: 0.35,
    side: THREE.DoubleSide, roughness: 0.85
  })
  for (let i = 0; i < 9; i += 1) {
    const pivot = new THREE.Group()
    pivot.position.y = 0.94 + (i % 3) * 0.09
    pivot.rotation.y = (i / 9) * Math.PI * 2 + 0.3
    pivot.rotation.z = 0.5 + (i % 4) * 0.1
    const leaf = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.62), leafMaterial)
    leaf.position.y = 0.31
    pivot.add(leaf)
    group.add(pivot)
  }

  return group
}

export function floorLampModel() {
  const group = new THREE.Group()
  const brass = new THREE.MeshStandardMaterial({ color: 0xb8914d, roughness: 0.34, metalness: 0.9 })

  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.24, 0.04, 22), brass)
  base.position.y = 0.02
  base.castShadow = true
  group.add(base)
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, 1.5, 12), brass)
  pole.position.y = 0.78
  group.add(pole)
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.014, 8, 16), brass)
  collar.rotation.x = Math.PI / 2
  collar.position.y = 1.44
  group.add(collar)

  const shade = new THREE.Mesh(
    new THREE.ConeGeometry(0.3, 0.26, 26, 1, true),
    new THREE.MeshStandardMaterial({
      color: 0xd8b882, emissive: 0xffb877, emissiveIntensity: 0.62,
      roughness: 0.75, metalness: 0.1, side: THREE.DoubleSide
    })
  )
  shade.position.y = 1.6
  group.add(shade)
  const bulb = new THREE.Mesh(
    new THREE.SphereGeometry(0.05, 12, 10),
    new THREE.MeshStandardMaterial({ color: 0xfff0cf, emissive: 0xffcf8c, emissiveIntensity: 1.4 })
  )
  bulb.position.y = 1.52
  group.add(bulb)

  return group
}
