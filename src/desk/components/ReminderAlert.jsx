// The card a clicked reminder opens. A Windows toast has no buttons (Electron's
// `actions` are macOS-only), so Done and Snooze live here, on the line itself,
// instead of being unreachable from the notification.

import { useEffect, useRef } from 'react'
import gsap from 'gsap'
import { useGSAP } from '@gsap/react'
import { AlarmClock, Check } from 'lucide-react'
import { fmtShortDay, fmtTime } from '../data.js'
import { REPEAT_CHOICES, choiceFromRepeat } from '../repeat-choice.js'
import { useReduceMotion } from './ReduceMotionContext.jsx'

export default function ReminderAlert({ task, hour12 = false, onDone, onSnooze, onRepeat, onClose }) {
  const cardRef = useRef(null)
  const reduceMotion = useReduceMotion()
  useGSAP(() => {
    if (reduceMotion) return
    gsap.fromTo(cardRef.current, { y: 16, opacity: 0 }, { y: 0, opacity: 1, duration: 0.34, ease: 'power2.out' })
  }, { scope: cardRef })

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape') onClose?.()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  if (!task) return null

  return (
    <aside
      className="reminder-alert"
      role="dialog"
      aria-label={'Reminder: ' + task.title}
      ref={cardRef}
    >
      <div className="reminder-alert__head">
        <AlarmClock size={10} strokeWidth={1.7} aria-hidden="true" />
        <span>FELL DUE {fmtShortDay(task.dueAt)} · {fmtTime(task.dueAt, hour12)}</span>
        <button type="button" className="reminder-alert__close" aria-label="Dismiss reminder" onClick={onClose}>
          ×
        </button>
      </div>
      <p className="reminder-alert__title">{task.title}</p>
      <div className="reminder-alert__actions">
        <button type="button" className="reminder-alert__done" onClick={() => onDone?.(task.id)}>
          <Check size={8} strokeWidth={2.6} aria-hidden="true" /> Done
        </button>
        <button type="button" onClick={() => onSnooze?.(task.id, 15)}>15 min</button>
        <button type="button" onClick={() => onSnooze?.(task.id, 60)}>1 hour</button>
        <button type="button" onClick={() => onSnooze?.(task.id, 'tomorrow')}>Tomorrow</button>
      </div>
      <label className="reminder-alert__repeat">
        <span>REPEAT</span>
        <select
          value={choiceFromRepeat(task.repeat)}
          onChange={(event) => onRepeat?.(task.id, event.target.value)}
        >
          {REPEAT_CHOICES.map((option) => (
            <option key={option.value} value={option.value}>{option.label}</option>
          ))}
          {/* Only shown if the line already carries a rule the desk cannot
              express, so the select never claims it never repeats. */}
          <option value="" hidden>Custom</option>
        </select>
      </label>
    </aside>
  )
}
