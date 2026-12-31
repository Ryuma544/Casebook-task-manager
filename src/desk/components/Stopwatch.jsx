import { useEffect, useRef, useState } from 'react'
import gsap from 'gsap'
import { useGSAP } from '@gsap/react'
import { X } from 'lucide-react'
import {
  MINUTE,
  PRESETS,
  SNOOZE_MINUTES,
  formatCountdown,
  formatElapsed,
  useTimekeeper
} from './TimekeeperState.jsx'
import PocketWatchPreview from './PocketWatchPreview.jsx'
import { useReduceMotion } from './ReduceMotionContext.jsx'

// The widget is only the face: the clock itself lives in TimekeeperState, so
// this can be unmounted with the case and the timer still runs.
export default function Stopwatch() {
  const {
    stopwatchRunning,
    elapsed,
    remaining,
    timerTotal,
    timerRunning,
    timerDone,
    toggleStopwatch,
    resetStopwatch,
    toggleTimer,
    resetTimer,
    setPreset,
    shiftTimer,
    snoozeTimer
  } = useTimekeeper()
  const reduceMotion = useReduceMotion()

  const [panelOpen, setPanelOpen] = useState(false)
  const [mode, setMode] = useState('stopwatch')

  const wrapRef = useRef(null)
  const readoutRef = useRef(null)
  const panelRef = useRef(null)
  const { contextSafe } = useGSAP({ scope: wrapRef })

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

  // Pressing the crown settles the watch on the felt: it takes the weight,
  // gives a little, and comes back down. No bounce — a watch is not a spring.
  const pressWatch = contextSafe(() => {
    if (reduceMotion) return
    gsap.fromTo(wrapRef.current,
      { scale: 0.988, y: 1.5 },
      { scale: 1, y: 0, duration: 0.34, ease: 'power3.out', transformOrigin: '50% 88%' })
  })

  const startOrPauseWatch = () => {
    toggleStopwatch()
    pressWatch()
  }

  const clearWatch = () => {
    resetStopwatch()
    if (reduceMotion) return
    gsap.fromTo(readoutRef.current, { opacity: 0.25, y: 2 }, {
      opacity: 1, y: 0, duration: 0.5, ease: 'power2.out'
    })
  }

  const startOrPauseTimer = () => {
    toggleTimer()
    pressWatch()
  }

  // Answering the alarm: five more minutes is the first thing anyone reaches
  // for when the bell goes, so it takes the main button while the timer is up.
  const snooze = () => {
    snoozeTimer()
    pressWatch()
  }

  const timerActive = timerRunning || timerDone
  const showingTimer = mode === 'timer' || timerActive
  const display = showingTimer ? formatCountdown(remaining) : formatElapsed(elapsed)
  const angle = showingTimer
    ? (timerTotal > 0 ? (remaining / timerTotal) * 360 : 0)
    : ((elapsed / 1000) % 60) * 6
  const running = stopwatchRunning || timerRunning

  const primary = showingTimer ? startOrPauseTimer : startOrPauseWatch
  const primaryLabel = showingTimer
    ? (timerDone
        ? `Snooze ${SNOOZE_MINUTES} minutes`
        : timerRunning ? 'Pause the timer' : 'Start the timer')
    : (stopwatchRunning ? 'Pause the stopwatch' : 'Start the stopwatch')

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
          onClick={showingTimer ? resetTimer : clearWatch}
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
          className={'timekeeper-plate__row' + (stopwatchRunning || elapsed > 0 ? ' is-on' : '')}
          onClick={() => openPanel('stopwatch')}
          aria-label={'Stopwatch ' + formatElapsed(elapsed) + '. Open the stopwatch.'}
          title="Open the stopwatch"
        >
          <span className="timekeeper-plate__label">STOPWATCH</span>
          <span className="timekeeper-plate__value">{formatElapsed(elapsed)}</span>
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
              <p className="timekeeper__readout" role="timer" aria-live="off">{formatElapsed(elapsed)}</p>
              <div className="timekeeper__actions">
                <button type="button" className="timekeeper__btn timekeeper__btn--main" onClick={startOrPauseWatch}>
                  {stopwatchRunning ? 'Pause' : elapsed > 0 ? 'Resume' : 'Start'}
                </button>
                <button type="button" className="timekeeper__btn" onClick={clearWatch}>Reset</button>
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
                    onClick={() => setPreset(preset.ms)}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
              <div className="timekeeper__actions">
                {!timerDone && (
                  <button
                    type="button"
                    className="timekeeper__btn timekeeper__btn--step"
                    onClick={() => shiftTimer(-MINUTE)}
                    aria-label="One minute less"
                    title="One minute less"
                  >
                    −1
                  </button>
                )}
                <button type="button" className="timekeeper__btn timekeeper__btn--main" onClick={timerDone ? snooze : startOrPauseTimer}>
                  {timerRunning ? 'Pause' : timerDone ? `Snooze ${SNOOZE_MINUTES}` : remaining > 0 && remaining < timerTotal ? 'Resume' : 'Start'}
                </button>
                {!timerDone && (
                  <button
                    type="button"
                    className="timekeeper__btn timekeeper__btn--step"
                    onClick={() => shiftTimer(MINUTE)}
                    aria-label="One minute more"
                    title="One minute more"
                  >
                    +1
                  </button>
                )}
              </div>
              <div className="timekeeper__actions timekeeper__actions--minor">
                {timerDone && (
                  <button type="button" className="timekeeper__btn" onClick={startOrPauseTimer}>
                    Again
                  </button>
                )}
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
