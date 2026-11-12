// Touch swipe on task rows: right = complete / reopen, left = snooze 15 min.
// Mouse is ignored on purpose so text selection and clicks keep working.
const THRESHOLD = 80

export function attachSwipe(root, { find, onComplete, onSnooze }) {
  let s = null
  let suppress = false

  const reset = (row) => {
    row.classList.remove('swiping', 'swipe-right', 'swipe-left', 'is-armed')
    row.style.removeProperty('--sx')
    row.style.removeProperty('--sp')
    row.removeAttribute('data-swipe')
  }

  root.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' || e.target.closest('.menu')) return
    const row = e.target.closest('.task')
    if (row) s = { row, id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, active: false, armed: false }
  })

  root.addEventListener('pointermove', (e) => {
    if (!s || e.pointerId !== s.id) return
    const dx = e.clientX - s.x
    const dy = e.clientY - s.y
    if (!s.active) {
      if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) { s = null; return }
      if (Math.abs(dx) < 10) return
      s.active = true
      s.row.classList.add('swiping')
      try { s.row.setPointerCapture(e.pointerId) } catch (error) { /* ignore */ }
    }
    const task = find(s.row.dataset.id)
    if (!task) return
    s.dx = dx < 0 && task.done ? 0 : dx
    const abs = Math.abs(s.dx)
    const eased = abs > THRESHOLD ? THRESHOLD + (abs - THRESHOLD) * 0.35 : abs
    const armed = abs >= THRESHOLD
    if (armed && !s.armed) navigator.vibrate?.(10)
    s.armed = armed
    s.row.style.setProperty('--sx', Math.sign(s.dx) * eased + 'px')
    s.row.style.setProperty('--sp', String(Math.min(1, abs / THRESHOLD)))
    s.row.classList.toggle('swipe-right', s.dx > 0)
    s.row.classList.toggle('swipe-left', s.dx < 0)
    s.row.classList.toggle('is-armed', armed)
    s.row.dataset.swipe = s.dx > 0 ? (task.done ? '↺  Not done' : '✓  Done') : '⏰  Snooze 15m'
  })

  const end = (e) => {
    if (!s || e.pointerId !== s.id) return
    const cur = s
    s = null
    if (!cur.active) return
    suppress = true
    setTimeout(() => { suppress = false }, 60)
    const task = find(cur.row.dataset.id)
    if (e.type === 'pointerup' && cur.armed && task) {
      cur.row.style.setProperty('--sx', Math.sign(cur.dx) * window.innerWidth + 'px')
      setTimeout(() => {
        if (cur.dx > 0) onComplete(task)
        else onSnooze(task)
        setTimeout(() => reset(cur.row), 120)
      }, 160)
    } else {
      cur.row.style.setProperty('--sx', '0px')
      setTimeout(() => reset(cur.row), 230)
    }
  }
  root.addEventListener('pointerup', end)
  root.addEventListener('pointercancel', end)
  root.addEventListener('click', (e) => {
    if (suppress) { e.preventDefault(); e.stopPropagation() }
  }, true)
}
