import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import Stopwatch from './Stopwatch.jsx'
import { useReduceMotion } from './ReduceMotionContext.jsx'

// The poses the case moves between. The resting one is the stylesheet's own
// transform, so the element can simply sit there with no animation left on it.
const LAID_DOWN = 'rotateX(74deg) rotateY(-5deg) translate3d(0, 12px, 0) scale(0.96)'

const CLOSE_MS = 340
const EASE_IN = 'cubic-bezier(0.5, 0, 0.72, 0.42)'

// The timekeeper stands on the desk as a brass instrument: the watch raises it
// when it opens and it is laid back down when it is shut. Opening is immediate,
// so a click shows the case at once; the close is driven here rather than by CSS
// keyframes because a case reopened mid-close has to pick up from the pose it
// had reached instead of dropping flat and starting over.
export default function TimekeeperCase({ open, onClose }) {
  const [mounted, setMounted] = useState(open)
  const [closing, setClosing] = useState(false)
  const isMounted = useRef(open)
  const leaveTimer = useRef(0)
  const rootRef = useRef(null)
  const caseRef = useRef(null)
  const returnFocus = useRef(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  // A change of setting must not replay an open case; the pose effect reads
  // the latest value but only runs when the case itself asks it to.
  const reduceMotion = useReduceMotion()
  const motionOff = useRef(reduceMotion)
  motionOff.current = reduceMotion

  // Laid out, not painted: on the first raise the case is rendered by this
  // same commit, so the pose has to be set before the browser shows it or the
  // case would flash open at rest for a frame.
  useLayoutEffect(() => {
    window.clearTimeout(leaveTimer.current)
    const root = rootRef.current
    const face = caseRef.current

    if (open) {
      isMounted.current = true
      setMounted(true)
      setClosing(false)
      // A close still in flight holds its end pose with fill: both, so it has
      // to be called off or the case would open already laid down.
      root.getAnimations().forEach((animation) => animation.cancel())
      face.getAnimations().forEach((animation) => animation.cancel())
      return undefined
    }

    if (!isMounted.current) return undefined

    setClosing(true)
    // Hand focus back before the dialog is hidden, so nothing is left focused
    // inside an aria-hidden element.
    if (root.contains(document.activeElement)) returnFocus.current?.focus?.()

    const reduced = motionOff.current
    if (!reduced) {
      const rootFrom = getComputedStyle(root).opacity
      const faceFrom = getComputedStyle(face).transform
      root.getAnimations().forEach((animation) => animation.cancel())
      face.getAnimations().forEach((animation) => animation.cancel())
      root.animate(
        [{ opacity: rootFrom }, { opacity: 0 }],
        { duration: CLOSE_MS, easing: EASE_IN, fill: 'both' }
      )
      face.animate(
        [{ transform: faceFrom, opacity: 1 }, { transform: LAID_DOWN, opacity: 0 }],
        { duration: CLOSE_MS, easing: EASE_IN, fill: 'both' }
      )
    }
    leaveTimer.current = window.setTimeout(() => {
      isMounted.current = false
      setClosing(false)
      setMounted(false)
    }, reduced ? 0 : CLOSE_MS + 20)
    return () => window.clearTimeout(leaveTimer.current)
  }, [open])

  useEffect(() => () => window.clearTimeout(leaveTimer.current), [])

  // While it is up, the case takes the keyboard: focus goes into it on the way
  // in, Escape and a click on the desk put it away, and focus comes back to
  // whatever raised it.
  useEffect(() => {
    if (!open) return undefined
    returnFocus.current = document.activeElement
    const root = rootRef.current
    if (root && !root.contains(document.activeElement)) root.focus({ preventScroll: true })

    // The case is the whole conversation while it stands, so Tab keeps the
    // keyboard inside it instead of walking on to the desk behind it.
    const focusable = () => [
      ...root.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')
    ].filter((element) => !element.disabled)
    const onKey = (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        closeRef.current?.()
        return
      }
      if (event.key !== 'Tab') return
      const items = focusable()
      if (!items.length) return
      const first = items[0]
      const last = items[items.length - 1]
      const active = document.activeElement
      // Focus arrives on the dialog itself, where Tab already goes to the
      // first control; Shift+Tab from there or from the first would leave the
      // case, so it goes to the last. Tab off the last comes back round.
      if (event.shiftKey && (active === root || active === first)) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && active === last) {
        event.preventDefault()
        first.focus()
      }
    }
    const onDown = (event) => {
      const element = rootRef.current
      if (!element || element.contains(event.target)) return
      // The HUD buttons and the desk itself decide for themselves what a tap
      // means, so they are not "outside".
      if (event.target.closest?.('.room-hud, .desk-scene')) return
      closeRef.current?.()
    }
    window.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onDown)
    return () => {
      window.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onDown)
    }
  }, [open])

  // The case stays in the page while it is put away, hidden, so its watch
  // preview keeps its WebGL renderer and shaders warm: a click then only shows
  // the case, with no shader link to wait for.
  return (
    <div
      className={'room-popover' + (closing ? ' is-closing' : '')}
      hidden={!mounted}
      role="dialog"
      aria-modal="true"
      aria-label="Timekeeper"
      aria-hidden={closing ? 'true' : undefined}
      tabIndex={-1}
      ref={rootRef}
    >
      <span className="room-popover__cast" aria-hidden="true" />
      <div className="room-popover__case" ref={caseRef}>
        <div className="room-popover__head">
          <span className="room-popover__title">Timekeeper</span>
          <button
            type="button"
            className="room-popover__close"
            aria-label="Close the timekeeper"
            onClick={() => closeRef.current?.()}
          >
            ×
          </button>
        </div>
        <div className="room-popover__dial">
          <Stopwatch />
        </div>
      </div>
    </div>
  )
}
