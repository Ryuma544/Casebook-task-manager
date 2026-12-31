import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { createPocketWatch, watchEnvironment } from './pocketWatchModel.js'

// The timekeeper panel shows the very same watch that sits on the desk, drawn
// by the same model builder and lit from a small private scene.
export default function PocketWatchPreview({ angle = 0, running = false }) {
  const canvasRef = useRef(null)
  const stateRef = useRef({ angle, running })

  useEffect(() => {
    stateRef.current = { angle, running }
  }, [angle, running])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return undefined

    let renderer
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true })
    } catch (error) {
      return undefined
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.18
    renderer.setClearColor(0x000000, 0)

    const scene = new THREE.Scene()
    const environment = watchEnvironment()
    scene.environment = environment
    scene.environmentIntensity = 0.85

    scene.add(new THREE.HemisphereLight(0xffe4bd, 0x0b0805, 0.8))
    const key = new THREE.DirectionalLight(0xfff2da, 2.6)
    key.position.set(1.6, 2.6, 2.1)
    scene.add(key)
    const rim = new THREE.DirectionalLight(0xa9c4f0, 1.6)
    rim.position.set(-1.5, 1.2, 0.6)
    scene.add(rim)
    const glow = new THREE.PointLight(0xffc98a, 5, 4, 2)
    glow.position.set(-0.9, 1.1, 1.9)
    scene.add(glow)

    // the close-up shows the dial, so the hunter lid is left off
    const parts = createPocketWatch({ withLid: false })
    parts.group.scale.setScalar(1.55)
    parts.group.rotation.y = -0.42
    scene.add(parts.group)

    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 20)
    const resize = () => {
      const width = canvas.clientWidth || 160
      const height = canvas.clientHeight || 165
      renderer.setSize(width, height, false)
      camera.aspect = width / height
      camera.updateProjectionMatrix()
    }
    resize()
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null
    observer?.observe(canvas)
    window.addEventListener('resize', resize)

    camera.position.set(0, 2.05, 0.74)
    camera.lookAt(0, 0.02, -0.01)

    // Link the watch's shaders now, while the case is still hidden, and draw
    // one frame so the first look at it has nothing left to compile.
    let disposed = false
    const warmFrame = () => { if (!disposed) renderer.render(scene, camera) }
    const warm = typeof renderer.compileAsync === 'function'
      ? renderer.compileAsync(scene, camera).then(warmFrame)
      : Promise.resolve(renderer.compile(scene, camera)).then(warmFrame)
    warm.catch(() => {})

    const now = new Date()
    const seconds = now.getSeconds() + now.getMilliseconds() / 1000
    const minutes = now.getMinutes() + seconds / 60
    const hours = (now.getHours() % 12) + minutes / 60
    parts.minuteHand.rotation.z = -(minutes / 60) * Math.PI * 2
    parts.hourHand.rotation.z = -(hours / 12) * Math.PI * 2
    parts.glintMat.opacity = 0.22

    // The readout reaches the scene a few times a second, so the hand chases
    // the reading instead of snapping to it. It sweeps the way a real one does
    // and comes to rest where the movement stopped.
    let sweep = stateRef.current.angle
    let raf = 0
    let last = performance.now()
    const animate = (time) => {
      raf = requestAnimationFrame(animate)
      const dt = Math.min((time - last) / 1000, 0.05)
      last = time
      // Hidden case: the clock still moves, but there is nothing to draw.
      if (!canvas.clientWidth) return
      const { angle, running } = stateRef.current
      const step = ((angle - sweep + 540) % 360) - 180
      sweep += step * Math.min(1, dt * 14)
      parts.secondGroup.rotation.z = -(sweep * Math.PI) / 180
      if (running) {
        // the movement only turns while the watch is counting
        for (const gear of parts.gears) gear.rotation.z += dt * (gear.userData.speed || 0.4) * 2.8
      }
      renderer.render(scene, camera)
    }
    raf = requestAnimationFrame(animate)

    return () => {
      disposed = true
      cancelAnimationFrame(raf)
      observer?.disconnect()
      window.removeEventListener('resize', resize)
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
      if (scene.environment === environment) scene.environment = null
      environment.dispose()
      renderer.dispose()
    }
  }, [])

  return <canvas ref={canvasRef} className="pocket-watch__canvas" aria-hidden="true" />
}
