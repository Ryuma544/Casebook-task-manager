import { useRef } from 'react'
import gsap from 'gsap'
import { useGSAP } from '@gsap/react'
import { Plus, Trash2 } from 'lucide-react'
import { useReduceMotion } from './ReduceMotionContext.jsx'

export default function NotesView({ notes, onChange, onAdd, onDelete }) {
  const sheetRef = useRef(null)
  const reduceMotion = useReduceMotion()

  useGSAP(() => {
    if (reduceMotion) return
    gsap.fromTo('.notes-sticky', { y: 22, opacity: 0, scale: 0.97 }, {
      y: 0, opacity: 1, scale: 1, duration: 0.55, stagger: 0.07, ease: 'back.out(1.4)', delay: 0.08
    })
  }, { scope: sheetRef })

  return (
    <section className="notes-page parchment" ref={sheetRef} aria-label="Field notes">
      <span className="brass-pin brass-pin--tl" aria-hidden="true" />
      <span className="brass-pin brass-pin--tr" aria-hidden="true" />
      <span className="paper-stain paper-stain--f" aria-hidden="true" />
      <span className="notes-page__clip" aria-hidden="true">
        <svg viewBox="0 0 60 120" fill="none">
          <path d="M20 34v62c0 9 4 15 10 15s10-6 10-15V42c0-6-4-10-8-10s-8 4-8 10v54c0 5 2 9 6 9s6-4 6-9V52"
            stroke="#B9B2A2" strokeWidth="4" strokeLinecap="round" />
        </svg>
      </span>

      <header className="notes-head">
        <div>
          <p className="notes-head__eyebrow">The desk drawer</p>
          <h1 className="notes-head__title">FIELD NOTES</h1>
          <p className="notes-head__sub">Small thoughts, filed badly, kept anyway.</p>
        </div>
        <button type="button" className="notes-add" onClick={onAdd}>
          <Plus size={16} aria-hidden="true" /> New note
        </button>
      </header>

      <div className="notes-grid">
        {notes.map((note, index) => (
          <article
            key={note.id}
            className={'notes-sticky sticky-note--' + note.tone}
            style={{ '--tilt': (note.rotation || 0) + 'deg' }}
          >
            <span className="notes-sticky__pin" aria-hidden="true" />
            <input
              className="notes-sticky__title"
              value={note.title}
              aria-label={'Note title ' + (index + 1)}
              onChange={(event) => onChange(note.id, { title: event.target.value })}
            />
            <textarea
              className="notes-sticky__body hand"
              value={note.body}
              aria-label={'Note body ' + (index + 1)}
              onChange={(event) => onChange(note.id, { body: event.target.value })}
              rows={4}
            />
            <button
              type="button"
              className="notes-sticky__delete"
              aria-label={'Remove note ' + note.title}
              onClick={() => onDelete(note.id)}
            >
              <Trash2 size={13} aria-hidden="true" />
            </button>
            <span className="notes-sticky__fold" aria-hidden="true" />
          </article>
        ))}

        {!notes.length && (
          <button type="button" className="notes-empty" onClick={onAdd}>
            <Plus size={22} strokeWidth={1.2} aria-hidden="true" />
            <span>Pin another scrap</span>
          </button>
        )}
      </div>

      <footer className="notes-foot">
        <span className="notes-foot__rule" aria-hidden="true" />
        <p className="hand">Write it down before the trail goes cold.</p>
      </footer>
    </section>
  )
}
