// Data for the desk: tasks, notes, preferences, calendar events and the
// timetable that lives in the evidence folder. Everything is local-first.

import { carryLegacyReduceMotion } from './motion.js'

export const DAY = 86400000
export const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
]
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

export function startOfDay(ts = Date.now()) {
  const d = new Date(ts)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

export function addDays(ts, amount) {
  const d = new Date(ts)
  d.setDate(d.getDate() + amount)
  return d.getTime()
}

export function atTime(ts, hours, minutes = 0) {
  const d = new Date(ts)
  d.setHours(hours, minutes, 0, 0)
  return d.getTime()
}

export function dayDelta(ts, now = Date.now()) {
  return Math.round((startOfDay(ts) - startOfDay(now)) / DAY)
}

export function fmtTime(ts, hour12 = false) {
  return new Date(ts).toLocaleTimeString('en-GB', {
    hour: '2-digit', minute: '2-digit', hour12: Boolean(hour12)
  }).toUpperCase()
}

export function fmtBriefDate(now = Date.now()) {
  return new Date(now).toLocaleDateString('en-GB', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
  })
}

export function fmtMonthYear(now = Date.now()) {
  const d = new Date(now)
  return MONTHS[d.getMonth()] + ' ' + d.getFullYear()
}

export function fmtShortDay(ts) {
  return new Date(ts).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
}

export function isSameDay(a, b) {
  return startOfDay(a) === startOfDay(b)
}

export function mondayOfWeek(now = Date.now()) {
  const d = new Date(startOfDay(now))
  const shift = (d.getDay() + 6) % 7
  d.setDate(d.getDate() - shift)
  return d.getTime()
}

export function uid() {
  return globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
}

// The first build opened onto a full demo desk. The desk now starts empty, so
// these titles are kept only to recognise an untouched set of samples left on
// an older install and clear it out again.
const DEMO_TASK_TITLES = new Set([
  'Review client dossier',
  'Draft project outline',
  'Follow up with Alex',
  'Budget approval',
  'Research market trends',
  'Prepare status update',
  'Stakeholder meeting',
  'Update risk register',
  'Plan team workshop'
])

const DEMO_EVENT_TITLES = new Set([
  'Client Call',
  'Design Review',
  'Team Sync',
  'Budget Review',
  'Workshop',
  'Monthly Report',
  'Project Kickoff'
])

const seedNotes = () => [
  {
    id: uid(),
    title: 'CASE NOTES',
    body: 'The alibi does not\nhold past midnight.',
    rotation: -4,
    tone: 'cream'
  },
  {
    id: uid(),
    title: 'REMEMBER',
    body: 'Follow the ink.\nNever the rumour.',
    rotation: 3.5,
    tone: 'manila'
  },
  {
    id: uid(),
    title: 'THIS WEEK',
    body: 'Shadow the courier.\nCheck the east stair.\nAsk who locked the archive.',
    rotation: -1.5,
    tone: 'sage'
  },
  {
    id: uid(),
    title: 'SMALL WINS',
    body: 'One alibi cracked.\nThe dossier is filed.\nThe kettle is on.',
    rotation: 2,
    tone: 'blush'
  },
  {
    id: uid(),
    title: 'MONDAY',
    body: 'Dust the desk.\nRead the three letters.\nThen follow the first lead.',
    rotation: 1.6,
    tone: 'sage'
  },
  {
    id: uid(),
    title: 'KEEP IN MIND',
    body: 'Every scene\nhas a quiet corner.',
    rotation: -2.4,
    tone: 'cream'
  }
]

// The demo desk used to carry motivational scraps. Anyone who still has one
// of those untouched gets the detective wording in its place; a scrap that was
// edited by hand is left exactly as it is.
const LEGACY_NOTE_TEXT = new Map([
  ['NOTE TO SELF\nProgress, not perfection.\nOne task at a time.', { title: 'CASE NOTES', body: 'The alibi does not\nhold past midnight.' }],
  ['REMEMBER\nDon\'t wait for opportunity.\nCreate it.', { title: 'REMEMBER', body: 'Follow the ink.\nNever the rumour.' }],
  ['THIS WEEK\nSend the revised outline.\nBook the review room.\nCall the printer.', { title: 'THIS WEEK', body: 'Shadow the courier.\nCheck the east stair.\nAsk who locked the archive.' }],
  ['SMALL WINS\nThe dossier is filed.\nThe desk is clear.\nThe kettle is on.', { title: 'SMALL WINS', body: 'One alibi cracked.\nThe dossier is filed.\nThe kettle is on.' }],
  ['MONDAY\nClear the desk.\nAnswer the three letters.\nThen begin.', { title: 'MONDAY', body: 'Dust the desk.\nRead the three letters.\nThen follow the first lead.' }],
  ['KEEP IN MIND\nThe quiet hour\nis the productive hour.', { title: 'KEEP IN MIND', body: 'Every scene\nhas a quiet corner.' }]
])

function refreshLegacyNotes(notes) {
  return notes.map((note) => {
    if (!note || typeof note.title !== 'string' || typeof note.body !== 'string') return note
    const replacement = LEGACY_NOTE_TEXT.get(note.title + '\n' + note.body)
    return replacement ? { ...note, title: replacement.title, body: replacement.body } : note
  })
}

// An empty folder. A new desk starts with this, and reset files it too, so
// there is nothing on the shelf until a PDF is dropped on it.
export function blankTimetable() {
  return {
    id: 'blank',
    fileName: 'No document filed',
    title: 'No timetable on file',
    sub: 'Nothing filed on this desk.',
    location: '',
    pageCount: 0,
    pages: [],
    days: [],
    rows: []
  }
}

// The desk starts with an empty shelf. The reader files their own timetable.

// Reading and drawing a PDF is asynchronous work that has been seen to stall.
// Every step that can stall is given a deadline so the folder can show an
// answer instead of spinning forever.
export function withTimeout(promise, ms, label = 'the file') {
  let timer = 0
  const deadline = new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(new Error('Timed out waiting for ' + label)), ms)
  })
  return Promise.race([Promise.resolve(promise), deadline]).finally(() => clearTimeout(timer))
}

// Turn an image file into a single-page timetable. The reader drops a photo of
// their timetable and it is shown at its natural resolution, zoomable like a
// PDF page.
export async function prepareImageTimetable(file) {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const src = await new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = () => reject(new Error('Could not read the image'))
    reader.readAsDataURL(file)
  })
  const { width, height } = await new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight })
    img.onerror = () => reject(new Error('Could not decode the image'))
    img.src = src
  })
  const page = {
    src,
    width,
    height
  }
  const id = 'image-' + uid()
  return {
    bytes,
    pageCount: 1,
    timetable: {
      id,
      fileName: file.name,
      title: 'Image on file',
      sub: file.name,
      pageCount: 1,
      pages: [page],
      location: 'Image · ' + width + ' × ' + height
    }
  }
}

const KEY = {
  tasks: 'tasks-desk-tasks-v2',
  notes: 'tasks-desk-notes-v2',
  prefs: 'tasks-desk-prefs-v2',
  timetable: 'tasks-desk-timetable-v2',
  events: 'tasks-desk-events-v2',
  exams: 'tasks-desk-exams-v1',
  scheduleEvents: 'tasks-desk-schedule-events-v1',
  view: 'tasks-desk-view-v2'
}

// Every task can carry an unlimited list of steps. Older records have no
// `subtasks` field at all, so they are filled in on the way off the shelf.
export function normalizeTask(task) {
  if (!task || typeof task !== 'object') return task
  const subtasks = Array.isArray(task.subtasks)
    ? task.subtasks
      .filter((step) => step && typeof step.title === 'string')
      .map((step) => ({
        id: step.id || uid(),
        title: step.title,
        done: Boolean(step.done),
        doneAt: step.doneAt || null
      }))
    : []
  return {
    ...task,
    subtasks,
    subtasksOpen: task.subtasksOpen !== false
  }
}

function readList(key, fallback = []) {
  const value = read(key, fallback)
  return Array.isArray(value) ? value.filter((item) => item && typeof item === 'object' && item.id) : fallback
}

// The desktop shell keeps the desk's tasks in userData/data.json, which is also
// what the tray scheduler reads. The browser keeps them in localStorage. One
// store per target: the two are never written side by side.
const bridge = typeof window !== 'undefined' ? window.taskBridge : null

// `undefined` = no bridge (browser). `null` = the bridge answered but there is
// no file yet, so a desk saved in the browser drawer still has to be migrated.
function tasksFromBridge() {
  if (!bridge?.loadSync) return undefined
  try {
    const data = bridge.loadSync()
    if (!data || !Array.isArray(data.tasks)) return null
    return data.tasks
  } catch (error) {
    return undefined
  }
}

function read(key, fallback) {
  try {
    const raw = localStorage.getItem(key)
    return raw ? JSON.parse(raw) : fallback
  } catch (error) {
    return fallback
  }
}

function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch (error) {
    /* a full drawer is still a drawer */
  }
}

export const DEFAULT_PREFS = {
  notifications: true,
  sound: true,
  hour12: false,
  showCompleted: true,
  notesLines: true,
  // The weather dial asks the OS for a position and falls back to an IP
  // lookup. Both leave the machine, so they are a preference, not a given.
  useLocation: true,
  // Reduce motion follows Windows until the desk switch is used; null is that
  // "not chosen here" state. The OS value is never stored as a choice, or
  // turning Windows off could not un-reduce the desk on the next launch.
  reduceMotionChoice: null,
  // Background update checks and downloads; a manual check still works when off.
  autoUpdate: true
}

// Which one-off migrations have already run on this install. A migration that
// rewrites records is recorded here when it finishes, so it can never run a
// second time: an app update is still the same install, and the tasks and
// calendar in it belong to the reader, not to the build that opens them.
const MIGRATIONS_KEY = 'tasks-desk-migrations-v1'
const DEMO_SEEDS_MIGRATION = 'clear-demo-seeds'
const LEGACY_NOTES_MIGRATION = 'refresh-legacy-notes'

function migrationsDone() {
  const stored = read(MIGRATIONS_KEY, [])
  return new Set(Array.isArray(stored) ? stored.filter((id) => typeof id === 'string') : [])
}

function recordMigration(id) {
  const done = migrationsDone()
  if (done.has(id)) return
  done.add(id)
  write(MIGRATIONS_KEY, [...done])
}

// The desk opens empty. Samples left behind by the first build are cleared
// only when every line still matches the demo set, so a desk that was edited
// by hand is never touched.
function withoutDemoSeeds(tasks, events) {
  const demoOnly = (items, titles) => (
    items.length > 0 && items.every((item) => item && titles.has(item.title))
  )
  return {
    tasks: demoOnly(tasks, DEMO_TASK_TITLES) ? [] : tasks,
    events: demoOnly(events, DEMO_EVENT_TITLES) ? [] : events
  }
}

export function loadDesk() {
  const bridgedTasks = tasksFromBridge()
  const storedTasks = bridgedTasks == null ? read(KEY.tasks, null) : bridgedTasks
  const storedNotes = read(KEY.notes, null)
  const storedEvents = read(KEY.events, null)
  const storedTimetable = read(KEY.timetable, null)
  // The samples are cleared once per install. Every later launch — including
  // the first one after an app update — reads the desk back exactly as it was
  // left, even if every line happens to carry a sample title.
  const seedsCleared = migrationsDone().has(DEMO_SEEDS_MIGRATION)
  const storedList = (value) => (Array.isArray(value) ? value : [])
  const cleaned = seedsCleared
    ? { tasks: storedList(storedTasks), events: storedList(storedEvents) }
    : withoutDemoSeeds(storedList(storedTasks), storedList(storedEvents))
  if (!seedsCleared) recordMigration(DEMO_SEEDS_MIGRATION)
  // The wordings the first build put on the wall are refreshed under the same
  // one-time rule, so a later launch never rewrites a note the reader has
  // since made their own.
  const notesRefreshed = migrationsDone().has(LEGACY_NOTES_MIGRATION)
  const notes = Array.isArray(storedNotes)
    ? (notesRefreshed ? storedNotes : refreshLegacyNotes(storedNotes))
    : seedNotes()
  if (!notesRefreshed) recordMigration(LEGACY_NOTES_MIGRATION)
  // On a desktop build that predates data.json, `bridgedTasks` is null and the
  // browser's desk is read here; the app's save effect writes it to the file
  // on the same mount, so the scheduler picks it up straight away.
  const tasks = cleaned.tasks.map(normalizeTask)
  const storedPrefs = read(KEY.prefs, {})
  const prefs = {
    ...DEFAULT_PREFS,
    ...(storedPrefs && typeof storedPrefs === 'object' ? storedPrefs : {})
  }
  carryLegacyReduceMotion(prefs)
  // The room's ambience switch is gone, so its stored value goes with it
  // instead of riding along in every save from here on.
  if (Object.prototype.hasOwnProperty.call(prefs, 'roomAmbience')) delete prefs.roomAmbience
  return {
    // An absent or empty array is a deliberate empty desk: the samples are
    // gone for good, and the demo seeds never come back.
    tasks,
    notes,
    prefs,
    // Only a PDF the user filed themselves stays on the shelf.
    timetable: storedTimetable && storedTimetable.id !== 'sample' ? storedTimetable : blankTimetable(),
    events: cleaned.events,
    exams: readList(KEY.exams),
    scheduleEvents: readList(KEY.scheduleEvents),
    view: read(KEY.view, 'dashboard')
  }
}

export function saveTasks(tasks) {
  if (bridge?.save) {
    // The shell writes the file and rebuilds the reminder schedule from it.
    Promise.resolve(bridge.save({ tasks })).catch(() => { /* the next edit saves again */ })
    return
  }
  write(KEY.tasks, tasks)
}

// The copy of the desk that still lives in the browser drawer. On desktop the
// tasks are in data.json, but the notes, calendar, exams, timetable and
// preferences are only here — a backup has to carry both.
export function drawerSnapshot() {
  const out = {}
  for (const key of Object.values(KEY)) {
    try {
      const raw = localStorage.getItem(key)
      if (raw != null) out[key] = JSON.parse(raw)
    } catch (error) {
      /* skip one unreadable corner rather than fail the whole copy */
    }
  }
  return out
}

export function restoreDrawer(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') return
  for (const key of Object.values(KEY)) {
    if (Object.prototype.hasOwnProperty.call(snapshot, key)) write(key, snapshot[key])
  }
  // A copy the reader made is not the untouched first build, so no one-off
  // rewrite may run over what has just been put back.
  recordMigration(DEMO_SEEDS_MIGRATION)
  recordMigration(LEGACY_NOTES_MIGRATION)
}

// The main process can finish, snooze or delete nothing on its own except
// through a notification's buttons; when it does, it asks the desk to reload.
export function reloadTasks() {
  const bridged = tasksFromBridge()
  return Array.isArray(bridged) ? bridged.map(normalizeTask) : null
}

export function saveNotes(notes) {
  write(KEY.notes, notes)
}

export function savePrefs(prefs) {
  write(KEY.prefs, prefs)
  if (bridge?.save) {
    // Only the two preferences the reminder planner reads cross the bridge.
    Promise.resolve(bridge.save({
      settings: {
        hour12: Boolean(prefs.hour12),
        notifications: prefs.notifications !== false,
        autoUpdate: prefs.autoUpdate !== false
      }
    })).catch(() => { /* the desk keeps its own copy */ })
  }
}

export function saveTimetable(timetable) {
  // Rendered page images live in memory only: they are far too large for
  // localStorage and are re-rendered from the filed PDF's bytes on the next launch.
  const { pages, ...stored } = timetable || {}
  write(KEY.timetable, stored)
}

export function saveEvents(events) {
  write(KEY.events, events)
}

export function saveExams(exams) {
  write(KEY.exams, exams)
}

export function saveScheduleEvents(events) {
  write(KEY.scheduleEvents, events)
}

export function saveView(view) {
  write(KEY.view, view)
}

// Wipe the desk for real: every drawer is written empty rather than removed,
// because a missing key would let the demo seeds creep back in on reload.
// Returns the id of any filed PDF so the caller can delete its bytes too.
export function resetDesk() {
  let previousTimetableId = null
  try {
    const previous = read(KEY.timetable, null)
    previousTimetableId = previous?.id || null
    write(KEY.tasks, [])
    Promise.resolve(bridge?.save?.({ tasks: [] })).catch(() => { /* the reload below still clears the browser copy */ })
    write(KEY.notes, [])
    write(KEY.events, [])
    write(KEY.exams, [])
    write(KEY.scheduleEvents, [])
    write(KEY.prefs, { ...DEFAULT_PREFS })
    write(KEY.timetable, blankTimetable())
    write(KEY.view, 'dashboard')
  } catch (error) {
    /* ignore */
  }
  return { previousTimetableId }
}

let pdfjsPromise = null

function getPdfjs() {
  if (!pdfjsPromise) {
    pdfjsPromise = (async () => {
      const [pdfjs, worker] = await Promise.all([
        import('pdfjs-dist'),
        import('pdfjs-dist/build/pdf.worker.min.mjs')
      ])
      // Run the parser on the main thread. Chromium blocks module workers on
      // file:// (the packaged Electron app), and a hung worker leaves the
      // reader spinning forever. The worker module registers itself here and
      // pdf.js then uses its in-process loopback port.
      if (!globalThis.pdfjsWorker) globalThis.pdfjsWorker = worker
      return pdfjs
    })().catch((error) => {
      pdfjsPromise = null
      throw error
    })
  }
  return pdfjsPromise
}

// A display render is paced with requestAnimationFrame. Chromium can stop
// delivering frames to an occluded or minimised window, which leaves the
// render half-finished forever. Give it a moment, then finish it with print
// intent, which walks the same page with microtasks instead of frames.
async function paintPage(page, canvas, context, viewport) {
  const reset = () => {
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, canvas.width, canvas.height)
  }

  reset()
  const task = page.render({ canvasContext: context, viewport, intent: 'display' })
  const stalled = await new Promise((resolve) => {
    const timer = setTimeout(() => resolve(true), 2000)
    task.promise.then(
      () => { clearTimeout(timer); resolve(false) },
      () => { clearTimeout(timer); resolve(false) }
    )
  })

  if (!stalled) return
  try { task.cancel() } catch (error) { /* already finished */ }
  try { await task.promise } catch (error) { /* the cancel is expected */ }
  reset()
  await page.render({ canvasContext: context, viewport, intent: 'print' }).promise
}

// Rendered pages are kept large enough that the reader can zoom right in on
// the original timetable without it turning to mush.
const PDF_RENDER_WIDTH = 1500
export const MAX_TIMETABLE_PAGES = 8

async function renderPdfPages(pdf, limit = MAX_TIMETABLE_PAGES) {
  const pages = []
  const count = Math.min(pdf.numPages, limit)
  for (let number = 1; number <= count; number += 1) {
    const page = await pdf.getPage(number)
    const base = page.getViewport({ scale: 1 })
    const scale = Math.min(3, Math.max(1, PDF_RENDER_WIDTH / Math.max(1, base.width)))
    const viewport = page.getViewport({ scale })
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(viewport.width))
    canvas.height = Math.max(1, Math.round(viewport.height))
    const context = canvas.getContext('2d', { alpha: false })
    if (!context) continue
    await paintPage(page, canvas, context, viewport)
    pages.push({
      src: canvas.toDataURL('image/jpeg', 0.82),
      width: canvas.width,
      height: canvas.height
    })
    page.cleanup?.()
  }
  return pages
}

// Re-render the original pages of an already-filed PDF (kept in the app's pdfs folder).
export async function renderPdfPagesFromSource(input, limit = MAX_TIMETABLE_PAGES) {
  const pdfjs = await getPdfjs()
  const data = input instanceof Uint8Array ? input : new Uint8Array(input)
  // pdf.js 6 dropped PDFDocumentProxy.destroy(); the loading task owns the
  // transport, so destroying that is what releases the document and its worker.
  const task = pdfjs.getDocument({ data })
  const pdf = await task.promise
  try {
    return await renderPdfPages(pdf, limit)
  } finally {
    await task.destroy()
  }
}

// The folder no longer reads the timetable's text layer. It opens the PDF as
// paper: the pages are drawn once, then the reader can page through and zoom.
// This only inspects the file; the caller draws the pages afterwards.
export async function prepareTimetablePdf(file) {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const pdfjs = await getPdfjs()
  // pdf.js hands the data to its worker and detaches the buffer, so it is
  // given a copy and the original is kept for drawing the pages afterwards.
  const task = pdfjs.getDocument({ data: bytes.slice() })
  const pdf = await task.promise
  let pageCount = 0
  try {
    pageCount = pdf.numPages
  } finally {
    await task.destroy()
  }
  const pageLabel = pageCount + (pageCount === 1 ? ' page' : ' pages')
  return {
    bytes,
    pageCount,
    timetable: {
      id: 'upload-' + uid(),
      fileName: file.name,
      title: 'Timetable on file',
      sub: file.name,
      pageCount,
      pages: [],
      location: 'Original PDF · ' + pageLabel
    }
  }
}
