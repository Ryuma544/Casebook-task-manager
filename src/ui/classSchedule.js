// Class schedule helper: subject + weekdays + start/end time + room becomes
// one weekly recurring task per weekday, each with a 15 minute lead reminder.

import { esc } from './dom.js'
import { WEEKDAYS_LONG } from '../dates.js'
import { announce, showToast } from './toast.js'
import { uid } from '../model.js'

function nextWeekdayAt(day, hours, minutes) {
  const now = Date.now()
  for (let i = 0; i <= 7; i++) {
    const candidate = new Date(now)
    candidate.setDate(candidate.getDate() + i)
    candidate.setHours(hours, minutes, 0, 0)
    if (candidate.getDay() !== day) continue
    if (candidate.getTime() <= now) continue
    return candidate.getTime()
  }
  return now + 3600000
}

export function createClassSchedule({ store }) {
  let dialog = null
  let lastFocus = null

  function ensure() {
    if (dialog) return dialog
    dialog = document.createElement('dialog')
    dialog.className = 'sheet sheet--small'
    dialog.setAttribute('aria-labelledby', 'classTitle')
    dialog.innerHTML =
      '<form class="sheet-form" novalidate>' +
        '<header class="sheet-head">' +
          '<h2 class="sheet-title" id="classTitle">Class schedule</h2>' +
          '<button type="button" class="icon-btn icon-btn--sm" data-close aria-label="Close">' +
            '<svg class="icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>' +
          '</button>' +
        '</header>' +
        '<div class="sheet-body">' +
          '<p class="field-hint">Creates weekly recurring tasks with a 15 minute reminder.</p>' +
          '<label class="field"><span class="field-label">Subject</span>' +
            '<input class="input" name="subject" type="text" maxlength="120" placeholder="Physics" required></label>' +
          '<fieldset class="field"><legend class="field-label">Weekdays</legend>' +
            '<div class="chip-row" data-class-days>' +
              WEEKDAYS_LONG.map((name, day) =>
                '<label class="chip"><input type="checkbox" name="classDay" value="' + day + '"' +
                (day >= 1 && day <= 5 ? ' checked' : '') + '><span>' + name.slice(0, 3) + '</span></label>'
              ).join('') +
            '</div></fieldset>' +
          '<div class="field-row">' +
            '<label class="field"><span class="field-label">Starts</span>' +
              '<input class="input" name="start" type="time" value="09:00" required></label>' +
            '<label class="field"><span class="field-label">Ends</span>' +
              '<input class="input" name="end" type="time" value="10:00" required></label>' +
          '</div>' +
          '<label class="field"><span class="field-label">Room</span>' +
            '<input class="input" name="room" type="text" maxlength="60" placeholder="Lab 2"></label>' +
        '</div>' +
        '<footer class="sheet-actions">' +
          '<span class="sheet-spacer"></span>' +
          '<button type="button" class="btn btn-secondary" data-close>Cancel</button>' +
          '<button type="submit" class="btn btn-primary">Add classes</button>' +
        '</footer>' +
      '</form>'

    document.body.appendChild(dialog)
    dialog.querySelectorAll('[data-close]').forEach((button) => {
      button.addEventListener('click', () => dialog.close())
    })
    dialog.querySelector('form').addEventListener('submit', onSubmit)
    dialog.addEventListener('close', () => {
      lastFocus?.focus?.()
      lastFocus = null
    })
    return dialog
  }

  function open() {
    ensure()
    const form = dialog.querySelector('form')
    form.reset()
    form.querySelector('[name="start"]').value = '09:00'
    form.querySelector('[name="end"]').value = '10:00'
    form.querySelectorAll('[name="classDay"]').forEach((input) => {
      input.checked = Number(input.value) >= 1 && Number(input.value) <= 5
    })
    lastFocus = document.activeElement
    if (!dialog.open) dialog.showModal()
    requestAnimationFrame(() => form.querySelector('[name="subject"]').focus())
  }

  async function onSubmit(event) {
    event.preventDefault()
    const form = dialog.querySelector('form')
    const subject = form.querySelector('[name="subject"]').value.trim()
    if (!subject) {
      form.querySelector('[name="subject"]').focus()
      return
    }
    const days = Array.from(form.querySelectorAll('[name="classDay"]:checked')).map((input) => Number(input.value))
    if (!days.length) {
      showToast({ title: 'Pick at least one weekday', duration: 4000 })
      return
    }

    const start = form.querySelector('[name="start"]').value || '09:00'
    const end = form.querySelector('[name="end"]').value || '10:00'
    const room = form.querySelector('[name="room"]').value.trim()
    const [hours, minutes] = start.split(':').map(Number)
    const seriesId = uid()

    for (const day of days) {
      await store.addTask({
        title: subject,
        dueAt: nextWeekdayAt(day, hours || 0, minutes || 0),
        note: (room ? 'Room ' + room + ' · ' : '') + start + '–' + end,
        tags: ['class'],
        priority: 'none',
        repeat: { freq: 'weekly', interval: 1, weekdays: [day] },
        remindBefore: [15],
        seriesId: seriesId + ':' + day
      })
    }

    dialog.close()
    showToast({
      title: days.length + (days.length === 1 ? ' class added' : ' classes added'),
      description: subject + ' · ' + start + '–' + end,
      duration: 4500
    })
    announce('Class schedule added')
  }

  return { open }
}
