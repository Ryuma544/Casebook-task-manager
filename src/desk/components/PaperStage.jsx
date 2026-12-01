import { useRef } from 'react'
import gsap from 'gsap'
import { useGSAP } from '@gsap/react'
import { useReduceMotion } from './ReduceMotionContext.jsx'

const ORDER = { dashboard: 0, notes: 1, settings: 2 }

// Two paper sheets are kept in the stage for the length of a transition: the
// outgoing sheet slides away while the incoming one settles with a slight
// rotation, like a page dropped back onto the desk.
export default function PaperStage({ view, previous, tick, onDone, children }) {
  const stageRef = useRef(null)
  const reduceMotion = useReduceMotion()
  const lastTick = useRef(-1)
  const direction = previous ? Math.sign(ORDER[view] - ORDER[previous]) || 1 : 1

  useGSAP(() => {
    if (lastTick.current === tick) return
    lastTick.current = tick
    const enter = stageRef.current?.querySelector('.paper-sheet--enter')
    const leave = stageRef.current?.querySelector('.paper-sheet--leave')
    if (!enter) return

    // On the very first load the sheet simply appears — no drop-in animation.
    const firstLoad = previous === null && tick === 0
    if (firstLoad || reduceMotion) {
      gsap.set(enter, { clearProps: 'all' })
      if (leave) gsap.set(leave, { clearProps: 'all' })
      onDone?.()
      return
    }

    if (!leave) {
      gsap.fromTo(enter,
        { y: 18, opacity: 0, rotate: 0.4 },
        { y: 0, opacity: 1, rotate: 0, duration: 0.9, ease: 'back.out(1.15)' }
      )
      return
    }

    const tl = gsap.timeline({ onComplete: onDone })
    tl.fromTo(enter,
      {
        x: direction * 128,
        y: 10,
        rotate: direction * 1.8,
        opacity: 0,
        scale: 0.988,
        transformOrigin: '50% 55%'
      },
      {
        x: 0,
        y: 0,
        rotate: 0,
        opacity: 1,
        scale: 1,
        duration: 0.82,
        ease: 'back.out(1.3)'
      },
      0
    )
    tl.to(leave,
      {
        x: -direction * 142,
        y: 16,
        rotate: -direction * 2.4,
        opacity: 0,
        scale: 0.986,
        duration: 0.56,
        ease: 'power2.in'
      },
      0
    )
  }, { scope: stageRef, dependencies: [view, previous, tick] })

  return (
    <div className="paper-stage" ref={stageRef}>
      {previous && (
        <div className="paper-sheet paper-sheet--leave" key={'leave-' + previous + '-' + tick} aria-hidden="true">
          {children(previous)}
        </div>
      )}
      <div className="paper-sheet paper-sheet--enter" key={'enter-' + view + '-' + tick}>
        {children(view)}
      </div>
    </div>
  )
}
