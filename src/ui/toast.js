// Toasts (bottom-right on desktop, full width above the safe area on phones)
// and the single aria-live region used for screen-reader announcements.

import { icon } from './dom.js'

const MAX_TOASTS = 4

function container() {
  let node = document.getElementById('toasts')
  if (!node) {
    node = document.createElement('div')
    node.id = 'toasts'
    node.className = 'toasts'
    node.setAttribute('role', 'region')
    node.setAttribute('aria-label', 'Notifications')
    node.setAttribute('aria-live', 'polite')
    document.body.appendChild(node)
  }
  return node
}

export function showToast(options = {}) {
  const {
    title,
    description,
    actions = [],
    duration = 4500,
    role = 'status',
    onClose,
    className = ''
  } = options

  const root = container()
  while (root.children.length >= MAX_TOASTS) {
    root.firstElementChild?.remove()
  }

  const el = document.createElement('div')
  el.className = 'toast ' + className
  el.setAttribute('role', role)

  const main = document.createElement('div')
  main.className = 'toast-main'

  const body = document.createElement('div')
  body.className = 'toast-body'

  const heading = document.createElement('p')
  heading.className = 'toast-title'
  heading.textContent = title || ''
  body.appendChild(heading)

  if (description) {
    const detail = document.createElement('p')
    detail.className = 'toast-desc'
    detail.textContent = description
    body.appendChild(detail)
  }
  main.appendChild(body)

  let closed = false
  let timer = null

  function close() {
    if (closed) return
    closed = true
    if (timer) clearTimeout(timer)
    el.classList.add('is-leaving')
    setTimeout(() => el.remove(), 160)
    if (onClose) onClose()
  }

  const dismiss = document.createElement('button')
  dismiss.type = 'button'
  dismiss.className = 'icon-btn icon-btn--sm'
  dismiss.setAttribute('aria-label', 'Dismiss notification')
  dismiss.innerHTML = icon('x', 15)
  dismiss.addEventListener('click', close)
  main.appendChild(dismiss)
  el.appendChild(main)

  if (actions.length) {
    const row = document.createElement('div')
    row.className = 'toast-actions'
    actions.forEach((action) => {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'toast-btn' + (action.primary ? ' toast-btn--primary' : '')
      button.textContent = action.label
      button.addEventListener('click', () => {
        if (action.keepOpen) {
          action.onClick?.()
          return
        }
        close()
        action.onClick?.()
      })
      row.appendChild(button)
    })
    el.appendChild(row)
  }

  if (duration) timer = setTimeout(close, duration)

  root.appendChild(el)
  return { close, el }
}

export function announce(message) {
  const region = document.getElementById('srStatus')
  if (!region) return
  region.textContent = ''
  setTimeout(() => { region.textContent = message }, 30)
}

export function clearToasts() {
  const root = document.getElementById('toasts')
  if (root) root.innerHTML = ''
}
