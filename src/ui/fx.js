// Tiny celebration burst when a task is completed. No dependencies.
const COLORS = ['#e0b062', '#e4714f', '#a88ad4', '#6dc192', '#ff7f74']

export function celebrate(anchor) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const r = anchor.getBoundingClientRect()
  const cx = r.left + r.width / 2
  const cy = r.top + r.height / 2
  for (let i = 0; i < 14; i++) {
    const dot = document.createElement('span')
    const size = 4 + Math.random() * 4
    dot.style.cssText = 'position:fixed;z-index:200;pointer-events:none;border-radius:50%;' +
      'left:' + cx + 'px;top:' + cy + 'px;width:' + size + 'px;height:' + size + 'px;' +
      'background:' + COLORS[i % COLORS.length]
    document.body.appendChild(dot)
    const angle = (Math.PI * 2 * i) / 14 + Math.random() * 0.5
    const dist = 28 + Math.random() * 28
    dot.animate(
      [
        { transform: 'translate(-50%,-50%) scale(1)', opacity: 1 },
        { transform: 'translate(calc(-50% + ' + Math.cos(angle) * dist + 'px), calc(-50% + ' + Math.sin(angle) * dist + 'px)) scale(0.2)', opacity: 0 }
      ],
      { duration: 550 + Math.random() * 250, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)' }
    ).onfinish = () => dot.remove()
  }
}
