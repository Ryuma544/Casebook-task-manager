import { useMemo, useRef, useState } from 'react'
import gsap from 'gsap'
import { useGSAP } from '@gsap/react'
import { ChevronLeft, ChevronRight, Flag, Pencil, Plus, X } from 'lucide-react'
import { MONTHS, startOfDay, fmtShortDay } from '../data.js'
import { useReduceMotion } from './ReduceMotionContext.jsx'

const WEEK = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN']
const TILTS = [-2.2, 1.4, -1.1, 2, -1.7, 0.9, -0.6]
const TONES = [
  { id: 'cream', label: 'Cream' },
  { id: 'blue', label: 'Blue' },
  { id: 'sage', label: 'Sage' },
  { id: 'blush', label: 'Blush' }
]

const blankDraft = () => ({ title: '', time: '09:00', urgent: false, tone: 'cream' })

export default function CalendarSheet({
  now, events, tasks, selectedDay, onSelectDay,
  onAddEvent, onUpdateEvent, onToggleEventUrgent, onDeleteEvent
}) {
  const [cursor, setCursor] = useState(() => new Date(now))
  const [selectedEventId, setSelectedEventId] = useState(null)
  const [composerOpen, setComposerOpen] = useState(false)
  const [editingId, setEditingId] = useState(null)
  const [draft, setDraft] = useState(blankDraft)
  const sheetRef = useRef(null)
  const reduceMotion = useReduceMotion()

  const { cells, eventsByDay, taskDays } = useMemo(() => {
    const year = cursor.getFullYear()
    const month = cursor.getMonth()
    const first = new Date(year, month, 1)
    const offset = (first.getDay() + 6) % 7
    const daysInMonth = new Date(year, month + 1, 0).getDate()
    const total = Math.ceil((offset + daysInMonth) / 7) * 7
    const start = new Date(year, month, 1 - offset)

    const list = []
    for (let index = 0; index < total; index += 1) {
      const date = new Date(start)
      date.setDate(start.getDate() + index)
      list.push({
        ts: date.getTime(),
        day: date.getDate(),
        inMonth: date.getMonth() === month,
        isToday: startOfDay(date.getTime()) === startOfDay(now)
      })
    }

    const map = new Map()
    events
      .filter((event) => new Date(event.date).getMonth() === month && new Date(event.date).getFullYear() === year)
      .forEach((event) => {
        const day = new Date(event.date).getDate()
        if (!map.has(day)) map.set(day, [])
        map.get(day).push(event)
      })

    const days = new Set()
    tasks.forEach((task) => {
      const d = new Date(task.dueAt)
      if (d.getMonth() === month && d.getFullYear() === year) days.add(d.getDate())
    })

    return { cells: list, eventsByDay: map, taskDays: days }
  }, [cursor, events, tasks, now])

  useGSAP(() => {
    if (reduceMotion) return
    gsap.fromTo(sheetRef.current, { rotate: 0.45, y: -4 }, { rotate: 0, y: 0, duration: 1.1, ease: 'elastic.out(1, 0.5)' })
    gsap.fromTo('.cal-event', { scale: 0.86, opacity: 0 }, {
      scale: 1, opacity: 1, duration: 0.55, ease: 'back.out(1.8)', stagger: 0.025, delay: 0.15
    })
  }, { scope: sheetRef, dependencies: [cursor.getMonth(), cursor.getFullYear(), events.length] })

  const moveMonth = (amount) => {
    const next = new Date(cursor.getFullYear(), cursor.getMonth() + amount, 1)
    setSelectedEventId(null)
    setComposerOpen(false)
    setEditingId(null)
    // A day picked in the month being left is no longer on the sheet. Keeping
    // it would pin a new event to a day the reader cannot see.
    if (selectedDay && (new Date(selectedDay).getMonth() !== next.getMonth() ||
      new Date(selectedDay).getFullYear() !== next.getFullYear())) {
      onSelectDay?.(null)
    }
    setCursor(next)
  }

  const goToday = () => {
    setSelectedEventId(null)
    setComposerOpen(false)
    setEditingId(null)
    setCursor(new Date(now))
    onSelectDay?.(startOfDay(now))
  }

  // What the pencil writes on when no day has been picked: today if the sheet
  // is showing this month, otherwise the first of the month on display. A new
  // event is never filed onto a day in another month.
  const entryDay = selectedDay || (() => {
    const today = new Date(now)
    return cursor.getFullYear() === today.getFullYear() && cursor.getMonth() === today.getMonth()
      ? startOfDay(now)
      : new Date(cursor.getFullYear(), cursor.getMonth(), 1).getTime()
  })()
  const selectedEvent = selectedEventId ? events.find((event) => event.id === selectedEventId) || null : null
  const dayEvents = selectedDay
    ? events.filter((event) => startOfDay(event.date) === startOfDay(selectedDay))
    : []

  const openComposer = () => {
    setSelectedEventId(null)
    setEditingId(null)
    setDraft(blankDraft())
    setComposerOpen(true)
    // The form names its day, so the day is selected with it.
    onSelectDay?.(entryDay)
  }

  const closeComposer = () => {
    setComposerOpen(false)
    setEditingId(null)
    setDraft(blankDraft())
  }

  // Editing reuses the same pinned-note form, prefilled with the event that
  // was clicked, so its colour and time can be changed in one place.
  const startEdit = (calEvent) => {
    setSelectedEventId(null)
    setDraft({
      title: calEvent.title,
      time: calEvent.time || '09:00',
      urgent: Boolean(calEvent.urgent),
      tone: calEvent.tone || 'cream'
    })
    setEditingId(calEvent.id)
    setComposerOpen(true)
    onSelectDay?.(startOfDay(calEvent.date))
    setCursor(new Date(calEvent.date))
  }

  const submit = (event) => {
    event.preventDefault()
    const title = draft.title.trim()
    if (!title) return
    const payload = {
      title,
      time: draft.time || '09:00',
      urgent: draft.urgent,
      tone: draft.tone
    }
    if (editingId) {
      onUpdateEvent?.(editingId, payload)
    } else {
      onAddEvent?.({ ...payload, date: entryDay })
    }
    closeComposer()
    onSelectDay?.(startOfDay(entryDay))
  }

  return (
    <section className="calendar-sheet parchment" ref={sheetRef} aria-label="Calendar">
      <span className="paper-stain paper-stain--c" aria-hidden="true" />
      <span className="paper-stain paper-stain--d" aria-hidden="true" />

      <span className="brass-pin brass-pin--tl" aria-hidden="true" />
      <span className="brass-pin brass-pin--tr" aria-hidden="true" />

      <header className="calendar-head">
        <h1 className="calendar-head__title">CALENDAR</h1>
        <div className="calendar-head__month">
          <button type="button" className="cal-arrow" aria-label="Previous month" onClick={() => moveMonth(-1)}>
            <ChevronLeft size={15} strokeWidth={2} />
          </button>
          <button type="button" className="cal-month" onClick={goToday} title="Return to this month">
            {MONTHS[cursor.getMonth()]} {cursor.getFullYear()}
          </button>
          <button type="button" className="cal-arrow" aria-label="Next month" onClick={() => moveMonth(1)}>
            <ChevronRight size={15} strokeWidth={2} />
          </button>
          <button
            type="button"
            className={'cal-arrow cal-add' + (composerOpen ? ' is-open' : '')}
            aria-label="Add an event to the selected day"
            title={'Add an event on ' + fmtShortDay(entryDay)}
            aria-expanded={composerOpen}
            onClick={() => {
              if (composerOpen) closeComposer()
              else openComposer()
            }}
          >
            <Plus size={15} strokeWidth={2.2} />
          </button>
        </div>
      </header>

      <div className="calendar-week" aria-hidden="true">
        {WEEK.map((day) => <span key={day}>{day}</span>)}
      </div>

      <div className="calendar-grid" role="grid" aria-label="Days of the month">
        {cells.map((cell) => {
          const dayEventsForCell = cell.inMonth ? (eventsByDay.get(cell.day) || []) : []
          const visible = dayEventsForCell.slice(0, 2)
          const extra = dayEventsForCell.length - visible.length
          const isSelected = selectedDay && startOfDay(selectedDay) === startOfDay(cell.ts)
          return (
            <div
              key={cell.ts}
              role="gridcell"
              tabIndex={0}
              className={
                'cal-cell' +
                (cell.inMonth ? '' : ' is-outside') +
                (cell.isToday ? ' is-today' : '') +
                (isSelected ? ' is-selected' : '')
              }
              onClick={() => {
                setSelectedEventId(null)
                closeComposer()
                onSelectDay?.(startOfDay(cell.ts))
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  setSelectedEventId(null)
                  closeComposer()
                  onSelectDay?.(startOfDay(cell.ts))
                }
              }}
            >
              <span className="cal-day">
                <span className="cal-day__num">{cell.day}</span>
              </span>
              {taskDays.has(cell.day) && cell.inMonth && <span className="cal-task-dot" aria-label="Cases due" />}
              <div className="cal-events">
                {visible.map((calEvent, index) => (
                  <button
                    key={calEvent.id}
                    type="button"
                    className={'cal-event cal-event--' + (calEvent.tone || 'cream') + (calEvent.urgent ? ' is-urgent' : '')}
                    style={{ '--tilt': TILTS[(cell.day + index) % TILTS.length] + 'deg' }}
                    onClick={(event) => {
                      event.stopPropagation()
                      closeComposer()
                      setSelectedEventId(calEvent.id)
                      onSelectDay?.(startOfDay(cell.ts))
                    }}
                  >
                    <span className="cal-event__pin" aria-hidden="true" />
                    <span className="cal-event__name">{calEvent.title}</span>
                    <span className="cal-event__time">{calEvent.time}</span>
                    {calEvent.urgent && <span className="cal-event__flag">URGENT</span>}
                  </button>
                ))}
                {extra > 0 && <span className="cal-more">+{extra}</span>}
              </div>
            </div>
          )
        })}
      </div>

      {!selectedEvent && dayEvents.length > 0 && (
        <div className="cal-caption">
          <span>{fmtShortDay(dayEvents[0].date)}</span>
          <span className="cal-caption__sep" aria-hidden="true">·</span>
          <span>{dayEvents.map((item) => item.title + ' ' + item.time).join('  /  ')}</span>
        </div>
      )}

      {!selectedEvent && dayEvents.length === 0 && selectedDay && (
        <div className="cal-caption cal-caption--empty">
          <span>{fmtShortDay(selectedDay)}</span>
          <span className="cal-caption__sep" aria-hidden="true">·</span>
          <button type="button" className="cal-caption__add" onClick={openComposer}>
            <Plus size={8} aria-hidden="true" /> add an event
          </button>
        </div>
      )}

      {composerOpen && (
        <form
          className="cal-composer"
          onSubmit={submit}
          aria-label={editingId ? 'Edit calendar event' : 'New calendar event'}
        >
          <div className="cal-composer__head">
            <span>{editingId ? 'EDIT PINNED NOTE' : 'NEW PINNED NOTE'}</span>
            <button type="button" className="cal-composer__close" aria-label="Close event form" onClick={closeComposer}>
              <X size={11} aria-hidden="true" />
            </button>
          </div>
          <p className="cal-composer__date">{fmtShortDay(entryDay)}</p>
          <input
            className="cal-composer__title"
            type="text"
            placeholder="Event or appointment"
            value={draft.title}
            onChange={(event) => setDraft((current) => ({ ...current, title: event.target.value }))}
            aria-label="Event title"
            autoFocus
            maxLength={60}
          />
          <div className="cal-composer__row">
            <label className="cal-composer__field">
              <span>TIME</span>
              <input
                type="time"
                value={draft.time}
                onChange={(event) => setDraft((current) => ({ ...current, time: event.target.value }))}
              />
            </label>
            <button
              type="button"
              className={'cal-flag' + (draft.urgent ? ' is-on' : '')}
              aria-pressed={draft.urgent}
              onClick={() => setDraft((current) => ({ ...current, urgent: !current.urgent }))}
            >
              <Flag size={10} aria-hidden="true" /> IMPORTANT
            </button>
          </div>
          <div className="cal-composer__tones" role="group" aria-label="Event colour">
            <span className="cal-composer__tones-label">COLOUR</span>
            {TONES.map((tone) => (
              <button
                type="button"
                key={tone.id}
                className={'cal-swatch cal-swatch--' + tone.id + (draft.tone === tone.id ? ' is-on' : '')}
                aria-label={tone.label}
                aria-pressed={draft.tone === tone.id}
                title={tone.label}
                onClick={() => setDraft((current) => ({ ...current, tone: tone.id }))}
              />
            ))}
          </div>
          <div className="cal-composer__actions">
            <button type="button" className="ink-btn" onClick={closeComposer}>Cancel</button>
            <button type="submit" className="ink-btn ink-btn--solid" disabled={!draft.title.trim()}>
              {editingId ? 'Save changes' : 'Pin it'}
            </button>
          </div>
        </form>
      )}

      {selectedEvent && !composerOpen && (
        <div className="cal-popover" role="dialog" aria-label={selectedEvent.title}>
          <button
            type="button"
            className="cal-popover__close"
            aria-label="Close event details"
            onClick={() => setSelectedEventId(null)}
          >
            <X size={11} aria-hidden="true" />
          </button>
          <p className="cal-popover__date">
            {fmtShortDay(selectedEvent.date)}
            <span aria-hidden="true"> · </span>
            {selectedEvent.time}
          </p>
          <p className="cal-popover__title">{selectedEvent.title}</p>
          <div className="cal-popover__actions">
            <button
              type="button"
              className={'cal-flag' + (selectedEvent.urgent ? ' is-on' : '')}
              aria-pressed={Boolean(selectedEvent.urgent)}
              onClick={() => onToggleEventUrgent?.(selectedEvent.id)}
            >
              <Flag size={10} aria-hidden="true" />
              {selectedEvent.urgent ? 'Important' : 'Mark important'}
            </button>
            <span className="cal-popover__spacer" />
            <button
              type="button"
              className="ink-btn"
              onClick={() => startEdit(selectedEvent)}
            >
              <Pencil size={9} aria-hidden="true" /> Edit
            </button>
            <button
              type="button"
              className="ink-btn ink-btn--danger"
              onClick={() => {
                onDeleteEvent?.(selectedEvent.id)
                setSelectedEventId(null)
              }}
            >
              Remove
            </button>
          </div>
        </div>
      )}

      <footer className="calendar-quote">
        <span className="tape tape--left" aria-hidden="true" />
        <span className="tape tape--right" aria-hidden="true" />
        <p className="hand">The city sleeps. The case does not.</p>
      </footer>
    </section>
  )
}
