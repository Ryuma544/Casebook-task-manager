// Task editor. A native <dialog> so focus trapping, Esc and the backdrop come
// from the platform. Covers repeat rules, lead-time offsets and the
// "this task / all future" choice for series.

import { esc } from './dom.js'
import { toLocalInput, fromLocalInput, WEEKDAYS_SHORT, timeOfDay } from '../dates.js'
import { normalizeRepeat, describeRepeat } from '../recurrence.js'
import { PRIORITIES, PRIORITY_LABELS, normalizeTags } from '../model.js'
import { announce } from './toast.js'

const PRESET_OFFSETS = [0, 5, 10, 15, 30, 60, 120, 1440]

function offsetLabel(minutes) {
  if (minutes === 0) return 'At due'
  if (minutes < 60) return minutes + ' min'
  if (minutes === 60) return '1 hour'
  if (minutes < 1440) return Math.round(minutes / 60) + ' hours'
  if (minutes === 1440) return '1 day'
  return Math.round(minutes / 1440) + ' days'
}

function dateInputValue(ts) {
  const d = new Date(ts)
  const pad = (n) => String(n).padStart(2, '0')
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate())
}

export function createEditor({ store, onDelete, onSaved }) {
  let dialog = null
  let current = null
  let lastFocus = null

  function ensureDialog() {
    if (dialog) return dialog
    dialog = document.createElement('dialog')
    dialog.className = 'sheet'
    dialog.setAttribute('aria-labelledby', 'editorTitle')
    dialog.innerHTML =
      '<form class="sheet-form" novalidate>' +
        '<header class="sheet-head">' +
          '<h2 class="sheet-title" id="editorTitle">Edit task</h2>' +
          '<button type="button" class="icon-btn icon-btn--sm" data-close aria-label="Close editor">' +
            '<svg class="icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>' +
          '</button>' +
        '</header>' +
        '<div class="sheet-body">' +
          '<label class="field"><span class="field-label">Title</span>' +
            '<input class="input" name="title" type="text" maxlength="200" required autocomplete="off"></label>' +
          '<label class="field"><span class="field-label">Due</span>' +
            '<input class="input" name="due" type="datetime-local"></label>' +
          '<label class="field"><span class="field-label">Note</span>' +
            '<textarea class="input" name="note" rows="2" maxlength="1000"></textarea></label>' +
          '<label class="field"><span class="field-label">Tags <span class="field-hint">comma separated</span></span>' +
            '<input class="input" name="tags" type="text" autocomplete="off" placeholder="exams, lab"></label>' +
          '<div class="field-row">' +
            '<label class="field"><span class="field-label">Priority</span>' +
              '<select class="input" name="priority">' +
                PRIORITIES.map((p) => '<option value="' + p + '">' + PRIORITY_LABELS[p] + '</option>').join('') +
              '</select></label>' +
            '<label class="field"><span class="field-label">Repeat</span>' +
              '<select class="input" name="freq">' +
                '<option value="none">Does not repeat</option>' +
                '<option value="daily">Daily</option>' +
                '<option value="weekly">Weekly</option>' +
                '<option value="monthly">Monthly</option>' +
                '<option value="interval">Custom interval</option>' +
              '</select></label>' +
          '</div>' +
          '<div class="repeat-detail" data-repeat-for="daily">' +
            '<span>Every</span><input class="input input--num" name="repeatInterval" type="number" min="1" max="365" value="1"><span>days</span>' +
          '</div>' +
          '<div class="repeat-detail" data-repeat-for="weekly">' +
            '<div class="chip-row" data-weekdays>' +
              [0, 1, 2, 3, 4, 5, 6].map((day) =>
                '<label class="chip"><input type="checkbox" name="repeatDay" value="' + day + '"><span>' +
                WEEKDAYS_SHORT[day] + '</span></label>'
              ).join('') +
            '</div>' +
            '<div class="repeat-inline"><span>Every</span><input class="input input--num" name="weekInterval" type="number" min="1" max="52" value="1"><span>weeks</span></div>' +
          '</div>' +
          '<div class="repeat-detail" data-repeat-for="monthly">' +
            '<p class="field-hint" data-monthly-hint></p>' +
          '</div>' +
          '<div class="repeat-detail" data-repeat-for="interval">' +
            '<div class="repeat-inline"><span>Every</span>' +
              '<input class="input input--num" name="customInterval" type="number" min="1" max="365" value="2">' +
              '<select class="input input--unit" name="customUnit"><option value="days">days</option><option value="weeks">weeks</option></select>' +
            '</div>' +
          '</div>' +
          '<div class="repeat-detail" data-repeat-for="end">' +
            '<div class="repeat-inline">' +
              '<span>Ends</span>' +
              '<select class="input input--unit" name="endMode">' +
                '<option value="never">Never</option>' +
                '<option value="until">On date</option>' +
                '<option value="count">After</option>' +
              '</select>' +
              '<input class="input input--date" name="endUntil" type="date" hidden aria-label="Repeat end date">' +
              '<span class="repeat-count" hidden><input class="input input--num" name="endCount" type="number" min="1" max="999" value="5"><span>times</span></span>' +
            '</div>' +
          '</div>' +
          '<fieldset class="field field--offsets">' +
            '<legend class="field-label">Remind me</legend>' +
            '<div class="chip-row" data-offsets>' +
              PRESET_OFFSETS.map((minutes) =>
                '<label class="chip"><input type="checkbox" name="offset" value="' + minutes + '"><span>' +
                esc(offsetLabel(minutes)) + '</span></label>'
              ).join('') +
            '</div>' +
            '<div class="repeat-inline">' +
              '<label class="field-hint" for="customOffset">Custom</label>' +
              '<input class="input input--num" id="customOffset" name="customOffset" type="number" min="0" max="10080" placeholder="min">' +
              '<button type="button" class="btn btn-quiet btn-sm" data-default-offsets>Use default</button>' +
            '</div>' +
          '</fieldset>' +
        '</div>' +
        '<footer class="sheet-actions">' +
          '<label class="scope-check" data-scope hidden>' +
            '<input type="checkbox" name="allFuture"><span>Apply to all future</span>' +
          '</label>' +
          '<button type="button" class="btn btn-quiet sheet-delete" data-delete>Delete</button>' +
          '<span class="sheet-spacer"></span>' +
          '<button type="button" class="btn btn-secondary" data-close>Cancel</button>' +
          '<button type="submit" class="btn btn-primary">Save</button>' +
        '</footer>' +
      '</form>'

    document.body.appendChild(dialog)

    dialog.querySelectorAll('[data-close]').forEach((button) => {
      button.addEventListener('click', () => dialog.close())
    })

    const form = dialog.querySelector('form')
    form.addEventListener('submit', onSubmit)
    form.addEventListener('change', onFormChange)
    form.addEventListener('input', onFormChange)

    dialog.querySelector('[data-delete]').addEventListener('click', () => {
      const task = current
      dialog.close()
      if (task) onDelete?.(task)
    })

    dialog.querySelector('[data-default-offsets]').addEventListener('click', () => {
      const lead = store.getSettings().defaultLead
      form.querySelectorAll('[name="offset"]').forEach((input) => {
        input.checked = Number(input.value) === lead
      })
      form.querySelector('[name="customOffset"]').value = PRESET_OFFSETS.includes(lead) ? '' : String(lead)
    })

    dialog.addEventListener('close', () => {
      const focus = lastFocus
      lastFocus = null
      current = null
      if (focus && typeof focus.focus === 'function') focus.focus()
    })

    return dialog
  }

  function onFormChange(event) {
    const form = dialog.querySelector('form')
    if (event.target.name === 'freq') syncRepeatVisibility(form)
    if (event.target.name === 'endMode') {
      const mode = event.target.value
      form.querySelector('[name="endUntil"]').hidden = mode !== 'until'
      form.querySelector('.repeat-count').hidden = mode !== 'count'
    }
    if (event.target.name === 'due') updateMonthlyHint(form)
  }

  function syncRepeatVisibility(form) {
    const freq = form.querySelector('[name="freq"]').value
    form.querySelectorAll('[data-repeat-for]').forEach((node) => {
      const key = node.dataset.repeatFor
      const show = key === freq || (key === 'end' && freq !== 'none')
      node.hidden = !show
    })
    updateMonthlyHint(form)
  }

  function updateMonthlyHint(form) {
    const due = fromLocalInput(form.querySelector('[name="due"]').value)
    const hint = form.querySelector('[data-monthly-hint]')
    if (!hint) return
    if (!due) {
      hint.textContent = 'Set a due date to repeat monthly.'
      return
    }
    hint.textContent = 'Repeats on day ' + new Date(due).getDate() + ' of each month.'
  }

  function open(task) {
    if (!task) return
    const form = ensureDialog().querySelector('form')
    current = task
    const settings = store.getSettings()
    const rule = normalizeRepeat(task.repeat)

    form.querySelector('[name="title"]').value = task.title
    form.querySelector('[name="due"]').value = toLocalInput(task.dueAt)
    form.querySelector('[name="note"]').value = task.note || ''
    form.querySelector('[name="tags"]').value = (task.tags || []).join(', ')
    form.querySelector('[name="priority"]').value = task.priority
    form.querySelector('[name="freq"]').value = rule ? rule.freq : 'none'

    form.querySelector('[name="repeatInterval"]').value = rule && rule.freq === 'daily' ? rule.interval : 1
    form.querySelector('[name="weekInterval"]').value = rule && rule.freq === 'weekly' ? rule.interval : 1
    form.querySelector('[name="customInterval"]').value =
      rule && rule.freq === 'interval' ? rule.interval : 2
    form.querySelector('[name="customUnit"]').value = rule?.unit === 'weeks' ? 'weeks' : 'days'

    form.querySelectorAll('[name="repeatDay"]').forEach((input) => {
      input.checked = !!rule && rule.weekdays.includes(Number(input.value))
    })

    const endMode = rule?.until ? 'until' : rule?.count ? 'count' : 'never'
    form.querySelector('[name="endMode"]').value = endMode
    form.querySelector('[name="endUntil"]').value = rule?.until ? dateInputValue(rule.until) : ''
    form.querySelector('[name="endUntil"]').hidden = endMode !== 'until'
    form.querySelector('[name="endCount"]').value = rule?.count || 5
    form.querySelector('.repeat-count').hidden = endMode !== 'count'

    const offsets = task.remindBefore ?? [settings.defaultLead]
    form.querySelectorAll('[name="offset"]').forEach((input) => {
      input.checked = offsets.includes(Number(input.value))
    })
    const custom = offsets.find((minutes) => !PRESET_OFFSETS.includes(minutes))
    form.querySelector('[name="customOffset"]').value = custom !== undefined ? String(custom) : ''

    form.querySelector('[data-scope]').hidden = !(task.seriesId || task.repeat)
    form.querySelector('[name="allFuture"]').checked = false

    syncRepeatVisibility(form)

    lastFocus = document.activeElement
    if (!dialog.open) dialog.showModal()
    const title = form.querySelector('[name="title"]')
    requestAnimationFrame(() => {
      title.focus()
      try { title.setSelectionRange(title.value.length, title.value.length) } catch (error) { /* unsupported */ }
    })
  }

  async function onSubmit(event) {
    event.preventDefault()
    if (!current) return
    const form = dialog.querySelector('form')
    const task = current
    const title = form.querySelector('[name="title"]').value.trim()
    if (!title) {
      form.querySelector('[name="title"]').focus()
      return
    }

    const dueAt = fromLocalInput(form.querySelector('[name="due"]').value) ?? task.dueAt
    const note = form.querySelector('[name="note"]').value.trim()
    const tags = normalizeTags(form.querySelector('[name="tags"]').value.split(/[,\s]+/))
    const priority = form.querySelector('[name="priority"]').value
    const freq = form.querySelector('[name="freq"]').value

    let repeat = null
    if (freq !== 'none') {
      const intervalInput =
        freq === 'daily' ? 'repeatInterval' : freq === 'weekly' ? 'weekInterval' : 'customInterval'
      const interval = Math.min(365, Math.max(1, Math.floor(Number(form.querySelector('[name="' + intervalInput + '"]').value) || 1)))
      const weekdays = Array.from(form.querySelectorAll('[name="repeatDay"]:checked')).map((input) => Number(input.value))
      if (freq === 'daily') repeat = { freq: 'daily', interval }
      else if (freq === 'weekly') {
        repeat = { freq: 'weekly', interval, weekdays: weekdays.length ? weekdays : [new Date(dueAt).getDay()] }
      } else if (freq === 'monthly') {
        repeat = { freq: 'monthly', interval: 1, dayOfMonth: new Date(dueAt).getDate() }
      } else {
        repeat = {
          freq: 'interval',
          interval,
          unit: form.querySelector('[name="customUnit"]').value === 'weeks' ? 'weeks' : 'days'
        }
      }

      const endMode = form.querySelector('[name="endMode"]').value
      if (endMode === 'until') {
        const value = form.querySelector('[name="endUntil"]').value
        if (value) repeat.until = new Date(value + 'T23:59:59').getTime()
      } else if (endMode === 'count') {
        repeat.count = Math.min(999, Math.max(1, Math.floor(Number(form.querySelector('[name="endCount"]').value) || 1)))
      }
      repeat.occurrencesDone = task.repeat?.occurrencesDone || 0
    }

    const offsets = Array.from(form.querySelectorAll('[name="offset"]:checked')).map((input) => Number(input.value))
    const customOffset = form.querySelector('[name="customOffset"]').value
    if (customOffset !== '') {
      const minutes = Number(customOffset)
      if (Number.isFinite(minutes) && minutes >= 0) offsets.push(Math.round(minutes))
    }
    const remindBefore = offsets.length ? [...new Set(offsets)].sort((a, b) => a - b) : null

    const patch = { title, dueAt, note, tags, priority, repeat, remindBefore }
    const allFuture = form.querySelector('[name="allFuture"]').checked && task.seriesId

    if (allFuture) await store.updateSeries(task.seriesId, task.dueAt, patch)
    else await store.updateTask(task.id, patch)

    dialog.close()
    announce('Task updated')
    onSaved?.(task.id)
  }

  return { open }
}
