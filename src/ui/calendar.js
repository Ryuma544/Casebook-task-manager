// Calendar view. Month grid (role=grid) plus a day panel that reuses the task
// row, so toggle/edit/snooze/delete behave exactly like the list. Recurring
// tasks show their future occurrences as read-only virtual rows.

import { esc, icon, keyedChildren } from '../ui/dom.js'
import { createTaskRow, updateTaskRow, refreshTimeLabels, openRowMenu } from './taskRow.js'
import {
  DAY,
  addMonths,
  fmtDayShort,
  fmtTime,
  isSameDay,
  monthGrid,
  monthLabel,
  setTimeOfDay,
  startOfDay,
  startOfMonth,
  weekdayLabels
} from '../dates.js'
import { occurrencesBetween } from '../recurrence.js'
import { parseTaskInput } from '../parser.js'
import { announce } from './toast.js'

export function createCalendarView({ store, actions }) {
  const root = document.getElementById('calendarView')
  let monthTs = startOfMonth(Date.now())
  let selectedTs = startOfDay(Date.now())
  let focusTs = selectedTs
  let grid = null
  let titleEl = null
  let detailHead = null
  let detailCount = null
  let detailList = null
  let detailEmpty = null
  let monthItems = new Map()

  function settings() {
    return store.getSettings()
  }

  function ctx() {
    return { now: Date.now(), hour12: settings().hour12 }
  }

  function buildShell() {
    root.innerHTML =
      '<div class="cal">' +
        '<div class="cal-head">' +
          '<h2 class="cal-title" id="calTitle"></h2>' +
          '<div class="cal-nav">' +
            '<button type="button" class="icon-btn" data-cal="prev" aria-label="Previous month">' + icon('chevronLeft', 16) + '</button>' +
            '<button type="button" class="btn btn-secondary btn-sm" data-cal="today">Today</button>' +
            '<button type="button" class="icon-btn" data-cal="next" aria-label="Next month">' + icon('chevronRight', 16) + '</button>' +
          '</div>' +
        '</div>' +
        '<div class="cal-grid" role="grid" aria-labelledby="calTitle"></div>' +
        '<div class="cal-legend" aria-hidden="true">' +
          '<span><i class="cal-dot cal-dot--p-high"></i>High</span>' +
          '<span><i class="cal-dot cal-dot--p-med"></i>Medium</span>' +
          '<span><i class="cal-dot cal-dot--p-low"></i>Low</span>' +
          '<span><i class="cal-dot cal-dot--done"></i>Done</span>' +
        '</div>' +
        '<section class="cal-detail cal-agenda" aria-label="Selected day">' +
          '<header class="cal-agenda-head">' +
            '<div class="cal-agenda-title">' +
              '<p class="cal-agenda-eyebrow">Agenda</p>' +
              '<h3 class="cal-detail-title" id="calDetailTitle"></h3>' +
            '</div>' +
            '<span class="cal-agenda-count" id="calDetailCount"></span>' +
          '</header>' +
          '<form class="cal-add" autocomplete="off">' +
            '<input class="input" name="quick" type="text" maxlength="200" aria-label="Add a task on the selected day">' +
            '<button type="submit" class="btn btn-primary btn-sm">Add</button>' +
          '</form>' +
          '<ul class="task-list cal-list" role="list"></ul>' +
          '<p class="cal-empty" hidden>Nothing on this day.</p>' +
        '</section>' +
      '</div>'

    grid = root.querySelector('.cal-grid')
    titleEl = root.querySelector('#calTitle')
    detailHead = root.querySelector('#calDetailTitle')
    detailCount = root.querySelector('#calDetailCount')
    detailList = root.querySelector('.cal-list')
    detailEmpty = root.querySelector('.cal-empty')

    root.querySelector('[data-cal="prev"]').addEventListener('click', () => shiftMonth(-1))
    root.querySelector('[data-cal="next"]').addEventListener('click', () => shiftMonth(1))
    root.querySelector('[data-cal="today"]').addEventListener('click', () => {
      monthTs = startOfMonth(Date.now())
      selectedTs = startOfDay(Date.now())
      focusTs = selectedTs
      render()
      announce('Today selected')
    })

    root.querySelector('.cal-add').addEventListener('submit', onQuickAdd)
    grid.addEventListener('click', onGridClick)
    grid.addEventListener('keydown', onGridKeydown)
    detailList.addEventListener('click', onDetailClick)
    detailList.addEventListener('dblclick', onDetailDblClick)
  }

  function shiftMonth(delta) {
    monthTs = startOfMonth(addMonths(monthTs, delta))
    const day = new Date(selectedTs).getDate()
    const dim = new Date(new Date(monthTs).getFullYear(), new Date(monthTs).getMonth() + 1, 0).getDate()
    selectedTs = new Date(new Date(monthTs).getFullYear(), new Date(monthTs).getMonth(), Math.min(day, dim)).getTime()
    focusTs = selectedTs
    render()
  }

  function collectItems() {
    const weeks = monthGrid(monthTs, settings().weekStart)
    const rangeStart = weeks[0][0].ts
    const rangeEnd = weeks[5][6].ts + DAY - 1
    const now = Date.now()
    const map = new Map()

    const push = (at, entry) => {
      const key = startOfDay(at)
      if (!map.has(key)) map.set(key, [])
      map.get(key).push(entry)
    }

    for (const task of store.getTasks()) {
      if (task.deletedAt) continue
      if (task.dueAt >= rangeStart && task.dueAt <= rangeEnd) {
        push(task.dueAt, { task, at: task.dueAt, virtual: false })
      }
      // Future occurrences of the series, including when the current one is
      // before the visible month.
      if (task.repeat && !task.done) {
        const list = occurrencesBetween(task.dueAt, task.repeat, Math.max(rangeStart, task.dueAt + 1), rangeEnd, 80)
        list.forEach((at) => push(at, { task, at, virtual: true }))
      }
    }

    map.forEach((items) => {
      items.sort((a, b) => a.at - b.at)
      items.forEach((item) => {
        item.state = item.task.done
          ? 'done'
          : item.at < now
            ? 'overdue'
            : item.at - now <= DAY
              ? 'soon'
              : 'normal'
      })
    })
    monthItems = map
  }

  function renderGrid() {
    const s = settings()
    const weeks = monthGrid(monthTs, s.weekStart)
    const labels = weekdayLabels(s.weekStart)
    const today = startOfDay(Date.now())

    let html = '<div class="cal-weekdays" role="row">' +
      labels.map((label) => '<div class="cal-weekday" role="columnheader" aria-label="' + label + '">' + esc(label) + '</div>').join('') +
      '</div>'

    weeks.forEach((week) => {
      html += '<div class="cal-week" role="row">'
      week.forEach((cell) => {
        const items = monthItems.get(cell.ts) || []
        const selected = cell.ts === selectedTs
        const isToday = cell.ts === today
        const dots = items.slice(0, 3).map((item) => {
          const tone = item.state === 'done'
            ? 'done'
            : item.task.priority && item.task.priority !== 'none'
              ? 'p-' + item.task.priority
              : item.state
          return '<span class="cal-dot cal-dot--' + tone + '"></span>'
        }).join('')
        const more = items.length > 3 ? '<span class="cal-more">+' + (items.length - 3) + '</span>' : ''
        const label = fmtDayShort(cell.ts) + (items.length ? ', ' + items.length + (items.length === 1 ? ' task' : ' tasks') : ', no tasks')

        html += '<button type="button" role="gridcell" class="cal-day' +
          (cell.inMonth ? '' : ' is-outside') +
          (selected ? ' is-selected' : '') +
          (isToday ? ' is-today' : '') +
          '" data-date="' + cell.ts + '" tabindex="' + (cell.ts === focusTs ? '0' : '-1') + '"' +
          ' aria-selected="' + String(selected) + '"' +
          (isToday ? ' aria-current="date"' : '') +
          ' aria-label="' + esc(label) + '">' +
          '<span class="cal-daynum">' + new Date(cell.ts).getDate() + '</span>' +
          '<span class="cal-dots" aria-hidden="true">' + dots + more + '</span>' +
        '</button>'
      })
      html += '</div>'
    })

    grid.innerHTML = html
    titleEl.textContent = monthLabel(monthTs)
  }

  function renderDetail() {
    detailHead.textContent = fmtDayShort(selectedTs) + (isSameDay(selectedTs, Date.now()) ? ' · Today' : '')
    const items = monthItems.get(selectedTs) || []
    const real = items.filter((item) => !item.virtual)
    const virtual = items.filter((item) => item.virtual)

    const rows = [
      ...real.map((item) => ({ key: item.task.id, kind: 'task', item })),
      ...virtual.map((item) => ({ key: 'v:' + item.task.id + ':' + item.at, kind: 'virtual', item }))
    ]

    const viewCtx = ctx()
    keyedChildren(detailList, rows, {
      key: (row) => row.key,
      create: (row) => row.kind === 'task' ? createTaskRow(row.item.task, viewCtx) : createVirtualRow(row.item),
      update: (el, row) => {
        if (row.kind === 'task') updateTaskRow(el, row.item.task, viewCtx)
        else updateVirtualRow(el, row.item)
      }
    })

    detailEmpty.hidden = rows.length > 0
    detailEmpty.textContent = rows.length ? '' : (real.length ? '' : 'Nothing on this day.')
    if (detailCount) {
      detailCount.textContent = rows.length
        ? rows.length + (rows.length === 1 ? ' task' : ' tasks')
        : 'Free'
      detailCount.classList.toggle('is-free', rows.length === 0)
    }
    root.querySelector('.cal-agenda')?.classList.toggle('is-empty', rows.length === 0)
  }

  function createVirtualRow(item) {
    const li = document.createElement('li')
    li.className = 'task task--virtual'
    li.dataset.key = 'v:' + item.task.id + ':' + item.at
    li.innerHTML =
      '<span class="task-virtual-mark" aria-hidden="true">' + icon('repeat', 14) + '</span>' +
      '<div class="task-body"><div class="task-line">' +
        '<span class="task-title"></span>' +
        '<time class="task-due"></time>' +
      '</div></div>'
    updateVirtualRow(li, item)
    return li
  }

  function updateVirtualRow(li, item) {
    li.querySelector('.task-title').textContent = item.task.title
    const time = li.querySelector('.task-due')
    time.textContent = fmtTime(item.at, settings().hour12)
    time.setAttribute('datetime', new Date(item.at).toISOString())
    li.setAttribute('aria-label', item.task.title + ', upcoming occurrence at ' + fmtTime(item.at, settings().hour12))
  }

  function render() {
    collectItems()
    renderGrid()
    renderDetail()
  }

  function selectDay(ts, { focus = false } = {}) {
    selectedTs = startOfDay(ts)
    focusTs = selectedTs
    if (startOfMonth(selectedTs) !== monthTs) monthTs = startOfMonth(selectedTs)
    render()
    if (focus) {
      const button = grid.querySelector('[data-date="' + selectedTs + '"]')
      button?.focus()
    }
  }

  function onGridClick(event) {
    const button = event.target.closest('[data-date]')
    if (!button) return
    selectDay(Number(button.dataset.date))
  }

  function onGridKeydown(event) {
    const button = event.target.closest('[data-date]')
    if (!button) return
    const current = Number(button.dataset.date)
    let next = null

    if (event.key === 'ArrowLeft') next = current - DAY
    else if (event.key === 'ArrowRight') next = current + DAY
    else if (event.key === 'ArrowUp') next = current - 7 * DAY
    else if (event.key === 'ArrowDown') next = current + 7 * DAY
    else if (event.key === 'Home') {
      const weekStart = settings().weekStart
      next = current - ((new Date(current).getDay() - weekStart + 7) % 7) * DAY
    } else if (event.key === 'End') {
      const weekStart = settings().weekStart
      next = current + (6 - ((new Date(current).getDay() - weekStart + 7) % 7)) * DAY
    } else if (event.key === 'PageUp' || event.key === 'PageDown') {
      event.preventDefault()
      const direction = event.key === 'PageUp' ? -1 : 1
      monthTs = startOfMonth(addMonths(monthTs, direction))
      const day = new Date(selectedTs).getDate()
      const dim = new Date(new Date(monthTs).getFullYear(), new Date(monthTs).getMonth() + 1, 0).getDate()
      selectedTs = new Date(new Date(monthTs).getFullYear(), new Date(monthTs).getMonth(), Math.min(day, dim)).getTime()
      focusTs = selectedTs
      render()
      grid.querySelector('[data-date="' + selectedTs + '"]')?.focus()
      return
    }

    if (next === null) return
    event.preventDefault()
    selectDay(next, { focus: true })
  }

  async function onQuickAdd(event) {
    event.preventDefault()
    const form = event.currentTarget
    const input = form.querySelector('input[name="quick"]')
    const raw = input.value.trim()
    if (!raw) {
      input.focus()
      return
    }
    const parsed = parseTaskInput(raw, { now: Date.now() })
    const dueAt = parsed.dueAt ?? setTimeOfDay(selectedTs, 9, 0)
    await store.addTask({
      title: parsed.title || raw,
      dueAt,
      tags: parsed.tags,
      priority: parsed.priority,
      repeat: parsed.repeat,
      remindBefore: null
    })
    form.reset()
    input.focus()
    announce('Task added on ' + fmtDayShort(selectedTs))
  }

  function onDetailClick(event) {
    const button = event.target.closest('[data-act]')
    if (!button) return
    const row = button.closest('.task')
    const task = row && store.find(row.dataset.id)
    if (!task) return
    if (button.dataset.act === 'toggle') actions.toggle(task)
    else if (button.dataset.act === 'menu') {
      openRowMenu(button, task, {
        onSnooze: (item, value) => actions.snooze(item, value),
        onEdit: (item) => actions.edit(item),
        onDelete: (item) => actions.remove(item),
        onToggle: (item) => actions.toggle(item)
      })
    }
  }

  function onDetailDblClick(event) {
    const body = event.target.closest('.task-body')
    if (!body) return
    const row = body.closest('.task')
    if (!row || row.classList.contains('task--virtual')) return
    const task = store.find(row.dataset.id)
    if (task) actions.edit(task)
  }

  function init() {
    buildShell()
    render()
    store.on('tasks', render)
    store.on('settings', render)
  }

  return {
    init,
    render,
    refreshLabels: (now) => refreshTimeLabels(detailList, now)
  }
}
