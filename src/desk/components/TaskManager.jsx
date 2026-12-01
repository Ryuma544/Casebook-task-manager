import { useEffect, useMemo, useRef, useState } from 'react'
import gsap from 'gsap'
import { useGSAP } from '@gsap/react'
import { Flag, Plus, X, Check, Pencil, ChevronDown, ChevronRight, Repeat } from 'lucide-react'
import { fmtTime, dayDelta, isSameDay } from '../data.js'
import { REPEAT_CHOICES, choiceFromRepeat, repeatFromChoice } from '../repeat-choice.js'
import { useReduceMotion } from './ReduceMotionContext.jsx'

function groupTasks(tasks) {
  const groups = [
    { id: 'today', label: 'TODAY', items: [] },
    { id: 'tomorrow', label: 'TOMORROW', items: [] },
    { id: 'later', label: 'LATER', items: [] }
  ]
  tasks
    .filter((task) => !task.deleted)
    .slice()
    .sort((a, b) => a.dueAt - b.dueAt)
    .forEach((task) => {
      const delta = dayDelta(task.dueAt)
      if (delta <= 0) groups[0].items.push(task)
      else if (delta === 1) groups[1].items.push(task)
      else groups[2].items.push(task)
    })
  return groups
}

function localDate(ts = Date.now()) {
  const d = new Date(ts)
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
}

function nextHourTime() {
  const d = new Date()
  d.setMinutes(0, 0, 0)
  d.setHours(d.getHours() + 1)
  return String(d.getHours()).padStart(2, '0') + ':00'
}

function blankDraft() {
  return { title: '', date: localDate(), time: nextHourTime(), note: '', urgent: false, lead: '1440', repeat: 'never' }
}

function draftToTimestamp(date, time) {
  const [year, month, day] = date.split('-').map(Number)
  const [hour, minute] = time.split(':').map(Number)
  return new Date(year, (month || 1) - 1, day || 1, hour || 0, minute || 0, 0, 0).getTime()
}

// Steps live under their parent task. The list is deliberately compact: a
// progress rule, a collapsible set of lines, and one inline composer.
function SubtaskList({
  task, onAdd, onToggle, onUpdate, onDelete, onToggleOpen
}) {
  const steps = Array.isArray(task.subtasks) ? task.subtasks : []
  const done = steps.filter((step) => step.done).length
  const percent = steps.length ? Math.round((done / steps.length) * 100) : 0
  const open = task.subtasksOpen !== false
  const [adding, setAdding] = useState(false)
  const [draft, setDraft] = useState('')
  const [editingId, setEditingId] = useState(null)
  const [editDraft, setEditDraft] = useState('')

  const submit = (event) => {
    event.preventDefault()
    const title = draft.trim()
    if (!title) return
    onAdd?.(task.id, title)
    setDraft('')
    setAdding(false)
  }

  const saveEdit = (stepId) => {
    const title = editDraft.trim()
    if (title) onUpdate?.(task.id, stepId, title)
    setEditingId(null)
    setEditDraft('')
  }

  return (
    <div className="subtask-block">
      <div className="subtask-progress">
        <button
          type="button"
          className="subtask-toggle"
          aria-expanded={open}
          onClick={() => onToggleOpen?.(task.id)}
          title={open ? 'Collapse steps' : 'Show steps'}
        >
          {open
            ? <ChevronDown size={9} strokeWidth={2.1} aria-hidden="true" />
            : <ChevronRight size={9} strokeWidth={2.1} aria-hidden="true" />}
          <span>{done}/{steps.length} steps</span>
        </button>
        <span
          className={'subtask-bar' + (percent === 100 ? ' is-full' : '')}
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          aria-label={done + ' of ' + steps.length + ' steps complete'}
        >
          <span style={{ width: percent + '%' }} />
        </span>
        <button
          type="button"
          className="subtask-add-mini"
          aria-label={'Add a step to ' + task.title}
          title="Add a step"
          onClick={() => {
            if (task.subtasksOpen === false) onToggleOpen?.(task.id)
            setAdding(true)
          }}
        >
          <Plus size={9} strokeWidth={2.2} aria-hidden="true" />
        </button>
      </div>

      {open && (
        <>
          {steps.length > 0 && (
            <ul className="subtask-list">
              {steps.map((step) => (
                <li className={'subtask' + (step.done ? ' is-done' : '')} key={step.id}>
                  <button
                    type="button"
                    className="subtask-check"
                    role="checkbox"
                    aria-checked={step.done}
                    aria-label={(step.done ? 'Reopen ' : 'Complete ') + step.title}
                    onClick={() => onToggle?.(task.id, step.id)}
                  >
                    <span aria-hidden="true">
                      {step.done && <Check size={8} strokeWidth={3} />}
                    </span>
                  </button>

                  {editingId === step.id ? (
                    <input
                      className="subtask-edit"
                      value={editDraft}
                      autoFocus
                      maxLength={120}
                      aria-label={'Edit step ' + step.title}
                      onChange={(event) => setEditDraft(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          event.preventDefault()
                          saveEdit(step.id)
                        }
                        if (event.key === 'Escape') {
                          event.preventDefault()
                          setEditingId(null)
                          setEditDraft('')
                        }
                      }}
                      onBlur={() => saveEdit(step.id)}
                    />
                  ) : (
                    <span
                      className="subtask-title"
                      onDoubleClick={() => {
                        setEditingId(step.id)
                        setEditDraft(step.title)
                      }}
                    >
                      {step.title}
                    </span>
                  )}

                  <span className="subtask-tools">
                    <button
                      type="button"
                      className="subtask-tool"
                      aria-label={'Edit step ' + step.title}
                      title="Edit step"
                      onClick={() => {
                        setEditingId(step.id)
                        setEditDraft(step.title)
                      }}
                    >
                      <Pencil size={8} strokeWidth={1.9} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="subtask-tool subtask-tool--delete"
                      aria-label={'Delete step ' + step.title}
                      title="Delete step"
                      onClick={() => onDelete?.(task.id, step.id)}
                    >
                      <X size={9} strokeWidth={2} aria-hidden="true" />
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          )}

          {adding ? (
            <form className="subtask-composer" onSubmit={submit}>
              <input
                value={draft}
                autoFocus
                maxLength={120}
                placeholder="Next step…"
                aria-label={'New step for ' + task.title}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') {
                    event.preventDefault()
                    setAdding(false)
                    setDraft('')
                  }
                }}
              />
              <button type="submit" className="subtask-save" disabled={!draft.trim()}>
                <Check size={9} strokeWidth={2.4} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="subtask-cancel"
                aria-label="Cancel new step"
                onClick={() => {
                  setAdding(false)
                  setDraft('')
                }}
              >
                <X size={9} strokeWidth={2.2} aria-hidden="true" />
              </button>
            </form>
          ) : (
            <button
              type="button"
              className="subtask-add"
              onClick={() => setAdding(true)}
            >
              <Plus size={8} strokeWidth={2.2} aria-hidden="true" /> Add a step
            </button>
          )}
        </>
      )}
    </div>
  )
}

function TaskRow({
  task, onToggle, onUrgent, onDelete, selectedDay, hour12, focused,
  onAddSubtask, onToggleSubtask, onUpdateSubtask, onDeleteSubtask, onToggleSubtasksOpen
}) {
  const rowRef = useRef(null)
  const reduceMotion = useReduceMotion()
  const wrapRef = useRef(null)
  const strokeRef = useRef(null)
  const lensRef = useRef(null)
  const stampRef = useRef(null)
  const puffRef = useRef(null)
  const textRef = useRef(null)
  const busy = useRef(false)
  const { contextSafe } = useGSAP({ scope: rowRef })

  // Solving a case: the lens sweeps the line, the ink is laid down, then the
  // stamp thumps and the row takes the hit.
  const toggle = contextSafe(() => {
    if (busy.current) return
    if (task.done) {
      onToggle(task.id)
      return
    }

    if (reduceMotion) {
      onToggle(task.id)
      return
    }

    const path = strokeRef.current
    const length = path?.getTotalLength?.() || 220
    const puffs = gsap.utils.toArray('.case-puff', puffRef.current)
    const sweep = Math.max(36, (wrapRef.current?.offsetWidth || 180) - 20)
    busy.current = true

    gsap.set(path, { strokeDasharray: length, strokeDashoffset: length, opacity: 1 })
    gsap.set(lensRef.current, { opacity: 0, rotate: -16 })
    gsap.set(stampRef.current, { opacity: 0, scale: 2.6, rotate: -22 })
    gsap.set(puffs, { opacity: 0.55, scale: 0.4, x: 0, y: 0 })

    const tl = gsap.timeline({
      defaults: { ease: 'power2.inOut' },
      onComplete: () => {
        busy.current = false
        gsap.set(textRef.current, { clearProps: 'opacity,filter' })
        gsap.set([stampRef.current, lensRef.current], { clearProps: 'opacity,transform' })
        gsap.set(puffs, { clearProps: 'opacity,transform' })
        onToggle(task.id)
      },
      // Leaving the desk mid-reveal should still file the case, not lose it.
      onInterrupt: () => {
        busy.current = false
        onToggle(task.id)
      }
    })

    tl.to(lensRef.current, { opacity: 1, duration: 0.1 }, 0)
      .fromTo(lensRef.current, { x: -8 }, {
        x: sweep, duration: 0.54, ease: 'power1.inOut'
      }, 0.02)
      .to(lensRef.current, { rotate: 9, duration: 0.27, yoyo: true, repeat: 1, ease: 'sine.inOut' }, 0.02)
      .to(path, { strokeDashoffset: 0, duration: 0.5, ease: 'power1.inOut' }, 0.04)
      .to(textRef.current, { opacity: 0.32, filter: 'blur(0.3px)', duration: 0.4, ease: 'power2.out' }, 0.22)
      .to(lensRef.current, { opacity: 0, y: 6, duration: 0.16, ease: 'power2.in' }, 0.56)
      .to(rowRef.current, {
        keyframes: [
          { x: -2.5, duration: 0.05 },
          { x: 2.4, duration: 0.06 },
          { x: -1.4, duration: 0.05 },
          { x: 0, duration: 0.06 }
        ],
        ease: 'none'
      }, 0.6)
      .to(stampRef.current, {
        opacity: 0.94, scale: 1, rotate: -8, duration: 0.2, ease: 'power4.in'
      }, 0.6)
      .to(stampRef.current, { scale: 1.03, duration: 0.34, ease: 'elastic.out(1.3, 0.45)' }, 0.8)
      .to(puffs, {
        x: (index) => Math.cos((index / 8) * Math.PI * 2) * (16 + (index % 3) * 7),
        y: (index) => Math.sin((index / 8) * Math.PI * 2) * (10 + (index % 3) * 4),
        opacity: 0,
        scale: 2.6,
        duration: 0.46,
        ease: 'power2.out'
      }, 0.76)
  })

  return (
    <li
      ref={rowRef}
      className={
        'task-row' +
        (task.done ? ' is-done' : '') +
        (task.urgent ? ' is-urgent' : '') +
        (focused ? ' is-found' : '') +
        (selectedDay && isSameDay(task.dueAt, selectedDay) ? ' is-flagged' : '')
      }
      data-task-id={task.id}
    >
      <button
        type="button"
        className="task-check"
        role="checkbox"
        aria-checked={task.done}
        aria-label={(task.done ? 'Reopen ' : 'Complete ') + task.title}
        onClick={toggle}
      >
        <span className="task-check__box" aria-hidden="true">
          <svg viewBox="0 0 16 16" fill="none">
            <path d="M3.2 8.4l3 3.1 6.4-7" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
      </button>

      <div className="task-main">
        <div className="task-title-wrap">
          <span className="task-title-box" ref={wrapRef}>
            <span ref={textRef} className="task-title">{task.title}</span>
            <svg className="task-ink" viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true">
              <path ref={strokeRef} d="M1 5.2C17 2.4 29 6.6 43 4.3S70 2.2 99 4.8" pathLength="1" />
            </svg>
            <span ref={lensRef} className="case-lens" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none">
                <circle cx="10.2" cy="10.2" r="6.4" stroke="currentColor" strokeWidth="1.5" />
                <path d="M14.8 14.8 20.5 20.5" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" />
                <path d="M6.4 8.1c1-1.9 3-3 5-2.6" stroke="currentColor" strokeWidth="0.9" strokeLinecap="round" opacity=".5" />
              </svg>
            </span>
            <span className="case-puffs" ref={puffRef} aria-hidden="true">
              {[0, 1, 2, 3, 4, 5, 6, 7].map((index) => <i className="case-puff" key={index} />)}
            </span>
            <span ref={stampRef} className="case-stamp" aria-hidden="true">CASE SOLVED</span>
          </span>
          {task.urgent && <span className="stamp stamp--urgent">URGENT</span>}
        </div>
        {task.note && <p className="task-note"><span aria-hidden="true">↳</span> {task.note}</p>}
        {/* The line's own repeat, readable at a glance and changeable here. */}
        <label className={'task-repeat' + (task.repeat ? ' is-on' : '')}>
          <Repeat size={8} strokeWidth={2.1} aria-hidden="true" />
          <select
            value={choiceFromRepeat(task.repeat)}
            onChange={(event) => onRepeat?.(task.id, event.target.value)}
            aria-label={'How often ' + task.title + ' repeats'}
            title="How often this line repeats"
          >
            {REPEAT_CHOICES.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
            <option value="" hidden>Custom</option>
          </select>
        </label>
        <SubtaskList
          task={task}
          onAdd={onAddSubtask}
          onToggle={onToggleSubtask}
          onUpdate={onUpdateSubtask}
          onDelete={onDeleteSubtask}
          onToggleOpen={onToggleSubtasksOpen}
        />
      </div>

      <div className="task-side">
        <span className="task-time">{fmtTime(task.dueAt, hour12)}</span>
        <span className="task-tools">
          <button
            type="button"
            className={'task-tool' + (task.urgent ? ' is-on' : '')}
            aria-label={task.urgent ? 'Remove importance from ' + task.title : 'Mark ' + task.title + ' important'}
            aria-pressed={task.urgent}
            title={task.urgent ? 'Not important' : 'Mark important'}
            onClick={() => onUrgent?.(task.id)}
          >
            <Flag size={10} strokeWidth={1.9} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="task-tool task-tool--delete"
            aria-label={'Delete ' + task.title}
            title="Delete entry"
            onClick={() => onDelete?.(task.id)}
          >
            <X size={11} strokeWidth={1.9} aria-hidden="true" />
          </button>
        </span>
      </div>
    </li>
  )
}

export default function TaskManager({
  tasks, onToggle, onAdd, onUrgent, onDelete, onRepeat,
  onAddSubtask, onToggleSubtask, onUpdateSubtask, onDeleteSubtask, onToggleSubtasksOpen,
  selectedDay, showCompleted = true, hour12 = false,
  quickAddSignal = 0, focusTaskId = null
}) {
  const [composerOpen, setComposerOpen] = useState(false)
  const [draft, setDraft] = useState(blankDraft)
  const groups = useMemo(
    () => groupTasks(showCompleted ? tasks : tasks.filter((task) => !task.done)),
    [tasks, showCompleted]
  )
  const alive = tasks.filter((task) => !task.deleted)
  const done = alive.filter((task) => task.done).length
  const total = alive.length
  const sheetRef = useRef(null)
  const { contextSafe } = useGSAP({ scope: sheetRef })

  const settle = contextSafe(() => {
    gsap.fromTo(sheetRef.current,
      { rotate: -0.55, y: -3 },
      { rotate: 0, y: 0, duration: 1.15, ease: 'elastic.out(1, 0.55)' }
    )
  })

  useGSAP(() => { settle() }, { scope: sheetRef })

  // Ctrl/⌘+K lands here with the composer already open, cursor in the title.
  useEffect(() => {
    if (!quickAddSignal) return
    setDraft(blankDraft())
    setComposerOpen(true)
  }, [quickAddSignal])

  // A clicked reminder names its line; bring it into view with the row marked.
  useEffect(() => {
    if (!focusTaskId) return
    const row = sheetRef.current?.querySelector('[data-task-id="' + focusTaskId + '"]')
    row?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [focusTaskId])

  const openComposer = () => {
    setDraft(blankDraft())
    setComposerOpen(true)
  }

  const patch = (value) => setDraft((current) => ({ ...current, ...value }))

  const submit = (event) => {
    event.preventDefault()
    const title = draft.title.trim()
    if (!title) return
    const lead = Number(draft.lead)
    const dueAt = draftToTimestamp(draft.date, draft.time)
    onAdd?.({
      title,
      dueAt,
      note: draft.note.trim(),
      urgent: draft.urgent,
      // A repeat makes the line a series; the form files the first occurrence.
      repeat: repeatFromChoice(draft.repeat, dueAt),
      remindBefore: Number.isFinite(lead) && lead > 0 ? [lead] : null
    })
    setComposerOpen(false)
    setDraft(blankDraft())
  }

  return (
    <section className="clipboard" aria-label="Task manager on a leather clipboard">
      <div className="clipboard__board" ref={sheetRef}>
        <span className="clip clipboard__grip" aria-hidden="true">
          <svg viewBox="0 0 54 112" fill="none">
            <defs>
              <linearGradient id="clipBrass" x1="6" y1="8" x2="47" y2="106" gradientUnits="userSpaceOnUse">
                <stop stopColor="#E4C887" />
                <stop offset=".42" stopColor="#B48B43" />
                <stop offset="1" stopColor="#6E5225" />
              </linearGradient>
            </defs>
            <rect x="12" y="4" width="30" height="22" rx="5" fill="url(#clipBrass)" stroke="#4F3A18" strokeWidth="1.1" />
            <path d="M20 28v58c0 8 5 13 7 13s7-5 7-13V38" stroke="url(#clipBrass)" strokeWidth="4.4" strokeLinecap="round" />
            <path d="M20 86c0 9 7 14 7 14s7-5 7-14" fill="none" stroke="#7A5B2A" strokeWidth="1" opacity=".65" />
            <circle cx="27" cy="10" r="2" fill="#3B2A12" opacity=".6" />
          </svg>
        </span>

        <span className="brass-corner brass-corner--tl" aria-hidden="true" />
        <span className="brass-corner brass-corner--tr" aria-hidden="true" />
        <span className="brass-corner brass-corner--bl" aria-hidden="true" />
        <span className="brass-corner brass-corner--br" aria-hidden="true" />

        <div className="parchment task-sheet">
          <span className="paper-stain paper-stain--a" aria-hidden="true" />
          <span className="paper-stain paper-stain--b" aria-hidden="true" />

          <header className="task-sheet__head">
            <h1 className="task-sheet__title">TASK MANAGER</h1>
            <p className="task-sheet__sub">FOCUS. PRIORITIZE. GET IT DONE.</p>
            <div className="task-sheet__count-row">
              <span className="task-sheet__count" aria-label={done + ' of ' + total + ' tasks complete'}>
                {String(done).padStart(2, '0')} / {String(total).padStart(2, '0')} filed
              </span>
              <button
                type="button"
                className={'task-add' + (composerOpen ? ' is-open' : '')}
                onClick={composerOpen ? () => setComposerOpen(false) : openComposer}
                aria-expanded={composerOpen}
              >
                {composerOpen ? <X size={10} aria-hidden="true" /> : <Plus size={10} aria-hidden="true" />}
                {composerOpen ? 'Close' : 'New entry'}
              </button>
            </div>
          </header>

          {composerOpen && (
            <form className="task-composer" onSubmit={submit} aria-label="New task">
              <div className="task-composer__head">
                <span>NEW ENTRY</span>
                <span className="task-composer__hint">filed in your own hand</span>
              </div>
              <input
                className="task-composer__title"
                type="text"
                placeholder="What needs doing?"
                value={draft.title}
                onChange={(event) => patch({ title: event.target.value })}
                aria-label="Task title"
                autoFocus
                maxLength={90}
              />
              <div className="task-composer__row">
                <label className="task-composer__field">
                  <span>DATE</span>
                  <input type="date" value={draft.date} onChange={(event) => patch({ date: event.target.value })} required />
                </label>
                <label className="task-composer__field">
                  <span>TIME</span>
                  <input type="time" value={draft.time} onChange={(event) => patch({ time: event.target.value })} required />
                </label>
                <label className="task-composer__field">
                  <span>REMIND</span>
                  <select value={draft.lead} onChange={(event) => patch({ lead: event.target.value })}>
                    <option value="0">At the due time</option>
                    <option value="5">5 min before</option>
                    <option value="10">10 min before</option>
                    <option value="30">30 min before</option>
                    <option value="60">1 hour before</option>
                    <option value="1440">1 day before</option>
                  </select>
                </label>
                <label className="task-composer__field task-composer__field--repeat">
                  <span>REPEAT</span>
                  <select value={draft.repeat} onChange={(event) => patch({ repeat: event.target.value })}>
                    {REPEAT_CHOICES.map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  className={'task-flag' + (draft.urgent ? ' is-on' : '')}
                  aria-pressed={draft.urgent}
                  onClick={() => patch({ urgent: !draft.urgent })}
                >
                  <Flag size={10} aria-hidden="true" /> URGENT
                </button>
              </div>
              <div className="task-composer__row task-composer__row--last">
                <input
                  className="task-composer__note"
                  type="text"
                  placeholder="A note for the margin (optional)"
                  value={draft.note}
                  onChange={(event) => patch({ note: event.target.value })}
                  aria-label="Task note"
                  maxLength={120}
                />
                <button type="submit" className="ink-btn ink-btn--solid" disabled={!draft.title.trim()}>
                  File it
                </button>
              </div>
            </form>
          )}

          <div className="task-groups">
            {groups.map((group) => (
              <section className="task-group" key={group.id} aria-label={group.label}>
                <h2 className="task-group__label"><span aria-hidden="true">—</span>{group.label}<span aria-hidden="true">—</span></h2>
                <ul className="task-list">
                  {group.items.map((task) => (
                    <TaskRow
                      key={task.id}
                      task={task}
                      onToggle={onToggle}
                      onUrgent={onUrgent}
                      onDelete={onDelete}
                      selectedDay={selectedDay}
                      hour12={hour12}
                      focused={focusTaskId === task.id}
                      onAddSubtask={onAddSubtask}
                      onToggleSubtask={onToggleSubtask}
                      onUpdateSubtask={onUpdateSubtask}
                      onDeleteSubtask={onDeleteSubtask}
                      onToggleSubtasksOpen={onToggleSubtasksOpen}
                    />
                  ))}
                  {!group.items.length && <li className="task-empty">nothing written here</li>}
                </ul>
              </section>
            ))}
          </div>

          <footer className="task-sheet__foot">
            <span className="task-sheet__foxing" aria-hidden="true" />
            <p className="hand">Shadows of detectives<br />lean over every<br />unsolved page.</p>
          </footer>
        </div>
      </div>
    </section>
  )
}
