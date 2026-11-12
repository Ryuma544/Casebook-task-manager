// List view. Rows are reconciled by id (never innerHTML-replaced), so typing,
// ticking and filtering stay smooth with a thousand tasks.

import { $, $$, esc, icon, keyedChildren } from './dom.js'
import { createTaskRow, updateTaskRow, refreshTimeLabels, openRowMenu } from './taskRow.js'
import { parseTaskInput } from '../parser.js'
import { defaultDue, toLocalInput, fromLocalInput, fmtDue, fmtFull, fmtDayShort, fmtTime, isSameDay, startOfDay, setTimeOfDay } from '../dates.js'
import { PRIORITY_RANK, PRIORITY_LABELS } from '../model.js'
import { describeRepeat } from '../recurrence.js'
import { announce } from './toast.js'

const GROUP_LABELS = { overdue: 'Overdue', today: 'Today', upcoming: 'Upcoming', done: 'Done' }
const GROUP_ORDER = ['overdue', 'today', 'upcoming', 'done']

export function createListView({ store, actions }) {
  const els = {
    form: $('#addForm'),
    input: $('#title'),
    chip: $('#parsedChip'),
    dueBtn: $('#dueBtn'),
    dueLabel: $('#dueLabel'),
    noteBtn: $('#noteBtn'),
    noteField: $('#noteField'),
    note: $('#note'),
    popover: $('#duePopover'),
    customWrap: $('#customWrap'),
    dueInput: $('#dueInput'),
    customSet: $('#customSet'),
    groups: $('#groups'),
    empty: $('#empty'),
    emptyText: $('#emptyText'),
    tabs: $$('.tab'),
    clearDone: $('#clearDone'),
    search: $('#searchInput'),
    priority: $('#priorityFilter'),
    sort: $('#sortSelect'),
    tagChips: $('#tagChips'),
    clearFilters: $('#clearFilters'),
    panel: $('#taskPanel')
  }

  const groupNodes = new Map()
  let composerDue = defaultDue()
  let ignoreParsed = false
  let searchTimer = null

  function ctx() {
    return { now: Date.now(), hour12: store.getSettings().hour12 }
  }

  function visibleTasks() {
    const settings = store.getSettings()
    const query = settings.search.trim().toLowerCase()
    let list = store.getTasks().filter((task) => !task.deletedAt)

    if (settings.filter === 'active') list = list.filter((task) => !task.done)
    else if (settings.filter === 'done') list = list.filter((task) => task.done)

    if (query) {
      list = list.filter((task) =>
        (task.title + ' ' + task.note + ' ' + task.tags.join(' ')).toLowerCase().includes(query)
      )
    }
    if (settings.tagFilter.length) {
      list = list.filter((task) => settings.tagFilter.every((tag) => task.tags.includes(tag)))
    }
    if (settings.priorityFilter !== 'all') {
      list = list.filter((task) => task.priority === settings.priorityFilter)
    }

    const sort = settings.sort
    return list.sort((a, b) => {
      if (a.done !== b.done) return a.done ? 1 : -1
      if (sort === 'priority') {
        const rank = PRIORITY_RANK[b.priority] - PRIORITY_RANK[a.priority]
        if (rank) return rank
      }
      if (sort === 'created') return b.createdAt - a.createdAt
      if (a.done && b.done && a.doneAt && b.doneAt) return b.doneAt - a.doneAt
      return a.dueAt - b.dueAt
    })
  }

  function groupOf(task, now) {
    if (task.done) return 'done'
    if (task.dueAt < now) return 'overdue'
    if (startOfDay(task.dueAt) === startOfDay(now)) return 'today'
    return 'upcoming'
  }

  function buildGroups() {
    GROUP_ORDER.forEach((id) => {
      const section = document.createElement('section')
      section.className = 'group'
      section.dataset.group = id
      section.innerHTML =
        '<h2 class="group-title" id="group-' + id + '">' + GROUP_LABELS[id] +
        '<span class="group-count"></span></h2>' +
        '<ul class="task-list" role="list" aria-labelledby="group-' + id + '"></ul>'
      els.groups.appendChild(section)
      groupNodes.set(id, {
        section,
        list: section.querySelector('ul'),
        count: section.querySelector('.group-count')
      })
    })
  }

  function renderTabs() {
    const all = store.getTasks().filter((task) => !task.deletedAt)
    const activeCount = all.filter((task) => !task.done).length
    const doneCount = all.length - activeCount
    const counts = { active: activeCount, all: all.length, done: doneCount }
    const filter = store.getSettings().filter

    els.tabs.forEach((tab) => {
      const count = counts[tab.dataset.filter] ?? 0
      const countEl = tab.querySelector('.tab-count')
      countEl.textContent = String(count)
      countEl.hidden = count === 0
      const selected = filter === tab.dataset.filter
      tab.setAttribute('aria-selected', String(selected))
      tab.tabIndex = selected ? 0 : -1
    })
    els.panel.setAttribute('aria-labelledby', 'tab-' + filter)
    els.clearDone.hidden = doneCount === 0
  }

  function renderTagChips() {
    const counts = new Map()
    store.getTasks().forEach((task) => {
      if (task.deletedAt) return
      task.tags.forEach((tag) => counts.set(tag, (counts.get(tag) || 0) + 1))
    })
    const settings = store.getSettings()
    const tags = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 24)
    const hasFilters = settings.tagFilter.length > 0 || settings.priorityFilter !== 'all' || settings.search !== ''
    els.clearFilters.hidden = !hasFilters

    if (!tags.length) {
      els.tagChips.hidden = true
      els.tagChips.innerHTML = ''
      return
    }
    els.tagChips.hidden = false
    els.tagChips.innerHTML =
      '<span class="tag-row-label">Tags</span>' +
      tags.map(([tag, count]) => {
        const active = settings.tagFilter.includes(tag)
        return '<button type="button" class="tag-chip" data-tag="' + esc(tag) + '" aria-pressed="' +
          String(active) + '">#' + esc(tag) + '<span class="tag-count">' + count + '</span></button>'
      }).join('')
  }

  function render() {
    renderTabs()
    renderTagChips()

    const now = Date.now()
    const settings = store.getSettings()
    const hour12 = settings.hour12
    const tasks = visibleTasks()

    const buckets = { overdue: [], today: [], upcoming: [], done: [] }
    tasks.forEach((task) => buckets[groupOf(task, now)].push(task))

    const viewCtx = { now, hour12 }
    let visible = 0
    for (const id of GROUP_ORDER) {
      const node = groupNodes.get(id)
      const items = buckets[id]
      visible += items.length
      node.section.hidden = items.length === 0
      node.count.textContent = String(items.length)
      keyedChildren(node.list, items, {
        key: (task) => task.id,
        create: (task) => createTaskRow(task, viewCtx),
        update: (el, task) => updateTaskRow(el, task, viewCtx)
      })
    }

    els.empty.hidden = visible > 0
    if (visible === 0) {
      const total = store.getTasks().filter((task) => !task.deletedAt).length
      els.emptyText.textContent = total === 0
        ? 'No tasks yet'
        : settings.filter === 'done'
          ? 'Nothing completed yet'
          : 'No tasks match these filters'
    }

    els.search.value = settings.search
    els.priority.value = settings.priorityFilter
    els.sort.value = settings.sort
  }

  /* Composer ------------------------------------------------------------- */

  function renderDueLabel() {
    els.dueLabel.textContent = fmtDue(composerDue, Date.now(), store.getSettings().hour12)
    els.dueBtn.title = 'Due ' + fmtFull(composerDue, store.getSettings().hour12)
    els.dueBtn.setAttribute('aria-label', 'Due ' + fmtFull(composerDue, store.getSettings().hour12) + '. Choose a different date')
  }

  function renderPreview() {
    const value = els.input.value
    const clear = () => {
      els.chip.hidden = true
      els.chip.innerHTML = ''
      renderDueLabel()
    }
    if (ignoreParsed || !value.trim()) {
      clear()
      return
    }
    const parsed = parseTaskInput(value, { now: Date.now() })
    const hasAnything = parsed.matched.date || parsed.matched.time || parsed.matched.repeat ||
      parsed.matched.tags || parsed.matched.priority
    if (!hasAnything) {
      clear()
      return
    }

    const hour12 = store.getSettings().hour12
    const chips = []

    if (parsed.dueAt) {
      const today = isSameDay(parsed.dueAt, Date.now())
      chips.push({
        kind: 'date',
        icon: 'calendar',
        text: today ? 'Today' : fmtDayShort(parsed.dueAt)
      })
      chips.push({ kind: 'time', icon: 'clock', text: fmtTime(parsed.dueAt, hour12) })
      els.dueLabel.textContent = fmtDue(parsed.dueAt, Date.now(), hour12)
      els.dueBtn.title = 'Due ' + fmtFull(parsed.dueAt, hour12)
    }
    if (parsed.repeat) {
      chips.push({ kind: 'repeat', icon: 'repeat', text: describeRepeat(parsed.repeat) })
    }
    if (parsed.priority !== 'none') {
      chips.push({
        kind: 'priority-' + parsed.priority,
        icon: 'flag',
        text: PRIORITY_LABELS[parsed.priority] + ' priority'
      })
    }
    parsed.tags.forEach((tag) => {
      chips.push({ kind: 'tag', icon: 'tag', text: '#' + tag })
    })

    els.chip.hidden = false
    els.chip.innerHTML = chips.map((chip) =>
      '<span class="parsed-chip parsed-chip--' + chip.kind + '">' +
        icon(chip.icon, 12) + '<span>' + esc(chip.text) + '</span>' +
      '</span>'
    ).join('') +
      '<span class="parsed-chip parsed-chip--hint">Esc to ignore</span>'

    els.chip.title = 'Click or press Escape to ignore the parsed details'
    els.chip.setAttribute('aria-label', 'Parsed: ' + chips.map((chip) => chip.text).join(', ') + '. Click to ignore.')
  }

  function openPopover() {
    els.popover.hidden = false
    els.dueBtn.setAttribute('aria-expanded', 'true')
    els.customWrap.hidden = true
    els.dueInput.value = toLocalInput(composerDue)
    els.dueInput.min = toLocalInput(Date.now())
    els.popover.querySelector('.popover-option')?.focus()
    document.addEventListener('pointerdown', onOutsidePointer, true)
  }

  function closePopover(returnFocus) {
    if (els.popover.hidden) return
    els.popover.hidden = true
    els.customWrap.hidden = true
    els.dueBtn.setAttribute('aria-expanded', 'false')
    document.removeEventListener('pointerdown', onOutsidePointer, true)
    if (returnFocus) els.dueBtn.focus()
  }

  function onOutsidePointer(event) {
    if (els.popover.contains(event.target) || els.dueBtn.contains(event.target)) return
    closePopover(false)
  }

  function presetTime(preset) {
    if (preset === 'tomorrow') {
      const d = new Date()
      d.setDate(d.getDate() + 1)
      d.setHours(9, 0, 0, 0)
      return d.getTime()
    }
    return Date.now() + (parseInt(preset, 10) || 60) * 60000
  }

  async function submitComposer(event) {
    event.preventDefault()
    const raw = els.input.value.trim()
    if (!raw) {
      els.input.focus()
      return
    }

    const parsed = ignoreParsed ? null : parseTaskInput(raw, { now: Date.now() })
    const title = parsed && parsed.title ? parsed.title : raw
    const dueAt = parsed && parsed.dueAt ? parsed.dueAt : composerDue

    await store.addTask({
      title,
      dueAt,
      note: els.note.value.trim(),
      tags: parsed ? parsed.tags : [],
      priority: parsed ? parsed.priority : 'none',
      repeat: parsed ? parsed.repeat : null,
      remindBefore: null
    })

    els.form.reset()
    els.noteField.hidden = true
    els.noteBtn.setAttribute('aria-expanded', 'false')
    els.chip.hidden = true
    els.chip.innerHTML = ''
    ignoreParsed = false
    composerDue = defaultDue()
    renderDueLabel()
    els.input.focus()
    announce('Task added')
  }

  function resetComposer() {
    els.form.reset()
    els.noteField.hidden = true
    els.noteBtn.setAttribute('aria-expanded', 'false')
    els.chip.hidden = true
    ignoreParsed = false
    composerDue = defaultDue()
    renderDueLabel()
  }

  function prefillForDay(dayTs) {
    const now = Date.now()
    const today = startOfDay(now) === startOfDay(dayTs)
    const base = today ? Math.max(Date.now() + 3600000, setTimeOfDay(dayTs, 9, 0)) : setTimeOfDay(dayTs, 9, 0)
    composerDue = base
    ignoreParsed = false
    renderDueLabel()
    document.getElementById('view-list')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    setTimeout(() => els.input.focus(), 60)
  }

  /* Events --------------------------------------------------------------- */

  function bindComposer() {
    els.form.addEventListener('submit', submitComposer)

    let previewTimer = null
    els.input.addEventListener('input', () => {
      ignoreParsed = false
      clearTimeout(previewTimer)
      previewTimer = setTimeout(renderPreview, 120)
    })

    els.input.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return
      if (els.chip.hidden) return
      event.preventDefault()
      ignoreParsed = true
      els.chip.hidden = true
      renderDueLabel()
      announce('Parsed details ignored')
    })

    els.chip.addEventListener('click', () => {
      ignoreParsed = true
      els.chip.hidden = true
      renderDueLabel()
      announce('Parsed details ignored')
      els.input.focus()
    })

    els.noteBtn.addEventListener('click', () => {
      const open = els.noteField.hidden
      els.noteField.hidden = !open
      els.noteBtn.setAttribute('aria-expanded', String(open))
      if (open) els.note.focus()
    })

    els.dueBtn.addEventListener('click', () => {
      if (els.popover.hidden) openPopover()
      else closePopover(true)
    })

    els.popover.addEventListener('click', (event) => {
      const option = event.target.closest('[data-preset]')
      if (!option) return
      const preset = option.dataset.preset
      if (preset === 'custom') {
        els.customWrap.hidden = false
        els.dueInput.focus()
        return
      }
      composerDue = presetTime(preset)
      renderDueLabel()
      closePopover(true)
    })

    els.customSet.addEventListener('click', () => {
      const ts = fromLocalInput(els.dueInput.value)
      if (ts === null) {
        els.dueInput.focus()
        return
      }
      composerDue = ts
      renderDueLabel()
      closePopover(true)
    })

    els.dueInput.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter') return
      event.preventDefault()
      els.customSet.click()
    })
  }

  function bindFilters() {
    els.tabs.forEach((tab, index) => {
      tab.addEventListener('click', () => {
        store.setSettings({ filter: tab.dataset.filter })
      })
      tab.addEventListener('keydown', (event) => {
        if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
        event.preventDefault()
        const direction = event.key === 'ArrowRight' ? 1 : -1
        const next = els.tabs[(index + direction + els.tabs.length) % els.tabs.length]
        next.focus()
        store.setSettings({ filter: next.dataset.filter })
      })
    })

    els.clearDone.addEventListener('click', () => {
      const done = store.getTasks().filter((task) => task.done && !task.deletedAt)
      actions.clearDone(done)
    })

    els.search.addEventListener('input', () => {
      clearTimeout(searchTimer)
      searchTimer = setTimeout(() => store.setSettings({ search: els.search.value }), 140)
    })

    els.priority.addEventListener('change', () => store.setSettings({ priorityFilter: els.priority.value }))
    els.sort.addEventListener('change', () => store.setSettings({ sort: els.sort.value }))

    els.tagChips.addEventListener('click', (event) => {
      const button = event.target.closest('[data-tag]')
      if (!button) return
      const tag = button.dataset.tag
      const current = store.getSettings().tagFilter
      const next = current.includes(tag) ? current.filter((item) => item !== tag) : [...current, tag]
      store.setSettings({ tagFilter: next })
    })

    els.clearFilters.addEventListener('click', () => {
      els.search.value = ''
      store.setSettings({ search: '', tagFilter: [], priorityFilter: 'all' })
    })
  }

  function bindRows() {
    els.groups.addEventListener('click', (event) => {
      const button = event.target.closest('[data-act]')
      if (!button) return
      const row = button.closest('.task')
      const task = row && store.find(row.dataset.id)
      if (!task) return

      const act = button.dataset.act
      if (act === 'toggle') {
        actions.toggle(task)
      } else if (act === 'menu') {
        openRowMenu(button, task, {
          onSnooze: (item, value) => actions.snooze(item, value),
          onEdit: (item) => actions.edit(item),
          onDelete: (item) => actions.remove(item),
          onToggle: (item) => actions.toggle(item)
        })
      }
    })

    els.groups.addEventListener('dblclick', (event) => {
      const body = event.target.closest('.task-body')
      if (!body) return
      const row = body.closest('.task')
      const task = row && store.find(row.dataset.id)
      if (task) actions.edit(task)
    })
  }

  function init() {
    buildGroups()
    bindComposer()
    bindFilters()
    bindRows()
    renderDueLabel()
    render()

    store.on('tasks', render)
    store.on('settings', render)
  }

  return {
    init,
    render,
    refreshLabels: (now) => refreshTimeLabels(els.groups, now),
    prefillForDay,
    resetComposer
  }
}
