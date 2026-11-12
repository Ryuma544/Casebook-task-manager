// One task row, shared by the list and the calendar day panel. Rows are
// created once and then updated in place, so the 30s tick never re-renders.

import { esc, icon } from './dom.js'
import { fmtDue, fmtElapsed, fmtFull } from '../dates.js'
import { describeRepeat } from '../recurrence.js'
import { PRIORITY_LABELS } from '../model.js'
import { SNOOZE_CHOICES, snoozeUntilFor } from '../reminders/plan.js'

export { SNOOZE_CHOICES, snoozeUntilFor }

function dueLabel(task, now, hour12) {
  if (task.done) {
    const since = now - (task.doneAt || task.dueAt)
    const text = fmtElapsed(since)
    return text === 'just now' ? 'just now' : text + ' ago'
  }
  return fmtDue(task.dueAt, now, hour12)
}

function dueClasses(task, now) {
  if (task.done) return ''
  if (task.dueAt < now) return ' is-overdue'
  if (task.dueAt - now <= 3600000) return ' is-soon'
  return ''
}

export function taskMetaText(task) {
  const parts = []
  if (task.repeat) parts.push(describeRepeat(task.repeat))
  if (task.priority !== 'none') parts.push(PRIORITY_LABELS[task.priority] + ' priority')
  return parts.join(' · ')
}

function metaSignature(task) {
  return [task.repeat ? describeRepeat(task.repeat) : '', task.priority, task.tags.join(','), task.seriesId || ''].join('|')
}

export function createTaskRow(task, ctx = {}) {
  const li = document.createElement('li')
  li.className = 'task'
  li.dataset.id = task.id

  const checkLabel = task.done
    ? 'Mark "' + task.title + '" as not done'
    : 'Mark "' + task.title + '" as done'

  li.innerHTML =
    '<span class="task-accent" aria-hidden="true"></span>' +
    '<button type="button" class="task-check" role="checkbox" aria-checked="' + String(task.done) + '" ' +
      'data-act="toggle" aria-label="' + esc(checkLabel) + '">' +
      '<span class="task-check__box">' + icon('check', 12) + '</span>' +
    '</button>' +
    '<div class="task-body">' +
      '<div class="task-line">' +
        '<span class="task-title"></span>' +
        '<time class="task-due"></time>' +
      '</div>' +
      '<p class="task-meta" hidden></p>' +
      '<p class="task-note" hidden></p>' +
    '</div>' +
    '<div class="task-actions">' +
      '<button type="button" class="icon-btn icon-btn--sm" data-act="menu" data-tip="Actions" ' +
        'aria-haspopup="menu" aria-expanded="false" aria-label="Actions for this task">' + icon('more', 16) + '</button>' +
    '</div>'

  updateTaskRow(li, task, ctx)
  return li
}

export function updateTaskRow(li, task, ctx = {}) {
  const now = ctx.now || Date.now()
  const hour12 = ctx.hour12 !== false
  const done = !!task.done

  li.classList.toggle('is-done', done)
  li.classList.toggle('is-priority-high', task.priority === 'high')
  li.classList.toggle('is-priority-med', task.priority === 'med')
  li.dataset.priority = task.priority || 'none'
  li.dataset.series = task.seriesId || ''

  const check = li.querySelector('.task-check')
  check.setAttribute('aria-checked', String(done))
  check.setAttribute('aria-label', done ? 'Mark "' + task.title + '" as not done' : 'Mark "' + task.title + '" as done')

  li.querySelector('.task-title').textContent = task.title

  const due = li.querySelector('.task-due')
  due.textContent = dueLabel(task, now, hour12)
  due.className = 'task-due' + dueClasses(task, now)
  const dueTime = done ? task.doneAt || task.dueAt : task.dueAt
  due.setAttribute('datetime', new Date(dueTime).toISOString())
  due.title = fmtFull(dueTime, hour12)
  due.dataset.dueAt = String(task.dueAt)
  due.dataset.doneAt = task.doneAt ? String(task.doneAt) : ''
  due.dataset.hour12 = hour12 ? '1' : '0'

  const meta = li.querySelector('.task-meta')
  const signature = metaSignature(task)
  if (li.dataset.metaSig !== signature) {
    li.dataset.metaSig = signature
    const bits = []
    if (task.repeat) {
      bits.push('<span class="task-repeat">' + icon('repeat', 12) + esc(describeRepeat(task.repeat)) + '</span>')
    }
    if (task.priority !== 'none') {
      bits.push('<span class="priority-badge priority-' + esc(task.priority) + '">' + esc(PRIORITY_LABELS[task.priority]) + '</span>')
    }
    task.tags.forEach((tag) => {
      bits.push('<span class="tag-chip tag-chip--sm">#' + esc(tag) + '</span>')
    })
    meta.innerHTML = bits.join('')
    meta.hidden = bits.length === 0
  }

  const note = li.querySelector('.task-note')
  note.textContent = task.note || ''
  note.hidden = !task.note

  const menuButton = li.querySelector('[data-act="menu"]')
  menuButton.setAttribute('aria-label', 'Actions for "' + task.title + '"')
}

// The 30s tick: only time text and colour classes change, never the DOM tree.
export function refreshTimeLabels(root, now = Date.now()) {
  root.querySelectorAll('.task-due[data-due-at]').forEach((node) => {
    const dueAt = Number(node.dataset.dueAt)
    const doneAt = Number(node.dataset.doneAt || 0)
    if (!Number.isFinite(dueAt)) return
    const hour12 = node.dataset.hour12 !== '0'
    const done = node.closest('.task')?.classList.contains('is-done')
    if (done && doneAt) {
      const elapsed = fmtElapsed(now - doneAt)
      node.textContent = elapsed === 'just now' ? 'just now' : elapsed + ' ago'
      node.className = 'task-due'
    } else {
      node.textContent = fmtDue(dueAt, now, hour12)
      node.className = 'task-due' + (dueAt < now ? ' is-overdue' : dueAt - now <= 3600000 ? ' is-soon' : '')
    }
  })
}

/* ==========================================================================
   Row action menu (snooze options, edit, delete)
   ========================================================================== */

let openMenu = null

export function closeRowMenu({ restoreFocus = false } = {}) {
  if (!openMenu) return
  const { element, anchor, cleanup, onClose } = openMenu
  openMenu = null
  cleanup()
  element.remove()
  anchor?.setAttribute('aria-expanded', 'false')
  if (restoreFocus) anchor?.focus()
  onClose?.()
}

export function openRowMenu(anchor, task, handlers = {}) {
  closeRowMenu()

  const menu = document.createElement('div')
  menu.className = 'menu'
  menu.setAttribute('role', 'menu')
  menu.setAttribute('aria-label', 'Task actions')
  menu.innerHTML =
    '<p class="menu-label">Snooze</p>' +
    SNOOZE_CHOICES.map((choice) =>
      '<button type="button" role="menuitem" class="menu-item" data-snooze="' + esc(choice.value) + '">' +
        icon('clock', 15) + '<span>' + esc(choice.label) + '</span></button>'
    ).join('') +
    '<div class="menu-sep" role="separator"></div>' +
    '<button type="button" role="menuitem" class="menu-item" data-act="edit">' + icon('pencil', 15) + '<span>Edit</span></button>' +
    (task.done
      ? '<button type="button" role="menuitem" class="menu-item" data-act="reopen">' + icon('undo', 15) + '<span>Mark not done</span></button>'
      : '') +
    '<button type="button" role="menuitem" class="menu-item is-danger" data-act="delete">' + icon('trash', 15) + '<span>Delete</span></button>'

  document.body.appendChild(menu)
  anchor.setAttribute('aria-expanded', 'true')

  const rect = anchor.getBoundingClientRect()
  const width = menu.offsetWidth
  const height = menu.offsetHeight
  let left = rect.right - width
  let top = rect.bottom + 6
  if (left < 8) left = 8
  if (left + width > window.innerWidth - 8) left = window.innerWidth - width - 8
  if (top + height > window.innerHeight - 8) top = Math.max(8, rect.top - height - 6)
  menu.style.left = left + 'px'
  menu.style.top = top + 'px'

  const items = Array.from(menu.querySelectorAll('.menu-item'))
  items[0]?.focus()

  function onKey(event) {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      closeRowMenu({ restoreFocus: true })
      return
    }
    if (event.key === 'Tab') {
      closeRowMenu()
      return
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    const index = items.indexOf(document.activeElement)
    const next = event.key === 'ArrowDown'
      ? (index + 1) % items.length
      : (index - 1 + items.length) % items.length
    items[next]?.focus()
  }

  function onPointer(event) {
    if (menu.contains(event.target) || anchor.contains(event.target)) return
    closeRowMenu()
  }

  function onScroll(event) {
    if (menu.contains(event.target)) return
    closeRowMenu()
  }

  menu.addEventListener('click', (event) => {
    const button = event.target.closest('[data-snooze], [data-act]')
    if (!button) return
    event.stopPropagation()
    if (button.dataset.snooze !== undefined) {
      const value = button.dataset.snooze === 'tomorrow' ? 'tomorrow' : Number(button.dataset.snooze)
      closeRowMenu({ restoreFocus: true })
      handlers.onSnooze?.(task, value)
      return
    }
    const act = button.dataset.act
    closeRowMenu({ restoreFocus: true })
    if (act === 'edit') handlers.onEdit?.(task)
    else if (act === 'delete') handlers.onDelete?.(task)
    else if (act === 'reopen') handlers.onToggle?.(task)
  })

  document.addEventListener('keydown', onKey, true)
  document.addEventListener('pointerdown', onPointer, true)
  window.addEventListener('scroll', onScroll, true)

  openMenu = {
    element: menu,
    anchor,
    onClose: handlers.onClose,
    cleanup() {
      document.removeEventListener('keydown', onKey, true)
      document.removeEventListener('pointerdown', onPointer, true)
      window.removeEventListener('scroll', onScroll, true)
    }
  }

  return { close: closeRowMenu }
}
