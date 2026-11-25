import { useEffect, useRef, useState } from 'react'
import {
  Upload, FileText, Loader2, ChevronLeft, ChevronRight, ZoomIn, ZoomOut, Trash2,
  CalendarDays, GraduationCap, Table2
} from 'lucide-react'
import { ExamsPanel, EventsPanel } from './TimetablePanels.jsx'

// Zoom is a percentage of the folder's width, so 100% always fits the paper
// edge to edge and the reader scrolls for anything larger.
const ZOOM_STEPS = [1, 1.4, 1.9, 2.5, 3.2]

const TABS = [
  { id: 'timetable', label: 'Timetable', Icon: Table2 },
  { id: 'exams', label: 'Major Exams', Icon: GraduationCap },
  { id: 'events', label: 'Events', Icon: CalendarDays }
]

function Paperclip() {
  return (
    <span className="paperclip" aria-hidden="true">
      <svg viewBox="0 0 52 128" fill="none">
        <defs>
          <linearGradient id="clipSteel" x1="8" y1="6" x2="44" y2="122" gradientUnits="userSpaceOnUse">
            <stop stopColor="#F0EAD9" />
            <stop offset=".34" stopColor="#9C9688" />
            <stop offset=".58" stopColor="#D7D1C0" />
            <stop offset="1" stopColor="#6B665C" />
          </linearGradient>
        </defs>
        <path d="M16 36v58c0 11 5 18 10 18s10-7 10-18V44c0-7-4-11-8-11s-8 4-8 11v52c0 6 2 10 6 10s6-4 6-10V52"
          stroke="url(#clipSteel)" strokeWidth="4.4" strokeLinecap="round" />
        <path d="M16 36V26c0-11 5-19 10-19s10 8 10 19v10" stroke="url(#clipSteel)" strokeWidth="4.4" strokeLinecap="round" />
        <path d="M16 40v54" stroke="#FFFDF4" strokeWidth="1.1" opacity=".55" />
      </svg>
    </span>
  )
}

export default function EvidenceFolder({
  timetable, uploadState, onFile, onClear,
  exams = [], scheduleEvents = [],
  onAddExam, onUpdateExam, onDeleteExam,
  onAddScheduleEvent, onUpdateScheduleEvent, onDeleteScheduleEvent
}) {
  const inputRef = useRef(null)
  const pageRef = useRef(null)
  const filed = timetable.id !== 'blank'
  const [tab, setTab] = useState(() => (
    timetable.id === 'blank' && exams.length > 0 ? 'exams' : 'timetable'
  ))
  const [dragOver, setDragOver] = useState(false)
  const [pageIndex, setPageIndex] = useState(0)
  const [zoomIndex, setZoomIndex] = useState(0)

  const pages = Array.isArray(timetable.pages) ? timetable.pages : []
  const pageCount = pages.length
  const parsing = uploadState.status === 'parsing'
  const current = Math.min(pageIndex, Math.max(0, pageCount - 1))
  const page = pages[current]
  const pageLabel = pageCount ? (current + 1) + ' / ' + pageCount : '0 / 0'
  const zoom = ZOOM_STEPS[zoomIndex]

  // A different file always opens on its first page at fit-width.
  useEffect(() => {
    setPageIndex(0)
    setZoomIndex(0)
  }, [timetable.id])

  // Zooming keeps the reader looking at the middle of the page rather than
  // jumping back to the left edge.
  useEffect(() => {
    const scroller = pageRef.current
    if (!scroller) return
    scroller.scrollLeft = Math.max(0, (scroller.scrollWidth - scroller.clientWidth) / 2)
  }, [zoom, current, timetable.id])

  const pick = () => inputRef.current?.click()

  const accept = (file) => {
    if (!file) return
    setTab('timetable')
    onFile(file)
  }

  const stepPage = (amount) => {
    if (!pageCount) return
    setPageIndex((index) => (Math.min(index, pageCount - 1) + amount + pageCount) % pageCount)
  }

  const upcomingExams = exams.length
  const status = uploadState.status === 'idle' ? timetable.location : uploadState.message
  const heading = tab === 'timetable' ? 'PDF TIMETABLE' : tab === 'exams' ? 'MAJOR EXAMS' : 'EVENT TIMETABLE'
  const subheading = tab === 'timetable'
    ? (filed ? timetable.fileName : timetable.title)
    : tab === 'exams'
      ? 'Dates, venues and the countdown to each paper.'
      : 'Everything the city has written into the week.'

  return (
    <section
      className={'evidence-folder' + (dragOver ? ' is-dropping' : '')}
      aria-label="Evidence folder holding the timetable, major exams and events"
      onDragOver={(event) => {
        event.preventDefault()
        setDragOver(true)
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(event) => {
        event.preventDefault()
        setDragOver(false)
        accept(event.dataTransfer?.files?.[0])
      }}
    >
      <span className="folder-tab">EVIDENCE FOLDER</span>
      <span className="folder-exhibit folder-exhibit--a" aria-hidden="true">EXHIBIT A</span>
      <span className="folder-exhibit folder-exhibit--b" aria-hidden="true">EXHIBIT B</span>
      <span className="folder-exhibit folder-exhibit--c" aria-hidden="true">EXHIBIT C</span>
      <Paperclip />

      <div className="folder-inner">
        <div className="timetable-sheet parchment">
          <span className="paper-stain paper-stain--e" aria-hidden="true" />
          <header className="timetable-head">
            <h1 className="timetable-head__title">{heading}</h1>
            <p className="timetable-head__sub">{subheading}</p>
            <p className={'timetable-head__week' + (uploadState.status === 'error' && tab === 'timetable' ? ' is-error' : '')}>
              {tab === 'timetable' ? status : tab === 'exams' ? upcomingExams + ' papers filed' : scheduleEvents.length + ' events filed'}
            </p>
          </header>

          <div className="folder-tabs" role="tablist" aria-label="Timetable sections">
            {TABS.map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                role="tab"
                id={'tt-tab-' + id}
                aria-selected={tab === id}
                aria-controls={'tt-panel-' + id}
                className={'folder-tabs__tab' + (tab === id ? ' is-active' : '')}
                title={label}
                onClick={() => setTab(id)}
              >
                <Icon size={11} strokeWidth={1.8} aria-hidden="true" />
                <span>{label}</span>
                {id === 'exams' && exams.length > 0 && <b>{exams.length}</b>}
                {id === 'events' && scheduleEvents.length > 0 && <b>{scheduleEvents.length}</b>}
              </button>
            ))}
          </div>

          <div
            className="tt-tab-body"
            role="tabpanel"
            id={'tt-panel-' + tab}
            aria-labelledby={'tt-tab-' + tab}
          >
            {tab === 'timetable' && (
              page ? (
                <div className="timetable-page" ref={pageRef}>
                  <img
                    key={timetable.id + '-' + current}
                    src={page.src}
                    alt={(timetable.fileName || 'Timetable') + ' — page ' + (current + 1) + ' of ' + pageCount}
                    style={{ width: (zoom * 100) + '%' }}
                    draggable={false}
                  />
                </div>
              ) : filed && uploadState.status === 'error' ? (
                <div className="timetable-placeholder">
                  <FileText size={30} strokeWidth={1.1} aria-hidden="true" />
                  <p>{uploadState.message}</p>
                  <span>The filed pages are not on the desk. File it again.</span>
                  <div className="timetable-placeholder__actions">
                    <button type="button" className="ink-btn" onClick={pick}>
                      File a PDF or image
                    </button>
                  </div>
                </div>
              ) : filed && !parsing ? (
                <div className="timetable-placeholder" role="status">
                  <Loader2 size={26} className="spin" strokeWidth={1.1} aria-hidden="true" />
                  <p>Fetching the filed pages…</p>
                  <span>They are drawn again from the original PDF.</span>
                </div>
              ) : (
                <div className="timetable-placeholder">
                  <FileText size={30} strokeWidth={1.1} aria-hidden="true" />
                  <p>Nothing has been filed yet.</p>
                  <span>Drop a PDF or image anywhere on this folder.</span>
                  <div className="timetable-placeholder__actions">
                    <button type="button" className="ink-btn" onClick={pick}>
                      File a PDF or image
                    </button>
                  </div>
                </div>
              )
            )}

            {tab === 'exams' && (
              <ExamsPanel
                exams={exams}
                onAdd={onAddExam}
                onUpdate={onUpdateExam}
                onDelete={onDeleteExam}
              />
            )}

            {tab === 'events' && (
              <EventsPanel
                events={scheduleEvents}
                onAdd={onAddScheduleEvent}
                onUpdate={onUpdateScheduleEvent}
                onDelete={onDeleteScheduleEvent}
              />
            )}
          </div>

          <footer className="timetable-foot">
            {tab === 'timetable' && filed && (
              <>
                <p>{timetable.location}{pageCount > 1 ? ' · ' + pageLabel : ''}</p>
                <span className="stamp stamp--reference">FOR REFERENCE<br />ONLY</span>
              </>
            )}
            {tab === 'timetable' && !filed && <p>Exhibit shelf — nothing filed.</p>}
            {tab === 'exams' && <p>{exams.length ? 'Nearest paper first.' : 'No papers yet.'}</p>}
            {tab === 'events' && <p>{scheduleEvents.length ? 'Filed by the date they fall due.' : 'No events yet.'}</p>}
            {tab !== 'timetable' && <span className="stamp stamp--reference">CASE<br />DOCKET</span>}
          </footer>

          {parsing && (
            <div className="timetable-loading" role="status">
              <Loader2 size={24} className="spin" aria-hidden="true" />
              <span>Filing the PDF…</span>
            </div>
          )}

          {dragOver && (
            <div className="timetable-drop" aria-hidden="true">
              <FileText size={34} strokeWidth={1.2} />
              <span>Drop the file on the folder</span>
            </div>
          )}
        </div>

        <div className="folder-tools">
          {tab === 'timetable' && pageCount > 0 && (
            <div className="zoom-controls" role="group" aria-label="Zoom the timetable">
              <button
                type="button"
                className="folder-tool folder-tool--icon"
                onClick={() => setZoomIndex((index) => Math.max(0, index - 1))}
                disabled={zoomIndex === 0}
                aria-label="Zoom out"
                title="Zoom out"
              >
                <ZoomOut size={11} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="folder-tool folder-tool--zoom"
                onClick={() => setZoomIndex(0)}
                title="Fit the page to the folder"
                aria-label={'Zoom ' + Math.round(zoom * 100) + ' percent. Click to fit the page.'}
              >
                {Math.round(zoom * 100)}%
              </button>
              <button
                type="button"
                className="folder-tool folder-tool--icon"
                onClick={() => setZoomIndex((index) => Math.min(ZOOM_STEPS.length - 1, index + 1))}
                disabled={zoomIndex === ZOOM_STEPS.length - 1}
                aria-label="Zoom in"
                title="Zoom in"
              >
                <ZoomIn size={11} aria-hidden="true" />
              </button>
            </div>
          )}

          {tab === 'timetable' && pageCount === 0 && (
            <span className="folder-status">Exhibit shelf empty</span>
          )}

          {tab !== 'timetable' && (
            <span className="folder-status">
              {tab === 'exams' ? 'Exam docket' : 'Event docket'}
            </span>
          )}

          {tab === 'timetable' && pageCount > 1 && (
            <span className="page-nav">
              <button
                type="button"
                className="folder-tool folder-tool--icon"
                aria-label="Previous page"
                onClick={() => stepPage(-1)}
              >
                <ChevronLeft size={11} aria-hidden="true" />
              </button>
              <span className="page-nav__count">{pageLabel}</span>
              <button
                type="button"
                className="folder-tool folder-tool--icon"
                aria-label="Next page"
                onClick={() => stepPage(1)}
              >
                <ChevronRight size={11} aria-hidden="true" />
              </button>
            </span>
          )}

          <span className="folder-tools__spacer" />

          {tab === 'timetable' && pageCount > 0 && (
            <button
              type="button"
              className="folder-tool"
              onClick={onClear}
              title="Take the PDF out of the folder"
            >
              <Trash2 size={11} aria-hidden="true" /> Remove
            </button>
          )}
          <button
            type="button"
            className="folder-tool folder-tool--upload"
            onClick={pick}
            title={pageCount ? 'File a different PDF' : 'File a PDF'}
          >
            <Upload size={12} aria-hidden="true" /> {pageCount ? 'Replace' : 'Upload'}
          </button>
          <input
            ref={inputRef}
            type="file"
            accept="application/pdf,.pdf,image/*,.png,.jpg,.jpeg,.gif,.webp,.bmp,.svg"
            className="visually-hidden"
            onChange={(event) => {
              accept(event.target.files?.[0])
              event.target.value = ''
            }}
          />
        </div>
      </div>
    </section>
  )
}
