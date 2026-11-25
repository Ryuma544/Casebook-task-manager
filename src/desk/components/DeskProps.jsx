import { useRef } from 'react'
import gsap from 'gsap'
import { useGSAP } from '@gsap/react'
import Stopwatch from './Stopwatch.jsx'

function FeatherPen() {
  return (
    <div className="feather-pen" aria-hidden="true">
      <svg viewBox="0 0 340 104" fill="none">
        <defs>
          <linearGradient id="penBody" x1="40" y1="80" x2="310" y2="30" gradientUnits="userSpaceOnUse">
            <stop stopColor="#100C09" /><stop offset=".5" stopColor="#241C14" /><stop offset="1" stopColor="#463726" />
          </linearGradient>
          <linearGradient id="penBrass" x1="10" y1="88" x2="90" y2="54" gradientUnits="userSpaceOnUse">
            <stop stopColor="#E8CD8C" /><stop offset=".4" stopColor="#B58B45" /><stop offset="1" stopColor="#6A4E21" />
          </linearGradient>
          <linearGradient id="penVane" x1="190" y1="66" x2="340" y2="4" gradientUnits="userSpaceOnUse">
            <stop stopColor="#1A130E" /><stop offset=".55" stopColor="#36261A" /><stop offset="1" stopColor="#5B432D" />
          </linearGradient>
        </defs>
        <ellipse cx="175" cy="91" rx="150" ry="9" fill="#120B06" opacity=".45" />
        <path d="M34 86c74-14 158-28 272-58" stroke="url(#penBody)" strokeWidth="9" strokeLinecap="round" />
        <path d="M34 86c74-14 158-28 272-58" stroke="#6A5134" strokeWidth="1" opacity=".45" />
        <path d="M34 86c-7 2-13 0-18-4 6-5 14-8 23-8Z" fill="url(#penBrass)" stroke="#3D2C12" strokeWidth=".9" />
        <path d="M18 82c7 0 12 1 16 4" stroke="#EFDCA8" strokeWidth=".9" opacity=".6" />
        <path d="M262 32c27-13 54-21 76-23-6 23-18 47-34 61-16 15-36 21-55 19 3-21 7-40 13-57Z"
          fill="url(#penVane)" stroke="#1B120C" strokeWidth="1.1" />
        <path d="M300 16c-10 26-25 48-45 66M280 28c-8 20-21 38-38 52M258 42c-6 16-17 30-31 42"
          stroke="#8D7351" strokeWidth=".9" opacity=".55" />
        <path d="M252 34c22-9 45-14 70-18" stroke="#B59A70" strokeWidth="1.1" opacity=".5" />
        <path d="M238 38l28-6-3 8-24 5Z" fill="url(#penBrass)" stroke="#3D2C12" strokeWidth=".7" />
      </svg>
    </div>
  )
}

function StickyNote({ note, delay, className, onOpen }) {
  return (
    <button
      type="button"
      className={'sticky-note ' + className + ' sticky-note--' + note.tone}
      style={{ '--tilt': note.rotation + 'deg', '--delay': delay }}
      onClick={onOpen}
      aria-label={'Open notes: ' + note.title}
    >
      <span className="sticky-note__pin" aria-hidden="true" />
      <span className="sticky-note__title">{note.title}</span>
      <span className="sticky-note__body">{note.body}</span>
    </button>
  )
}

export default function DeskProps({ notes, onOpenNotes, sound = true, folioOpen = false, floating = false }) {
  const propsRef = useRef(null)
  const { contextSafe } = useGSAP({ scope: propsRef })

  const lift = contextSafe((event, entering) => {
    const target = event.currentTarget
    gsap.to(target, {
      y: entering ? -7 : 0,
      rotate: entering ? 0 : parseFloat(target.style.getPropertyValue('--tilt')) || 0,
      scale: entering ? 1.03 : 1,
      duration: entering ? 0.35 : 0.5,
      ease: entering ? 'back.out(2.2)' : 'elastic.out(1, 0.45)'
    })
  })

  const left = notes[0]
  const right = notes[1]

  return (
    <div className="desk-props" ref={propsRef} aria-label="Desk objects">
      {left && (
        <div
          className={'prop-slot prop-slot--sticky-left' + (floating ? ' is-floating' : '')}
          onPointerEnter={(event) => lift(event, true)}
          onPointerLeave={(event) => lift(event, false)}
        >
          <StickyNote note={left} delay="0" className="sticky-note--left" onOpen={onOpenNotes} />
        </div>
      )}
      {right && (
        <div
          className={'prop-slot prop-slot--sticky-right' + (floating ? ' is-floating' : '')}
          onPointerEnter={(event) => lift(event, true)}
          onPointerLeave={(event) => lift(event, false)}
        >
          <StickyNote note={right} delay=".08" className="sticky-note--right" onOpen={onOpenNotes} />
        </div>
      )}

      {!folioOpen && (
        <div className="prop-slot prop-slot--clock">
          <Stopwatch sound={sound} />
        </div>
      )}
    </div>
  )
}
