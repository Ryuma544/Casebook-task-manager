import { useEffect, useState } from 'react'
import {
  LampDesk, LayoutDashboard, StickyNote, Settings, CloudRain, Cloud, Sun, CloudSnow, CloudLightning,
  MapPin, Minus, Square, Copy, X
} from 'lucide-react'
import { fmtBriefDate } from '../data.js'

const TABS = [
  { id: 'room', label: 'Desk', Icon: LampDesk },
  { id: 'dashboard', label: 'Dashboard', Icon: LayoutDashboard },
  { id: 'notes', label: 'Notes', Icon: StickyNote },
  { id: 'settings', label: 'Settings', Icon: Settings }
]

function WeatherGlyph({ kind }) {
  const props = { size: 21, strokeWidth: 1.45, 'aria-hidden': true }
  if (kind === 'rain') return <CloudRain {...props} />
  if (kind === 'snow') return <CloudSnow {...props} />
  if (kind === 'storm') return <CloudLightning {...props} />
  if (kind === 'sun') return <Sun {...props} />
  return <Cloud {...props} />
}

function WindowControls() {
  const controls = typeof window !== 'undefined' ? window.taskBridge?.windowControls : null
  const [maximized, setMaximized] = useState(false)

  useEffect(() => {
    if (!controls) return undefined
    let alive = true
    controls.isMaximized?.()
      .then((value) => { if (alive) setMaximized(Boolean(value)) })
      .catch(() => { /* the window is still usable */ })
    const off = window.taskBridge?.onAction?.((payload) => {
      if (payload?.type === 'window:maximized') setMaximized(Boolean(payload.value))
    })
    return () => {
      alive = false
      if (typeof off === 'function') off()
    }
  }, [controls])

  if (!controls) return null

  return (
    <div className="window-controls" role="group" aria-label="Window controls">
      <button
        type="button"
        className="window-control"
        aria-label="Minimise the window"
        title="Minimise"
        onClick={() => controls.minimize()}
      >
        <Minus size={14} strokeWidth={1.7} aria-hidden="true" />
      </button>
      <button
        type="button"
        className="window-control"
        aria-label={maximized ? 'Restore the window' : 'Maximise the window'}
        title={maximized ? 'Restore' : 'Maximise'}
        onClick={() => {
          controls.toggleMaximize()
            .then((value) => setMaximized(Boolean(value)))
            .catch(() => { /* ignore */ })
        }}
      >
        {maximized
          ? <Copy size={13} strokeWidth={1.6} aria-hidden="true" />
          : <Square size={12} strokeWidth={1.6} aria-hidden="true" />}
      </button>
      <button
        type="button"
        className="window-control window-control--close"
        aria-label="Close the window"
        title="Close"
        onClick={() => controls.close()}
      >
        <X size={15} strokeWidth={1.8} aria-hidden="true" />
      </button>
    </div>
  )
}

export default function TopBar({
  view,
  onChange,
  weather,
  now
}) {
  const controls = typeof window !== 'undefined' ? window.taskBridge?.windowControls : null

  return (
    <header
      className="top-bar"
      onDoubleClick={(event) => {
        if (!controls) return
        if (event.target.closest('button, input, a')) return
        controls.toggleMaximize().catch(() => { /* ignore */ })
      }}
    >
      <div className="top-bar__leather" aria-hidden="true" />
      <div className="top-bar__inner">
        <div className="brief">
          <span className="brief__label">TODAY'S BRIEF</span>
          <span className="brief__date">{fmtBriefDate(now)}</span>
          <span className="brief__rule" aria-hidden="true" />
          <span className="brief__weather" title={weather.place}>
            <WeatherGlyph kind={weather.kind} />
            <span className="brief__temp">{weather.temp}°C</span>
            <span className="brief__dot" aria-hidden="true">•</span>
            <span className="brief__condition">{weather.label}</span>
            <span className="brief__pipe" aria-hidden="true">|</span>
            <MapPin size={13} strokeWidth={1.7} aria-hidden="true" />
            <span className="brief__place">{weather.place}</span>
          </span>
        </div>

        <nav className="desk-tabs" aria-label="Desk sections">
          {TABS.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              className={'desk-tab' + (view === id ? ' is-active' : '')}
              aria-current={view === id ? 'page' : 'false'}
              onClick={() => onChange(id)}
            >
              <span className="desk-tab__icon"><Icon size={24} strokeWidth={1.35} aria-hidden="true" /></span>
              <span className="desk-tab__label">{label}</span>
              <span className="desk-tab__underline" aria-hidden="true" />
            </button>
          ))}
        </nav>

        <WindowControls />
      </div>
      <div className="top-bar__screw top-bar__screw--left" aria-hidden="true" />
      <div className="top-bar__screw top-bar__screw--right" aria-hidden="true" />
    </header>
  )
}
