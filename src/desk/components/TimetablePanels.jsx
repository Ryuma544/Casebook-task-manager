import { useMemo, useState } from 'react'
import {
  CalendarDays, ChevronDown, Clock, GraduationCap, MapPin, Pencil, Plus, Trash2, X
} from 'lucide-react'
import { dayDelta, fmtShortDay, startOfDay } from '../data.js'

function localDate(ts = Date.now()) {
  const d = new Date(ts)
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
}

function stamp(date, time = '09:00') {
  const [year, month, day] = String(date || localDate()).split('-').map(Number)
  const [hour, minute] = String(time || '09:00').split(':').map(Number)
  return new Date(year || 1970, (month || 1) - 1, day || 1, hour || 0, minute || 0, 0, 0).getTime()
}

export function countdownFor(date, time) {
  const delta = dayDelta(stamp(date, time))
  if (delta === 0) return { delta, label: 'TODAY', soon: true }
  if (delta === 1) return { delta, label: 'TOMORROW', soon: true }
  if (delta > 1) return { delta, label: 'IN ' + delta + ' DAYS', soon: delta <= 3 }
  if (delta === -1) return { delta, label: 'YESTERDAY', soon: false }
  return { delta, label: Math.abs(delta) + ' DAYS AGO', soon: false }
}

function splitByTime(items) {
  const today = startOfDay(Date.now())
  const upcoming = []
  const past = []
  items.forEach((item) => {
    if (startOfDay(stamp(item.date, item.time)) < today) past.push(item)
    else upcoming.push(item)
  })
  const order = (a, b) => stamp(a.date, a.time) - stamp(b.date, b.time)
  return { upcoming: upcoming.sort(order), past: past.sort(order) }
}

function blankExam() {
  return { subject: '', date: localDate(), time: '09:00', venue: '', syllabus: '' }
}

function blankEvent() {
  return { name: '', date: localDate(), time: '09:00', location: '', notes: '' }
}

function PanelHead({ label, count, open, onToggle }) {
  return (
    <div className="tt-panel__head">
      <span className="tt-panel__count">{count} on file</span>
      <button
        type="button"
        className={'tt-panel__new' + (open ? ' is-open' : '')}
        aria-expanded={open}
        onClick={onToggle}
      >
        {open ? <X size={9} aria-hidden="true" /> : <Plus size={9} aria-hidden="true" />}
        {open ? 'Close' : 'New entry'}
      </button>
    </div>
  )
}

function ItemForm({ kind, draft, onChange, onSubmit, onCancel, editing }) {
  const exam = kind === 'exam'
  return (
    <form className="tt-form" onSubmit={onSubmit}>
      <div className="tt-form__head">
        <span>{(editing ? 'EDIT ' : 'NEW ') + (exam ? 'EXAM' : 'EVENT')}</span>
        <button type="button" className="tt-form__close" aria-label="Close form" onClick={onCancel}>
          <X size={10} aria-hidden="true" />
        </button>
      </div>
      <input
        className="tt-form__title"
        type="text"
        autoFocus
        maxLength={90}
        placeholder={exam ? 'Subject or paper' : 'Event name'}
        aria-label={exam ? 'Exam subject' : 'Event name'}
        value={exam ? draft.subject : draft.name}
        onChange={(event) => onChange(exam ? { subject: event.target.value } : { name: event.target.value })}
      />
      <div className="tt-form__row">
        <label className="tt-form__field">
          <span>DATE</span>
          <input
            type="date"
            required
            value={draft.date}
            onChange={(event) => onChange({ date: event.target.value })}
          />
        </label>
        <label className="tt-form__field">
          <span>TIME</span>
          <input
            type="time"
            required
            value={draft.time}
            onChange={(event) => onChange({ time: event.target.value })}
          />
        </label>
      </div>
      <label className="tt-form__field tt-form__field--wide">
        <span>{exam ? 'VENUE' : 'LOCATION'}</span>
        <input
          type="text"
          maxLength={90}
          placeholder={exam ? 'Hall, room or address' : 'Where it happens'}
          value={exam ? draft.venue : draft.location}
          onChange={(event) => onChange(exam ? { venue: event.target.value } : { location: event.target.value })}
        />
      </label>
      <label className="tt-form__field tt-form__field--wide">
        <span>{exam ? 'SYLLABUS / NOTES' : 'NOTES'}</span>
        <input
          type="text"
          maxLength={160}
          placeholder={exam ? 'Chapters, pages, reminders' : 'Anything worth remembering'}
          value={exam ? draft.syllabus : draft.notes}
          onChange={(event) => onChange(exam ? { syllabus: event.target.value } : { notes: event.target.value })}
        />
      </label>
      <div className="tt-form__actions">
        <button type="button" className="ink-btn" onClick={onCancel}>Cancel</button>
        <button
          type="submit"
          className="ink-btn ink-btn--solid"
          disabled={exam ? !draft.subject.trim() : !draft.name.trim()}
        >
          {editing ? 'Save changes' : 'File it'}
        </button>
      </div>
    </form>
  )
}

function ItemRow({ kind, item, onEdit, onDelete }) {
  const exam = kind === 'exam'
  const countdown = countdownFor(item.date, item.time)
  const title = exam ? item.subject : item.name
  const place = exam ? item.venue : item.location
  const note = exam ? item.syllabus : item.notes
  const past = countdown.delta < 0

  return (
    <li className={'tt-item' + (countdown.soon ? ' is-soon' : '') + (past ? ' is-past' : '')}>
      <span className="tt-item__when">
        <span className="tt-item__date">{fmtShortDay(stamp(item.date, item.time))}</span>
        <span className="tt-item__time"><Clock size={8} aria-hidden="true" />{item.time}</span>
      </span>
      <span className="tt-item__body">
        <span className="tt-item__title">{title}</span>
        {place && <span className="tt-item__place"><MapPin size={8} aria-hidden="true" />{place}</span>}
        {note && <span className="tt-item__note">{note}</span>}
      </span>
      <span className={'tt-item__count' + (countdown.soon ? ' is-soon' : '') + (past ? ' is-past' : '')}>
        {countdown.label}
      </span>
      <span className="tt-item__tools">
        <button
          type="button"
          className="tt-item__tool"
          aria-label={'Edit ' + title}
          title="Edit"
          onClick={() => onEdit(item)}
        >
          <Pencil size={9} strokeWidth={1.9} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="tt-item__tool tt-item__tool--delete"
          aria-label={'Delete ' + title}
          title="Delete"
          onClick={() => onDelete(item.id)}
        >
          <Trash2 size={9} strokeWidth={1.9} aria-hidden="true" />
        </button>
      </span>
    </li>
  )
}

function SchedulePanel({
  kind, items, onAdd, onUpdate, onDelete
}) {
  const exam = kind === 'exam'
  const [formOpen, setFormOpen] = useState(false)
  const [editingId, setEditingId] = useState(null)
  const [draft, setDraft] = useState(exam ? blankExam : blankEvent)
  const [pastOpen, setPastOpen] = useState(false)
  const { upcoming, past } = useMemo(() => splitByTime(items), [items])

  const openNew = () => {
    setEditingId(null)
    setDraft(exam ? blankExam() : blankEvent())
    setFormOpen(true)
  }

  const startEdit = (item) => {
    setEditingId(item.id)
    setDraft(exam
      ? {
          subject: item.subject || '',
          date: item.date || localDate(),
          time: item.time || '09:00',
          venue: item.venue || '',
          syllabus: item.syllabus || ''
        }
      : {
          name: item.name || '',
          date: item.date || localDate(),
          time: item.time || '09:00',
          location: item.location || '',
          notes: item.notes || ''
        })
    setFormOpen(true)
  }

  const closeForm = () => {
    setFormOpen(false)
    setEditingId(null)
    setDraft(exam ? blankExam() : blankEvent())
  }

  const submit = (event) => {
    event.preventDefault()
    const title = exam ? draft.subject.trim() : draft.name.trim()
    if (!title) return
    if (editingId) onUpdate?.(editingId, draft)
    else onAdd?.(draft)
    closeForm()
  }

  return (
    <div className="tt-panel">
      <PanelHead
        label={exam ? 'exams' : 'events'}
        count={items.length}
        open={formOpen}
        onToggle={formOpen ? closeForm : openNew}
      />

      {formOpen && (
        <ItemForm
          kind={kind}
          draft={draft}
          editing={Boolean(editingId)}
          onChange={(patch) => setDraft((current) => ({ ...current, ...patch }))}
          onSubmit={submit}
          onCancel={closeForm}
        />
      )}

      <div className="tt-panel__scroll">
        {upcoming.length === 0 && past.length === 0 && (
          <div className="tt-empty-state">
            {exam
              ? <GraduationCap size={26} strokeWidth={1.1} aria-hidden="true" />
              : <CalendarDays size={26} strokeWidth={1.1} aria-hidden="true" />}
            <p>{exam ? 'No exams on file.' : 'No events on file.'}</p>
            <span>Use “New entry” to pin the first one to this folder.</span>
          </div>
        )}

        {upcoming.length > 0 && (
          <ul className="tt-list" aria-label={exam ? 'Upcoming exams' : 'Upcoming events'}>
            {upcoming.map((item) => (
              <ItemRow key={item.id} kind={kind} item={item} onEdit={startEdit} onDelete={onDelete} />
            ))}
          </ul>
        )}

        {past.length > 0 && (
          <div className="tt-past">
            <button
              type="button"
              className="tt-past__toggle"
              aria-expanded={pastOpen}
              onClick={() => setPastOpen((open) => !open)}
            >
              <ChevronDown
                size={10}
                strokeWidth={2}
                aria-hidden="true"
                className={pastOpen ? 'is-open' : ''}
              />
              Completed / Past · {past.length}
            </button>
            {pastOpen && (
              <ul className="tt-list tt-list--past" aria-label={exam ? 'Past exams' : 'Past events'}>
                {past.map((item) => (
                  <ItemRow key={item.id} kind={kind} item={item} onEdit={startEdit} onDelete={onDelete} />
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

export function ExamsPanel(props) {
  return <SchedulePanel kind="exam" items={props.exams} {...props} />
}

export function EventsPanel(props) {
  return <SchedulePanel kind="event" items={props.events} {...props} />
}
