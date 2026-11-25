import { useEffect, useRef, useState } from 'react'
import gsap from 'gsap'
import { useGSAP } from '@gsap/react'
import { X } from 'lucide-react'
import { beep, tick } from '../sound.js'
import PocketWatchPreview from './PocketWatchPreview.jsx'

const MAX_HUNDREDTHS = 99 * 60 * 100 + 59 * 100 + 99
const MAX_TIMER_MS = (99 * 3600 + 59 * 60 + 59) * 1000
const MINUTE = 60 * 1000
const DEFAULT_TIMER = 5 * MINUTE

const PRESETS = [
  { label: '1 min', ms: 1 * MINUTE },
  { label: '3 min', ms: 3 * MINUTE },
  { label: '5 min', ms: 5 * MINUTE },
  { label: '10 min', ms: 10 * MINUTE },
  { label: '15 min', ms: 15 * MINUTE },
  { label: '25 min', ms: 25 * MINUTE }
]

function formatElapsed(ms) {
  const hundredths = Math.min(Math.floor(ms / 10), MAX_HUNDREDTHS)
  const minutes = Math.floor(hundredths / 6000)
  const seconds = Math.floor(hundredths / 100) % 60
  const fraction = hundredths % 100
  return (
    String(minutes).padStart(2, '0') + ':' +
    String(seconds).padStart(2, '0') + '.' +
    String(fraction).padStart(2, '0')
  )
}

// A countdown rounds up, so a five minute timer reads 05:00 the moment it
// starts and only shows 00:00 when it has actually run out.
function formatCountdown(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = total % 60
  const mm = String(minutes).padStart(2, '0')
  const ss = String(seconds).padStart(2, '0')
  return hours > 0 ? hours + ':' + mm + ':' + ss : mm + ':' + ss
}

function prefersReducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export default function Stopwatch({ sound = true }) {
  // The stopwatch counts up; the timer counts down. They keep their own time
  // and can run together, so a timer can ring while the watch is running.
  const [swRunning, setSwRunning] = useState(false)
  const [swElapsed, setSwElapsed] = useState(0)
  const swRef = useRef(0)

  const [remaining, setRemaining] = useState(DEFAULT_TIMER)
  const [timerTotal, setTimerTotal] = useState(DEFAULT_TIMER)
  const [timerRunning, setTimerRunning] = useState(false)
  const [timerDone, setTimerDone] = useState(false)
  const timerEndRef = useRef(0)

  const [panelOpen, setPanelOpen] = useState(false)
  const [mode, setMode] = useState('stopwatch')

  const wrapRef = useRef(null)
  const readoutRef = useRef(null)
  const panelRef = useRef(null)
  const { contextSafe } = useGSAP({ scope: wrapRef })

  useEffect(() => {
    if (!swRunning) return undefined
    const startedAt = performance.now() - swRef.current
    const timer = window.setInterval(() => {
      swRef.current = Math.min(performance.now() - startedAt, MAX_HUNDREDTHS * 10)
      setSwElapsed(swRef.current)
    }, 40)
    return () => window.clearInterval(timer)
  }, [swRunning])

  useEffect(() => {
    if (!timerRunning) return undefined
    let handle = 0
    const tick = () => {
      const left = Math.max(0, timerEndRef.current - performance.now())
      setRemaining(left)
      if (left <= 0) {
        setTimerRunning(false)
        setTimerDone(true)
        beep(sound)
        window.setTimeout(() => beep(sound), 760)
        // A beep is inaudible when the window is hidden in the tray, so the
        // countdown also raises an OS notification.
        window.taskBridge?.notify?.({
          title: 'Timer finished',
          body: 'The countdown on the desk has run out.'
        })
        return
      }
      handle = window.setTimeout(tick, 120)
    }
    tick()
    return () => window.clearTimeout(handle)
  }, [timerRunning, sound])

  // The movement ticks once a second while either face is counting.
  useEffect(() => {
    if (!(swRunning || timerRunning) || !sound) return undefined
    let beat = 0
    const timer = window.setInterval(() => {
      tick(true, beat % 2 === 1)
      beat += 1
    }, 1000)
    return () => window.clearInterval(timer)
  }, [swRunning, timerRunning, sound])

  // Escape and a click elsewhere both close the timekeeper note.
  useEffect(() => {
    if (!panelOpen) return undefined
    const onKey = (event) => {
      if (event.key === 'Escape') setPanelOpen(false)
    }
    const onDown = (event) => {
      if (panelRef.current?.contains(event.target)) return
      if (readoutRef.current?.contains(event.target)) return
      setPanelOpen(false)
    }
    window.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onDown)
    return () => {
      window.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onDown)
    }
  }, [panelOpen])

  const toggleStopwatch = contextSafe(() => {
    setSwRunning((value) => !value)
    if (prefersReducedMotion()) return
    gsap.fromTo(wrapRef.current, { scale: 0.965, y: 1 }, {
      scale: 1, y: 0, duration: 0.55, ease: 'elastic.out(1, 0.45)', transformOrigin: '50% 88%'
    })
  })

  const resetStopwatch = contextSafe(() => {
    setSwRunning(false)
    swRef.current = 0
    setSwElapsed(0)
    if (prefersReducedMotion()) return
    gsap.fromTo(readoutRef.current, { opacity: 0.25, y: 2 }, {
      opacity: 1, y: 0, duration: 0.5, ease: 'power2.out'
    })
  })

  const startTimer = () => {
    const left = remaining > 0 ? remaining : timerTotal
    if (left <= 0) return
    timerEndRef.current = performance.now() + left
    setRemaining(left)
    setTimerDone(false)
    setTimerRunning(true)
  }

  const pauseTimer = () => {
    setRemaining(Math.max(0, timerEndRef.current - performance.now()))
    setTimerRunning(false)
  }

  const toggleTimer = () => {
    if (timerRunning) pauseTimer()
    else startTimer()
  }

  const resetTimer = () => {
    setTimerRunning(false)
    setTimerDone(false)
    setRemaining(timerTotal)
    timerEndRef.current = 0
  }

  const usePreset = (ms) => {
    setTimerRunning(false)
    setTimerDone(false)
    setTimerTotal(ms)
    setRemaining(ms)
    timerEndRef.current = 0
  }

  // One minute either way, never shorter than a minute and never past the
  // watch's ninety-nine hour face.
  const shiftTimer = (delta) => {
    const base = timerRunning ? Math.max(0, timerEndRef.current - performance.now()) : remaining
    const next = Math.min(MAX_TIMER_MS, Math.max(MINUTE, base + delta))
    setTimerRunning(false)
    setTimerDone(false)
    setTimerTotal(next)
    setRemaining(next)
    timerEndRef.current = 0
  }

  const timerActive = timerRunning || timerDone
  const showingTimer = mode === 'timer' || timerActive
  const display = showingTimer ? formatCountdown(remaining) : formatElapsed(swElapsed)
  const angle = showingTimer
    ? (timerTotal > 0 ? (remaining / timerTotal) * 360 : 0)
    : ((swElapsed / 1000) % 60) * 6
  const running = swRunning || timerRunning

  const primary = showingTimer ? toggleTimer : toggleStopwatch
  const primaryLabel = showingTimer
    ? (timerRunning ? 'Pause the timer' : 'Start the timer')
    : (swRunning ? 'Pause the stopwatch' : 'Start the stopwatch')

  const openPanel = (nextMode) => {
    setMode(nextMode)
    setPanelOpen(true)
  }

  return (
    <div
      className={'pocket-watch-wrap' + (running ? ' is-running' : '') + (timerDone ? ' is-alarm' : '')}
      ref={wrapRef}
    >
      <div className="pocket-watch__stage">
        <button
          type="button"
          className="pocket-watch"
          onClick={primary}
          aria-label={`Pocket timekeeper, ${display}. ${primaryLabel}.`}
          title={`${display} · ${primaryLabel}`}
        >
        <PocketWatchPreview angle={angle} running={running} />
        </button>

        <button
          type="button"
          className="pocket-watch__reset"
          onClick={showingTimer ? resetTimer : resetStopwatch}
          aria-label={showingTimer ? 'Reset the timer' : 'Reset the stopwatch'}
          title={showingTimer ? 'Reset to the set length' : 'Reset to zero'}
        />
      </div>

      <button
        type="button"
        className="pocket-watch__time"
        ref={readoutRef}
        onClick={() => openPanel(showingTimer ? 'timer' : 'stopwatch')}
        aria-expanded={panelOpen}
        aria-label={display + '. Open the timekeeper.'}
        title="Open the timekeeper"
      >
        {display}
      </button>

      <div className="timekeeper-plate" aria-label="Timekeeper readouts">
        <button
          type="button"
          className={'timekeeper-plate__row' + (swRunning || swElapsed > 0 ? ' is-on' : '')}
          onClick={() => openPanel('stopwatch')}
          aria-label={'Stopwatch ' + formatElapsed(swElapsed) + '. Open the stopwatch.'}
          title="Open the stopwatch"
        >
          <span className="timekeeper-plate__label">STOPWATCH</span>
          <span className="timekeeper-plate__value">{formatElapsed(swElapsed)}</span>
        </button>
        <button
          type="button"
          className={'timekeeper-plate__row' + (timerRunning || timerDone ? ' is-on' : '')}
          onClick={() => openPanel('timer')}
          aria-label={'Timer ' + formatCountdown(remaining) + '. Open the timer.'}
          title="Open the timer"
        >
          <span className="timekeeper-plate__label">TIMER</span>
          <span className="timekeeper-plate__value">{formatCountdown(remaining)}</span>
        </button>
      </div>

      <span className="visually-hidden" role="status" aria-live="polite">
        {timerDone ? 'The timer has finished.' : ''}
      </span>

      {panelOpen && (
        <div className="timekeeper" ref={panelRef} role="dialog" aria-label="Timekeeper">
          <div className="timekeeper__head">
            <div className="timekeeper__tabs" role="tablist" aria-label="Timekeeper mode">
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'stopwatch'}
                className={'timekeeper__tab' + (mode === 'stopwatch' ? ' is-active' : '')}
                onClick={() => setMode('stopwatch')}
              >
                STOPWATCH
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'timer'}
                className={'timekeeper__tab' + (mode === 'timer' ? ' is-active' : '')}
                onClick={() => setMode('timer')}
              >
                TIMER
              </button>
            </div>
            <button
              type="button"
              className="timekeeper__close"
              onClick={() => setPanelOpen(false)}
              aria-label="Close the timekeeper"
            >
              <X size={12} aria-hidden="true" />
            </button>
          </div>

          {mode === 'stopwatch' ? (
            <div className="timekeeper__body">
              <p className="timekeeper__readout" role="timer" aria-live="off">{formatElapsed(swElapsed)}</p>
              <div className="timekeeper__actions">
                <button type="button" className="timekeeper__btn timekeeper__btn--main" onClick={toggleStopwatch}>
                  {swRunning ? 'Pause' : swElapsed > 0 ? 'Resume' : 'Start'}
                </button>
                <button type="button" className="timekeeper__btn" onClick={resetStopwatch}>Reset</button>
              </div>
              <p className="timekeeper__hint">Counts up · hundredths of a second</p>
            </div>
          ) : (
            <div className="timekeeper__body">
              <p className={'timekeeper__readout' + (timerDone ? ' is-done' : '')} role="timer" aria-live="off">
                {formatCountdown(remaining)}
              </p>
              {timerDone && <p className="timekeeper__done">TIME&rsquo;S UP</p>}
              <div className="timekeeper__presets" role="group" aria-label="Timer presets">
                {PRESETS.map((preset) => (
                  <button
                    type="button"
                    key={preset.label}
                    className={'timekeeper__preset' + (timerTotal === preset.ms && !timerRunning ? ' is-on' : '')}
                    onClick={() => usePreset(preset.ms)}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
              <div className="timekeeper__actions">
                <button
                  type="button"
                  className="timekeeper__btn timekeeper__btn--step"
                  onClick={() => shiftTimer(-MINUTE)}
                  aria-label="One minute less"
                  title="One minute less"
                >
                  −1
                </button>
                <button type="button" className="timekeeper__btn timekeeper__btn--main" onClick={toggleTimer}>
                  {timerRunning ? 'Pause' : timerDone ? 'Again' : remaining > 0 && remaining < timerTotal ? 'Resume' : 'Start'}
                </button>
                <button
                  type="button"
                  className="timekeeper__btn timekeeper__btn--step"
                  onClick={() => shiftTimer(MINUTE)}
                  aria-label="One minute more"
                  title="One minute more"
                >
                  +1
                </button>
              </div>
              <div className="timekeeper__actions timekeeper__actions--minor">
                <button type="button" className="timekeeper__btn" onClick={resetTimer}>Reset</button>
              </div>
              <p className="timekeeper__hint">Presets set the length · ±1 minute adjusts it</p>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
