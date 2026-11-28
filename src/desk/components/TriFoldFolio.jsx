// TriFoldFolio — an interactive, reversible 3D leather & parchment folio that
// wraps the desk's three main sections (Task Manager, Calendar, Timetable).
//
// Open, the folio reads exactly like the old desktop spread: three sheets on
// the desk. A brass clasp on the left edge (or the small corner trigger) folds
// the right wing in first, lays the left cover over it, and finally tilts the
// whole thing into a resting 3/4 leather-bound CASEBOOK.
//
// The wrapped components are treated as opaque children — no internal state,
// data fetching, handlers, or logic inside them is touched.

import { animate, motion, useMotionValue, useTransform } from 'motion/react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { folioClose, folioOpen } from '../sound.js'

const FOLD_EASE = [0.25, 0.9, 0.3, 1]
const TILT_EASE = [0.22, 1, 0.36, 1]

const FOLD_DURATION = 1.45
const TILT_DURATION = 0.95

// The two wings rest at exactly +/-180deg so their planes stay parallel. At
// 178/-177 the planes cross by 5deg, the boards interpenetrate, and the back
// board paints through the front cover in visible stripes.
const CLOSED = {
  leftY: 180,
  leftZ: 14,
  rightY: -180,
  rightZ: 6,
  rootX: 18,
  rootY: -6,
  rootZ: -14,
  scale: 0.95
}

const OPEN = {
  leftY: 0,
  leftZ: 2,
  rightY: 0,
  rightZ: 2,
  rootX: 0,
  rootY: 0,
  rootZ: 0,
  scale: 1
}

function reducedMotion() {
  return typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}

export default function TriFoldFolio({
  leftContent,
  centerContent,
  rightContent,
  title = 'CASEBOOK',
  open,
  onOpenChange,
  sound = true
}) {
  const controlled = typeof open === 'boolean'
  const [isOpen, setIsOpen] = useState(controlled ? open : false)
  // Start the motion values on the pose we are actually showing. Mounting with
  // `open` and the shut pose for one frame made the leather cover flash over
  // the three sections.
  const initialPose = (controlled ? open : false) ? OPEN : CLOSED

  useEffect(() => {
    if (controlled) setIsOpen(open)
  }, [controlled, open])
  const [isClosing, setIsClosing] = useState(false)

  const running = useRef([])
  const firstMount = useRef(true)

  // A leaf's plane: ease it toward the reader, then swing it about its spine.
  // The order matters — translateZ is in the parent's frame, so both folded
  // wings stay in front of the centre panel instead of sinking behind it.
  // Start closed so the reader opens the folio themselves.
  const leftY = useMotionValue(initialPose.leftY)
  const leftZ = useMotionValue(initialPose.leftZ)
  const rightY = useMotionValue(initialPose.rightY)
  const rightZ = useMotionValue(initialPose.rightZ)

  // The whole folio: flat while reading, tipped into a 3/4 book angle when shut.
  const rootX = useMotionValue(initialPose.rootX)
  const rootY = useMotionValue(initialPose.rootY)
  const rootZ = useMotionValue(initialPose.rootZ)
  const rootScale = useMotionValue(initialPose.scale)

  const leftTransform = useTransform(
    [leftY, leftZ],
    ([y, z]) => `translateZ(${z}px) rotateY(${y}deg)`
  )
  const rightTransform = useTransform(
    [rightY, rightZ],
    ([y, z]) => `translateZ(${z}px) rotateY(${y}deg)`
  )
  const rootTransform = useTransform(
    [rootX, rootY, rootZ, rootScale],
    ([x, y, z, s]) => `rotateX(${x}deg) rotateY(${y}deg) rotateZ(${z}deg) scale(${s})`
  )

  // Dynamic lighting: the crease shadows deepen as each wing swings past 90°
  // and lift back to nothing as the folio opens flat again.
  const leftShadow = useTransform(leftY, [0, 90, 180], [0, 0.55, 0.92])
  const rightShadow = useTransform(rightY, [0, -90, -180], [0, 0.55, 0.92])

  const stopAll = useCallback(() => {
    running.current.forEach((animation) => animation.stop())
    running.current = []
  }, [])

  const run = useCallback((open) => {
    stopAll()
    const push = (value, to, options) => {
      running.current.push(animate(value, to, options))
    }

    if (open) {
      // Opening: the book flattens first, then the left cover lifts, then the
      // right wing follows it open.
      const tilt = { duration: TILT_DURATION, ease: TILT_EASE, delay: 0 }
      push(rootX, OPEN.rootX, tilt)
      push(rootY, OPEN.rootY, tilt)
      push(rootZ, OPEN.rootZ, tilt)
      push(rootScale, OPEN.scale, tilt)

      const left = { duration: FOLD_DURATION, ease: FOLD_EASE, delay: 0.15 }
      push(leftY, OPEN.leftY, left)
      push(leftZ, OPEN.leftZ, left)

      const right = { duration: FOLD_DURATION, ease: FOLD_EASE, delay: 0.41 }
      push(rightY, OPEN.rightY, right)
      push(rightZ, OPEN.rightZ, right)
    } else {
      // Closing: the right wing folds in first, the left cover comes over it,
      // and only then does the closed book settle into its 3/4 angle.
      const right = { duration: FOLD_DURATION, ease: FOLD_EASE, delay: 0 }
      push(rightY, CLOSED.rightY, right)
      push(rightZ, CLOSED.rightZ, right)

      const left = { duration: FOLD_DURATION, ease: FOLD_EASE, delay: 0.26 }
      push(leftY, CLOSED.leftY, left)
      push(leftZ, CLOSED.leftZ, left)

      const tilt = { duration: TILT_DURATION, ease: TILT_EASE, delay: 1.1 }
      push(rootX, CLOSED.rootX, tilt)
      push(rootY, CLOSED.rootY, tilt)
      push(rootZ, CLOSED.rootZ, tilt)
      push(rootScale, CLOSED.scale, tilt)
    }
  }, [stopAll])

  useEffect(() => {
    if (firstMount.current) {
      firstMount.current = false
      const target = isOpen ? OPEN : CLOSED
      leftY.set(target.leftY)
      leftZ.set(target.leftZ)
      rightY.set(target.rightY)
      rightZ.set(target.rightZ)
      rootX.set(target.rootX)
      rootY.set(target.rootY)
      rootZ.set(target.rootZ)
      rootScale.set(target.scale)
      setIsClosing(false)
      // The paper is handed over already open: the cover still lands.
      if (isOpen) folioOpen(sound)
      return undefined
    }

    if (isOpen) folioOpen(sound)
    else folioClose(sound)

    if (reducedMotion()) {
      stopAll()
      const target = isOpen ? OPEN : CLOSED
      leftY.set(target.leftY)
      leftZ.set(target.leftZ)
      rightY.set(target.rightY)
      rightZ.set(target.rightZ)
      rootX.set(target.rootX)
      rootY.set(target.rootY)
      rootZ.set(target.rootZ)
      rootScale.set(target.scale)
      setIsClosing(false)
      return undefined
    }

    setIsClosing(!isOpen)
    run(isOpen)

    const settled = isOpen ? 0.41 + FOLD_DURATION : 1.1 + TILT_DURATION
    const timer = window.setTimeout(() => setIsClosing(false), settled * 1000 + 120)
    return () => window.clearTimeout(timer)
  }, [isOpen, run, stopAll, leftY, leftZ, rightY, rightZ, rootX, rootY, rootZ, rootScale])

  useEffect(() => stopAll, [stopAll])

  useEffect(() => {
    onOpenChange?.(isOpen)
  }, [isOpen, onOpenChange])

  const toggle = useCallback(() => setIsOpen((value) => !value), [])
  const close = useCallback(() => setIsOpen(false), [])

  return (
    <div className={'folio-viewport' + (isOpen ? ' is-open' : ' is-closed')}>
      <motion.div
        className={
          'folio-root' +
          (isOpen ? ' is-open' : ' is-closed') +
          (isClosing ? ' is-closing' : '')
        }
        style={{ transform: rootTransform }}
      >
        {/* ========================================================= LEFT COVER */}
        {/* Hinged at its right edge. Front: parchment + leftContent + clasp.  */}
        {/* Back: the embossed leather front cover of the closed casebook.      */}
        <motion.div className="folio-leaf folio-left" style={{ transform: leftTransform }}>
          <div className="folio-face folio-front" inert={!isOpen} aria-hidden={!isOpen}>
            <div className="folio-content-wrap">{leftContent}</div>
            <span className="folio-corner folio-corner--tl" aria-hidden="true" />
            <span className="folio-corner folio-corner--tr" aria-hidden="true" />
            <span className="folio-corner folio-corner--bl" aria-hidden="true" />
            <span className="folio-corner folio-corner--br" aria-hidden="true" />

            <button
              type="button"
              className="folio-clasp"
              title="Close the casebook"
              aria-label="Close the casebook folio"
              onClick={(event) => {
                event.stopPropagation()
                toggle()
              }}
            >
              <span className="folio-clasp__strap" aria-hidden="true" />
              <span className="folio-clasp__stud" aria-hidden="true" />
            </button>
          </div>

          <div className="folio-face folio-back" aria-hidden={isOpen}>
            <span className="folio-cover-frame" aria-hidden="true" />
            <span className="folio-cover-title">{title}</span>
            <span className="folio-cover-rule" aria-hidden="true" />
            <span className="folio-specular-sheen" aria-hidden="true" />
            <span className="folio-corner folio-corner--tl" aria-hidden="true" />
            <span className="folio-corner folio-corner--tr" aria-hidden="true" />
            <span className="folio-corner folio-corner--bl" aria-hidden="true" />
            <span className="folio-corner folio-corner--br" aria-hidden="true" />
          </div>
        </motion.div>

        {/* ======================================================== CENTER PANEL */}
        {/* The stationary base of the spread, with brass corners and the two   */}
        {/* vertical spine creases that darken as the wings swing shut.          */}
        <div className="folio-panel folio-center" inert={!isOpen} aria-hidden={!isOpen}>
          <div className="folio-content-wrap">{centerContent}</div>
          <span className="folio-crease folio-crease--left" style={{ opacity: leftShadow }} aria-hidden="true" />
          <span className="folio-crease folio-crease--right" style={{ opacity: rightShadow }} aria-hidden="true" />
          <span className="folio-corner folio-corner--tl" aria-hidden="true" />
          <span className="folio-corner folio-corner--tr" aria-hidden="true" />
          <span className="folio-corner folio-corner--bl" aria-hidden="true" />
          <span className="folio-corner folio-corner--br" aria-hidden="true" />
        </div>

        {/* ========================================================== RIGHT WING */}
        {/* Hinged at its left edge. Front: parchment + rightContent + page      */}
        {/* edge. Back: the leather back board with a snap strap.               */}
        <motion.div className="folio-leaf folio-right" style={{ transform: rightTransform }}>
          <div className="folio-face folio-front" inert={!isOpen} aria-hidden={!isOpen}>
            <div className="folio-content-wrap">{rightContent}</div>
            <span className="folio-page-edge" aria-hidden="true" />
            <span className="folio-corner folio-corner--tl" aria-hidden="true" />
            <span className="folio-corner folio-corner--tr" aria-hidden="true" />
            <span className="folio-corner folio-corner--bl" aria-hidden="true" />
            <span className="folio-corner folio-corner--br" aria-hidden="true" />
          </div>

          <div className="folio-face folio-back" aria-hidden={isOpen}>
            <span className="folio-cover-frame" aria-hidden="true" />
            <span className="folio-back-strap" aria-hidden="true">
              <span className="folio-back-strap__stud" />
            </span>
            <span className="folio-corner folio-corner--tl" aria-hidden="true" />
            <span className="folio-corner folio-corner--tr" aria-hidden="true" />
            <span className="folio-corner folio-corner--bl" aria-hidden="true" />
            <span className="folio-corner folio-corner--br" aria-hidden="true" />
          </div>
        </motion.div>
      </motion.div>

      {isOpen ? (
        <button
          type="button"
          className="folio-close-trigger"
          title="Close the casebook"
          onClick={close}
        >
          Close Folio
        </button>
      ) : (
        <button
          type="button"
          className="folio-closed-trigger"
          aria-label={'Open the ' + title + ' folio'}
          title={'Open the ' + title}
          onClick={() => setIsOpen(true)}
        />
      )}
    </div>
  )
}