import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import gsap from 'gsap'
import { useGSAP } from '@gsap/react'
import TopBar from './components/TopBar.jsx'
import PaperStage from './components/PaperStage.jsx'
import TaskManager from './components/TaskManager.jsx'
import CalendarSheet from './components/CalendarSheet.jsx'
import EvidenceFolder from './components/EvidenceFolder.jsx'
import NotesView from './components/NotesView.jsx'
import SettingsView from './components/SettingsView.jsx'
import DeskProps from './components/DeskProps.jsx'
import TriFoldFolio from './components/TriFoldFolio.jsx'
import DeskScene from './components/DeskScene.jsx'
import { ReduceMotionProvider } from './components/ReduceMotionContext.jsx'
import { click, lampSwitch, warmSound } from './sound.js'
import { rollOverTask } from '../model.js'
import { repeatFromChoice } from './repeat-choice.js'
import TimekeeperCase from './components/TimekeeperCase.jsx'
import { SNOOZE_MINUTES, setTimekeeperSound, timekeeper, useTimekeeperAlarm } from './components/TimekeeperState.jsx'
import { resolveReduceMotion } from './motion.js'
import { daylightAt, sunTimes } from './sky.js'
import ReminderAlert from './components/ReminderAlert.jsx'
import {
  loadDesk, saveTasks, saveNotes, savePrefs, saveTimetable, saveEvents,
  saveExams, saveScheduleEvents, resetDesk, reloadTasks, drawerSnapshot,
  blankTimetable, prepareTimetablePdf, prepareImageTimetable, renderPdfPagesFromSource, MAX_TIMETABLE_PAGES,
  withTimeout, uid, atTime, startOfDay
} from './data.js'
import {
  storePdf, readStoredPdf, deleteStoredPdf,
  storePages, readStoredPages, deleteStoredPages
} from './pdfStore.js'
import './desk.css'

const RAIN = Array.from({ length: 16 }, (_, index) => index)

const WEATHER_TEXT = {
  0: ['Clear', 'sun'],
  1: ['Mainly Clear', 'sun'],
  2: ['Partly Cloudy', 'cloud'],
  3: ['Overcast', 'cloud'],
  45: ['Fog', 'cloud'],
  48: ['Rime Fog', 'cloud'],
  51: ['Light Drizzle', 'rain'],
  53: ['Drizzle', 'rain'],
  55: ['Heavy Drizzle', 'rain'],
  61: ['Light Rain', 'rain'],
  63: ['Rain', 'rain'],
  65: ['Heavy Rain', 'rain'],
  71: ['Light Snow', 'snow'],
  73: ['Snow', 'snow'],
  75: ['Heavy Snow', 'snow'],
  80: ['Showers', 'rain'],
  81: ['Showers', 'rain'],
  82: ['Heavy Showers', 'rain'],
  85: ['Snow Showers', 'snow'],
  86: ['Snow Showers', 'snow'],
  95: ['Thunderstorm', 'storm'],
  96: ['Thunderstorm', 'storm'],
  99: ['Thunderstorm', 'storm']
}

const WEATHER_CACHE_KEY = 'tasks-desk-weather-v1'
const LONDON = { latitude: 51.5072, longitude: -0.1276, place: 'London, UK' }

function readWeatherCache() {
  try {
    const parsed = JSON.parse(localStorage.getItem(WEATHER_CACHE_KEY) || 'null')
    if (!parsed || !Number.isFinite(parsed.temp) || typeof parsed.place !== 'string') return null
    return parsed
  } catch (error) {
    return null
  }
}

function writeWeatherCache(value) {
  try {
    localStorage.setItem(WEATHER_CACHE_KEY, JSON.stringify(value))
  } catch (error) {
    /* a full drawer is still a drawer */
  }
}

// Fetch JSON with its own deadline, relayed into the caller's abort signal.
function fetchJson(url, signal, ms) {
  const local = new AbortController()
  const relay = () => local.abort()
  if (signal?.aborted) local.abort()
  signal?.addEventListener('abort', relay)
  const timer = window.setTimeout(() => local.abort(), ms)
  return fetch(url, { signal: local.signal, headers: { Accept: 'application/json' } })
    .then((response) => {
      if (!response.ok) throw new Error('HTTP ' + response.status)
      return response.json()
    })
    .finally(() => {
      window.clearTimeout(timer)
      signal?.removeEventListener('abort', relay)
    })
}

function placeLabel(city, country) {
  return [city, country].filter(Boolean).join(', ')
}

// The browser/OS fix. Windows may hand back a network-derived position rather
// than GPS, which is exactly the precision a weather dial needs.
function devicePosition() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('geolocation unavailable'))
      return
    }
    let settled = false
    const finish = (fn, value) => {
      if (settled) return
      settled = true
      fn(value)
    }
    const timer = window.setTimeout(() => finish(reject, new Error('geolocation timeout')), 9000)
    navigator.geolocation.getCurrentPosition(
      (position) => {
        window.clearTimeout(timer)
        finish(resolve, { latitude: position.coords.latitude, longitude: position.coords.longitude })
      },
      (error) => {
        window.clearTimeout(timer)
        finish(reject, error)
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    )
  })
}

// Keyless reverse geocoders: the first names the city, the second is a spare.
async function placeForCoords({ latitude, longitude }, signal) {
  try {
    const data = await fetchJson(
      'https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=' + latitude +
      '&longitude=' + longitude + '&localityLanguage=en',
      signal, 3500
    )
    const city = data.city || data.locality || data.principalSubdivision
    const country = data.countryCode || data.countryName
    if (city) return placeLabel(city, country)
  } catch (error) {
    /* try the next gazetteer */
  }
  try {
    const data = await fetchJson(
      'https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=' + latitude + '&lon=' + longitude + '&zoom=10',
      signal, 3500
    )
    const address = data.address || {}
    const city = address.city || address.town || address.village || address.suburb || address.county
    const country = address.country_code ? String(address.country_code).toUpperCase() : address.country
    if (city) return placeLabel(city, country)
  } catch (error) {
    /* the coordinates will have to do */
  }
  return null
}

// Keyless IP lookups, tried in order. Any one of them is enough to put the
// right city on the dial when the OS will not give up a position.
const IP_LOOKUPS = [
  {
    url: 'https://ipapi.co/json/',
    read: (data) => ({ latitude: data.latitude, longitude: data.longitude, place: placeLabel(data.city, data.country_code) })
  },
  {
    url: 'https://ipwho.is/',
    read: (data) => (data && data.success !== false
      ? { latitude: data.latitude, longitude: data.longitude, place: placeLabel(data.city, data.country_code) }
      : null)
  },
  {
    url: 'https://api.ipapi.is/',
    read: (data) => (data?.location
      ? {
          latitude: data.location.latitude,
          longitude: data.location.longitude,
          place: placeLabel(data.location.city, data.location.country_code)
        }
      : null)
  }
]

async function locateByNetwork(signal) {
  for (const lookup of IP_LOOKUPS) {
    if (signal?.aborted) return null
    try {
      const data = await fetchJson(lookup.url, signal, 4500)
      const found = lookup.read(data)
      if (found && Number.isFinite(found.latitude) && Number.isFinite(found.longitude)) {
        return { ...found, place: found.place || 'Nearby' }
      }
    } catch (error) {
      /* next post office */
    }
  }
  return null
}

function useWeather(allowLocation = true) {
  const [weather, setWeather] = useState(() => {
    const cache = readWeatherCache()
    if (cache) {
      return {
        temp: cache.temp,
        label: cache.label,
        kind: cache.kind,
        place: cache.place,
        // The window needs the coordinates to work out its own sunrise.
        latitude: Number.isFinite(cache.latitude) ? cache.latitude : null,
        longitude: Number.isFinite(cache.longitude) ? cache.longitude : null
      }
    }
    return {
      temp: '--', label: 'Reading the sky', kind: 'cloud', place: 'Locating…',
      latitude: null, longitude: null
    }
  })
  const [nonce, setNonce] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    const deadline = window.setTimeout(() => controller.abort(), 20000)
    let alive = true

    // Paint one reading. The coordinates go on the dial with the place, so the
    // window can work out its own sunrise rather than everyone sharing one.
    async function paint(location) {
      try {
        const data = await fetchJson(
          'https://api.open-meteo.com/v1/forecast?latitude=' + location.latitude +
          '&longitude=' + location.longitude + '&current=temperature_2m,weather_code&timezone=auto',
          controller.signal, 8000
        )
        const code = Number(data.current?.weather_code)
        const temperature = Math.round(Number(data.current?.temperature_2m))
        if (!alive || !Number.isFinite(temperature)) return
        const [label, kind] = WEATHER_TEXT[code] || ['Cloudy', 'cloud']
        const next = {
          temp: temperature,
          label,
          kind,
          place: location.place || 'Nearby',
          latitude: location.latitude,
          longitude: location.longitude
        }
        setWeather(next)
        writeWeatherCache({ ...next, at: Date.now() })
      } catch (error) {
        /* offline: the dial keeps whatever it already showed */
      }
    }

    async function load() {
      const cache = readWeatherCache()

      // With location switched off, nothing is sent: the dial keeps its last
      // reading, or says why it has none.
      if (!allowLocation) {
        if (!cache) {
          setWeather({
            temp: '--', label: 'Location off', kind: 'cloud', place: 'Location is off',
            latitude: null, longitude: null
          })
        }
        return
      }

      // Start both routes at once: the OS fix is precise but can stall, the IP
      // lookup is coarse but quick.
      const network = locateByNetwork(controller.signal)
      const device = devicePosition()
        .then((coords) => (alive ? coords : null))
        .catch(() => null)
      const early = new Promise((resolve) => {
        window.setTimeout(() => resolve(null), 4500)
      })

      const precise = await Promise.race([device, early])
      if (!alive) return

      if (precise) {
        const place = await placeForCoords(precise, controller.signal)
        if (!alive) return
        await paint({ ...precise, place: place || 'Nearby' })
        return
      }

      // The fix is taking its time. Put the city the network knows on the dial
      // straight away, so it is never blank…
      const coarse = await network
      if (!alive) return

      if (coarse) await paint(coarse)
      else if (!cache) await paint({ ...LONDON, place: LONDON.place })

      // …then swap it for the precise fix when the OS finally hands one over.
      // That is the difference between the right city and the right street.
      const settled = await device
      if (!alive || !settled) return
      const place = await placeForCoords(settled, controller.signal)
      if (!alive) return
      await paint({ ...settled, place: place || coarse?.place || 'Nearby' })
    }

    load()
    return () => {
      alive = false
      window.clearTimeout(deadline)
      controller.abort()
    }
  }, [nonce, allowLocation])

  return {
    weather,
    refresh: () => setNonce((value) => value + 1)
  }
}

export default function App() {
  const initial = useMemo(() => loadDesk(), [])
  const [now, setNow] = useState(Date.now())
  // The room is the front door. The folio, the watch and the wall notes are
  // real objects in the 3D scene, and opening one brings up its paper.
  const [view, setView] = useState('room')
  const [previous, setPrevious] = useState(null)
  const [tick, setTick] = useState(0)
  const [tasks, setTasks] = useState(initial.tasks)
  const [notes, setNotes] = useState(initial.notes)
  const [prefs, setPrefs] = useState(initial.prefs)
  // Windows' reduce-motion setting is read as its own value and kept out of
  // the saved preferences. Only the desk switch writes a choice down, so a
  // Windows setting that is off at the next launch is off in the desk too.
  const [osReduce, setOsReduce] = useState(() => (
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false
  ))
  const reduceMotion = resolveReduceMotion(prefs.reduceMotionChoice, osReduce)
  const [events, setEvents] = useState(initial.events || [])
  const [exams, setExams] = useState(initial.exams || [])
  const [scheduleEvents, setScheduleEvents] = useState(initial.scheduleEvents || [])
  const [timetable, setTimetable] = useState(() => initial.timetable || blankTimetable())
  const [uploadState, setUploadState] = useState({ status: 'idle', message: '' })
  const [selectedDay, setSelectedDay] = useState(null)
  const [expandedSection, setExpandedSection] = useState(null)
  const [folioOpen, setFolioOpen] = useState(false)
  const [roomPanel, setRoomPanel] = useState(null)
  // The alarm outlives the room: the shell shows it in every other view, where
  // the ringing watch cannot be seen.
  const alarmStanding = useTimekeeperAlarm()
  // The watch and the case are one gesture: whatever raises the case springs
  // the cover, and putting the case away latches it shut again.
  const watchRef = useRef(null)
  const openTimekeeper = () => {
    watchRef.current?.(true)
    setRoomPanel('stopwatch')
  }
  const closeTimekeeper = () => {
    watchRef.current?.(false)
    setRoomPanel(null)
  }
  // The line a clicked reminder opened, and lines that fell due while closed.
  const [focusTask, setFocusTask] = useState(null)
  const [missed, setMissed] = useState([])
  const [quickAdd, setQuickAdd] = useState(0)
  const [lamp, setLamp] = useState(() => {
    try { return localStorage.getItem('tasks-desk-theme') === 'off' ? 'off' : 'on' } catch (error) { return 'on' }
  })
  const deskRef = useRef(null)
  const [menuHeight, setMenuHeight] = useState(0)
  const { weather } = useWeather(prefs.useLocation !== false)

  // The room canvas runs the full window, under the menu. The scene frames
  // itself for the strip below the bar, so the bar covers overscan instead of
  // the top of the window, where the moon rides. Measured rather than assumed:
  // the bar changes height with the window and wraps when it is narrow.
  useLayoutEffect(() => {
    const bar = deskRef.current?.querySelector('.top-bar')
    if (!bar) return undefined
    const measure = () => setMenuHeight(Math.round(bar.getBoundingClientRect().height))
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(bar)
    return () => observer.disconnect()
  }, [])

  useEffect(() => { saveTasks(tasks) }, [tasks])
  useEffect(() => { saveNotes(notes) }, [notes])
  useEffect(() => { savePrefs(prefs) }, [prefs])
  useEffect(() => { saveEvents(events) }, [events])
  useEffect(() => { saveExams(exams) }, [exams])
  useEffect(() => { saveScheduleEvents(scheduleEvents) }, [scheduleEvents])

  // The shell's rolling copies carry the whole desk, so it needs the half only
  // the renderer can read. Debounced: notes save on every keystroke and one
  // send a second is plenty for a launch-time copy.
  useEffect(() => {
    const send = typeof window !== 'undefined' ? window.taskBridge?.saveDrawer : null
    if (typeof send !== 'function') return undefined
    const timer = setTimeout(() => {
      Promise.resolve(send(drawerSnapshot())).catch(() => { /* the next change sends again */ })
    }, 800)
    return () => clearTimeout(timer)
  }, [tasks, notes, prefs, events, exams, scheduleEvents, timetable, view])

  // Reduced motion is written on the root element so CSS can stop the rain and
  // any other drifting decoration, whether it came from Windows or the desk's
  // own switch.
  useEffect(() => {
    document.documentElement.dataset.motion = reduceMotion ? 'reduced' : 'full'
  }, [reduceMotion])

  // Windows' own setting is followed until the desk switch is used. Changing
  // it in Windows changes the desk; a choice made at the desk is stored and
  // outlasts it, because the OS value is never written down as a choice.
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    const follow = () => setOsReduce(media.matches)
    follow()
    media.addEventListener?.('change', follow)
    return () => media.removeEventListener?.('change', follow)
  }, [])

  // A renderer failure is invisible once the window closes. Send a short
  // description through the bridge so it lands in casebook.log.
  useEffect(() => {
    const log = window.taskBridge?.log
    if (typeof log !== 'function') return undefined
    const onError = (event) => {
      log('error', (event.message || 'renderer error') + ' at ' + (event.filename || 'unknown') + ':' + (event.lineno || 0))
    }
    const onRejection = (event) => {
      const reason = event.reason
      log('error', 'unhandled rejection: ' + (reason?.stack || reason?.message || String(reason)))
    }
    window.addEventListener('error', onError)
    window.addEventListener('unhandledrejection', onRejection)
    return () => {
      window.removeEventListener('error', onError)
      window.removeEventListener('unhandledrejection', onRejection)
    }
  }, [])

  // Only the driver gets a read-only window onto the live preferences; a
  // normal launch has no test hook, so this never exists.
  useEffect(() => {
    if (typeof window.taskBridge?.testHook !== 'function') return undefined
    window.__casebookDebug = { prefs: () => prefs }
    return () => { delete window.__casebookDebug }
  }, [prefs])

  // The shell's actions: the Windows-wide quick-capture shortcut, and the
  // section a tray menu asks for.
  useEffect(() => {
    const off = window.taskBridge?.onAction?.((payload) => {
      // The Windows-wide quick-capture shortcut lands on the task composer.
      if (payload?.type === 'quick-add') {
        setRoomPanel(null)
        setPrevious(null)
        setView('dashboard')
        setFolioOpen(true)
        setQuickAdd((value) => value + 1)
      }
    })
    return () => {
      if (typeof off === 'function') off()
    }
  }, [])

  // A notification's buttons act in the main process, which then asks the desk
  // to pick the new state up from the file it just wrote. A click on the toast
  // instead names the task, so the desk opens on that line.
  useEffect(() => {
    const onAction = window.taskBridge?.onAction
    if (!onAction) return undefined
    return onAction((payload) => {
      if (payload?.action === 'open' && payload.taskId) {
        setRoomPanel(null)
        setPrevious(null)
        setView('dashboard')
        setFolioOpen(true)
        setTick((value) => value + 1)
        setFocusTask(payload.taskId)
        return
      }
      if (!payload?.tasksChanged) return
      const next = reloadTasks()
      if (!next) return
      setTasks((current) => (JSON.stringify(current) === JSON.stringify(next) ? current : next))
    })
  }, [])

  // Lines that fell due while the app was closed are read once at launch, then
  // stamped as noticed in main so the same brief does not come back on reboot.
  useEffect(() => {
    const bridge = window.taskBridge
    if (!bridge?.missed) return undefined
    let alive = true
    Promise.resolve(bridge.missed())
      .then((list) => {
        if (!alive || !Array.isArray(list) || !list.length) return
        setMissed(list)
        Promise.resolve(bridge.acknowledgeMissed?.(list.map((item) => item.id))).catch(() => {})
      })
      .catch(() => { /* the browser has no shell */ })
    return () => { alive = false }
  }, [])

  // Ctrl/⌘+K files a line without walking to the casebook first.
  useEffect(() => {
    const onKey = (event) => {
      if (!(event.ctrlKey || event.metaKey) || String(event.key).toLowerCase() !== 'k') return
      event.preventDefault()
      setRoomPanel(null)
      setPrevious(null)
      setView('dashboard')
      setFolioOpen(true)
      setTick((value) => value + 1)
      setQuickAdd((value) => value + 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    document.documentElement.dataset.lamp = lamp
    try { localStorage.setItem('tasks-desk-theme', lamp) } catch (error) { /* private mode */ }
  }, [lamp])

  useEffect(() => {
    setTimekeeperSound(prefs.sound)
    if (!prefs.sound) return undefined
    const timer = setTimeout(warmSound, 1500)
    return () => clearTimeout(timer)
  }, [prefs.sound])

  // The room's light reaches the case as well: it leans on the lamp and on
  // where the sun actually is, so the panel is never lit for another hour.
  useEffect(() => {
    const date = new Date(now)
    const hour = date.getHours() + date.getMinutes() / 60
    const latitude = Number.isFinite(weather?.latitude) ? weather.latitude : 51.5
    const longitude = Number.isFinite(weather?.longitude) ? weather.longitude : -0.13
    const daylight = daylightAt(hour, sunTimes(date, latitude, longitude))
    document.documentElement.dataset.light = daylight > 0.55 ? 'day' : daylight > 0.08 ? 'dusk' : 'night'
  }, [now, weather])

  // Leaving the room puts the case away and latches the watch, so the desk is
  // never left with an open cover and no timekeeper beside it.
  useEffect(() => {
    if (view === 'room') return
    setRoomPanel((panel) => (panel ? null : panel))
    watchRef.current?.(false)
  }, [view])


  // The drawn pages live in a cache beside the PDF. Probe that cache as soon as
  // the desk is up, not when the folder is opened, so the paper is already in
  // hand by the time the reader asks for it. Only the redraw (the slow part)
  // waits for the folder to actually open.
  const [cacheMissed, setCacheMissed] = useState(null)

  useEffect(() => {
    if (!timetable || timetable.id === 'blank' || timetable.pages?.length) return undefined
    const id = timetable.id
    let cancelled = false
    const timer = window.setTimeout(() => {
      withTimeout(readStoredPages(id), 8000, 'the drawn pages')
        .then((cached) => {
          if (cancelled) return
          if (!cached?.length) { setCacheMissed(id); return }
          setUploadState({ status: 'idle', message: '' })
          setTimetable((current) => (
            current && current.id === id ? { ...current, pages: cached } : current
          ))
        })
        .catch(() => { if (!cancelled) setCacheMissed(id) })
    }, 140)
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [timetable.id, timetable.pages?.length])

  // If the cache has nothing, draw the filed PDF again. Every step has a
  // deadline: the folder shows an answer instead of "Fetching the filed pages…"
  // for the rest of the session.
  useEffect(() => {
    if (!timetable || timetable.id === 'blank' || timetable.pages?.length) return undefined
    if (cacheMissed !== timetable.id) return undefined
    const id = timetable.id
    let cancelled = false

    const apply = (pages) => {
      if (cancelled || !pages?.length) return
      setUploadState({ status: 'idle', message: '' })
      setTimetable((current) => (
        current && current.id === id ? { ...current, pages } : current
      ))
    }

    const recover = (message) => {
      if (cancelled) return
      setUploadState({ status: 'error', message })
      // A reader's own file is only reported.
    }

    ;(async () => {
      try {
        const blob = await withTimeout(readStoredPdf(id), 10000, 'the filed PDF')
        if (cancelled) return
        if (!blob) { recover('The filed PDF is missing. File it again.'); return }
        const bytes = new Uint8Array(await blob.arrayBuffer())
        const pages = await withTimeout(
          renderPdfPagesFromSource(bytes, MAX_TIMETABLE_PAGES), 30000, 'the filed PDF'
        )
        if (cancelled) return
        if (!pages?.length) { recover('The filed PDF could not be drawn. File it again.'); return }
        apply(pages)
        storePages(id, pages).catch(() => { /* the next launch can draw it again */ })
      } catch (error) {
        console.warn('The filed PDF page could not be re-rendered', error)
        recover('The filed PDF could not be drawn. File it again.')
      }
    })()
    return () => { cancelled = true }
  }, [timetable.id, timetable.pages?.length, cacheMissed])


  useGSAP(() => {
    if (reduceMotion) return
    gsap.utils.toArray('.rain-drop').forEach((drop, index) => {
      gsap.fromTo(drop,
        { y: -60, opacity: 0 },
        {
          y: 250,
          opacity: 0.55,
          duration: 1.1 + (index % 5) * 0.22,
          repeat: -1,
          delay: index * 0.19,
          ease: 'none'
        }
      )
    })
  }, { scope: deskRef })

  const switchView = (next) => {
    if (next === view) return
    click(prefs.sound)
    setExpandedSection(null)
    setPrevious(view === 'room' ? null : view)
    setView(next)
    setTick((value) => value + 1)
    if (next === 'dashboard') setFolioOpen(true)
    if (next === 'room') {
      setRoomPanel(null)
      setFolioOpen(false)
    }
  }

  // Clicking the 3D folio opens the real one straight away. There is no shut
  // cover waiting on screen: the paper folio hands the desk back to the room.
  const openFolioFromRoom = () => {
    setRoomPanel(null)
    setFolioOpen(true)
    setPrevious(null)
    setView('dashboard')
    setTick((value) => value + 1)
    click(prefs.sound)
  }

  const handleFolioChange = useCallback((open) => {
    setFolioOpen(open)
    if (!open) {
      // Never leave the closed leather cover sitting on the desk. The three
      // papers give way to the 3D casebook, which folds itself shut in the room.
      setView((current) => (current === 'dashboard' ? 'room' : current))
    }
  }, [])

  // Completing a repeating line files the next occurrence beside it, through
  // the same rollover the scheduler uses, so neither path can drift.
  const completeOne = (task, doneAt) => {
    const done = { ...task, done: true, doneAt, snoozeUntil: 0 }
    const next = rollOverTask(done, doneAt)
    return next ? [done, next] : [done]
  }

  const toggleTask = (id) => {
    const doneAt = Date.now()
    setTasks((items) => items.flatMap((task) => {
      if (task.id !== id) return [task]
      if (task.done) return [{ ...task, done: false, doneAt: null }]
      return completeOne(task, doneAt)
    }))
    click(prefs.sound)
  }

  const addTask = ({ title, dueAt, note, urgent, remindBefore, repeat }) => {
    const id = uid()
    setTasks((items) => [...items, {
      id,
      title,
      dueAt,
      note,
      urgent: Boolean(urgent),
      done: false,
      // A repeat turns the line into a series; this is its first occurrence.
      ...(repeat ? { repeat, seriesId: id } : {}),
      // A lead of its own, in minutes; the scheduler reads this instead of the
      // desk's at-the-due-time default.
      ...(Array.isArray(remindBefore) && remindBefore.length ? { remindBefore } : {})
    }])
    click(prefs.sound)
  }

  // The card can turn the line it opened into a daily or weekly one before it
  // is filed, so Done rolls the next occurrence in.
  const setTaskRepeat = (id, choice) => {
    setTasks((items) => items.map((task) => {
      if (task.id !== id) return task
      const repeat = repeatFromChoice(choice, task.dueAt)
      if (!repeat) {
        const cleared = { ...task }
        delete cleared.repeat
        delete cleared.seriesId
        return cleared
      }
      return { ...task, repeat, seriesId: task.seriesId || task.id }
    }))
  }

  // The reminder card acts on the line the toast opened, without hunting.
  const markDone = (id) => {
    const doneAt = Date.now()
    setTasks((items) => items.flatMap((task) => (
      task.id === id ? completeOne(task, doneAt) : [task]
    )))
    setFocusTask(null)
    click(prefs.sound)
  }

  const snoozeTask = (id, value) => {
    let until
    if (value === 'tomorrow') {
      const d = new Date()
      d.setDate(d.getDate() + 1)
      d.setHours(9, 0, 0, 0)
      until = d.getTime()
    } else {
      until = Date.now() + Number(value) * 60000
    }
    setTasks((items) => items.map((task) => (
      task.id === id ? { ...task, snoozeUntil: until, notifiedFor: null } : task
    )))
    setFocusTask(null)
  }

  const toggleTaskUrgent = (id) => {
    setTasks((items) => items.map((task) => (
      task.id === id ? { ...task, urgent: !task.urgent } : task
    )))
  }

  const deleteTask = (id) => {
    const task = tasks.find((item) => item.id === id)
    const stepCount = task?.subtasks?.length || 0
    if (stepCount > 0) {
      const confirmed = window.confirm(
        'Delete “' + task.title + '” and its ' + stepCount +
        (stepCount === 1 ? ' step?' : ' steps?') + ' This cannot be undone.'
      )
      if (!confirmed) return
    }
    setTasks((items) => items.filter((item) => item.id !== id))
  }

  const addSubtask = (taskId, title) => {
    if (!title?.trim()) return
    setTasks((items) => items.map((task) => (
      task.id === taskId
        ? {
            ...task,
            subtasksOpen: true,
            subtasks: [...(task.subtasks || []), { id: uid(), title: title.trim(), done: false, doneAt: null }]
          }
        : task
    )))
    click(prefs.sound)
  }

  const toggleSubtask = (taskId, stepId) => {
    const task = tasks.find((item) => item.id === taskId)
    if (!task) return
    const steps = Array.isArray(task.subtasks) ? task.subtasks : []
    const step = steps.find((entry) => entry.id === stepId)
    if (!step) return
    // Every step is ticked by this click: done here and not done in the copy
    // this render is holding.
    const finishes = !step.done && !task.done && steps.length > 0 &&
      steps.every((entry) => entry.id === stepId || entry.done)
    // The tick itself is applied to the state the updater is handed, not to
    // this render's copy, so two quick ticks cannot overwrite each other.
    setTasks((items) => items.map((item) => {
      if (item.id !== taskId) return item
      const current = Array.isArray(item.subtasks) ? item.subtasks : []
      return {
        ...item,
        subtasks: current.map((entry) => (
          entry.id === stepId
            ? { ...entry, done: !entry.done, doneAt: entry.done ? null : Date.now() }
            : entry
        ))
      }
    }))

    if (finishes) {
      const confirmed = window.confirm(
        'Every step of “' + task.title + '” is done. Mark the main task complete as well?'
      )
      if (confirmed) {
        setTasks((items) => items.map((item) => (
          item.id === taskId ? { ...item, done: true, doneAt: Date.now() } : item
        )))
        click(prefs.sound)
      }
    }
  }

  const updateSubtask = (taskId, stepId, title) => {
    const clean = title?.trim()
    if (!clean) return
    setTasks((items) => items.map((task) => (
      task.id === taskId
        ? {
            ...task,
            subtasks: (task.subtasks || []).map((step) => (
              step.id === stepId ? { ...step, title: clean } : step
            ))
          }
        : task
    )))
  }

  const deleteSubtask = (taskId, stepId) => {
    setTasks((items) => items.map((task) => (
      task.id === taskId
        ? { ...task, subtasks: (task.subtasks || []).filter((step) => step.id !== stepId) }
        : task
    )))
  }

  const toggleSubtasksOpen = (taskId) => {
    setTasks((items) => items.map((task) => (
      task.id === taskId ? { ...task, subtasksOpen: task.subtasksOpen === false } : task
    )))
  }

  const addEvent = ({ title, time, urgent, date, tone = 'cream' }) => {
    const [hours, minutes] = String(time || '09:00').split(':').map(Number)
    const safeHours = Number.isFinite(hours) ? hours : 0
    const safeMinutes = Number.isFinite(minutes) ? minutes : 0
    setEvents((items) => [...items, {
      id: uid(),
      title,
      time: String(safeHours).padStart(2, '0') + ':' + String(safeMinutes).padStart(2, '0'),
      urgent: Boolean(urgent),
      tone,
      date: atTime(startOfDay(date || Date.now()), safeHours, safeMinutes)
    }])
    click(prefs.sound)
  }

  // Editing keeps the event on its day; only the title, time, colour and flag
  // can change. A new time still re-anchors the timestamp so the day sorts.
  const updateEvent = (id, patch) => {
    setEvents((items) => items.map((event) => {
      if (event.id !== id) return event
      const next = { ...event, ...patch }
      if (patch.time) {
        const [hours, minutes] = String(patch.time).split(':').map(Number)
        const safeHours = Number.isFinite(hours) ? hours : 0
        const safeMinutes = Number.isFinite(minutes) ? minutes : 0
        next.time = String(safeHours).padStart(2, '0') + ':' + String(safeMinutes).padStart(2, '0')
        next.date = atTime(startOfDay(event.date), safeHours, safeMinutes)
      }
      return next
    }))
    click(prefs.sound)
  }

  const toggleEventUrgent = (id) => {
    setEvents((items) => items.map((event) => (
      event.id === id ? { ...event, urgent: !event.urgent } : event
    )))
  }

  const deleteEvent = (id) => {
    setEvents((items) => items.filter((event) => event.id !== id))
  }

  const cleanSchedule = (draft, nameKey) => ({
    [nameKey]: String(draft[nameKey] || '').trim(),
    date: draft.date,
    time: draft.time || '09:00',
    ...(nameKey === 'subject'
      ? { venue: String(draft.venue || '').trim(), syllabus: String(draft.syllabus || '').trim() }
      : { location: String(draft.location || '').trim(), notes: String(draft.notes || '').trim() })
  })

  const addExam = (draft) => {
    const clean = cleanSchedule(draft, 'subject')
    if (!clean.subject) return
    setExams((items) => [...items, { id: uid(), ...clean }])
    click(prefs.sound)
  }

  const updateExam = (id, draft) => {
    const clean = cleanSchedule(draft, 'subject')
    if (!clean.subject) return
    setExams((items) => items.map((exam) => (exam.id === id ? { ...exam, ...clean } : exam)))
    click(prefs.sound)
  }

  const deleteExam = (id) => {
    setExams((items) => items.filter((exam) => exam.id !== id))
  }

  const addScheduleEvent = (draft) => {
    const clean = cleanSchedule(draft, 'name')
    if (!clean.name) return
    setScheduleEvents((items) => [...items, { id: uid(), ...clean }])
    click(prefs.sound)
  }

  const updateScheduleEvent = (id, draft) => {
    const clean = cleanSchedule(draft, 'name')
    if (!clean.name) return
    setScheduleEvents((items) => items.map((event) => (event.id === id ? { ...event, ...clean } : event)))
    click(prefs.sound)
  }

  const deleteScheduleEvent = (id) => {
    setScheduleEvents((items) => items.filter((event) => event.id !== id))
  }

  const toggleLamp = useCallback(() => {
    const next = lamp === 'on' ? 'off' : 'on'
    lampSwitch(prefs.sound, next === 'on')
    setLamp(next)
  }, [lamp, prefs.sound])

  const updatePrefs = (patch) => {
    setPrefs((current) => ({ ...current, ...patch }))
    if (patch.sound) click(true)
  }

  const updateNote = (id, patch) => {
    setNotes((items) => items.map((note) => note.id === id ? { ...note, ...patch } : note))
  }

  const addNote = () => {
    const tones = ['cream', 'manila', 'sage', 'blush']
    const note = {
      id: uid(),
      title: 'NEW SCRAP',
      body: '',
      rotation: [-3, 2.4, -1.4, 3.2][Math.floor(Math.random() * 4)],
      tone: tones[Math.floor(Math.random() * tones.length)]
    }
    setNotes((items) => [...items, note])
    click(prefs.sound)
  }

  const deleteNote = (id) => {
    setNotes((items) => items.filter((note) => note.id !== id))
  }

  // File a PDF as paper: the pages are drawn once, stored with the small
  // summary, and the original bytes are kept for the next launch. No text is
  // extracted from the document any more.
  const uploadPdf = async (file) => {
    if (!file) return
    const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name)
    const isImage = /^image\//.test(file.type) || /\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(file.name)
    if (!isPdf && !isImage) {
      setUploadState({ status: 'error', message: 'That paper is not a PDF or image.' })
      return
    }
    if (file.size > 20 * 1024 * 1024) {
      setUploadState({ status: 'error', message: 'The file is over 20 MB.' })
      return
    }
    setUploadState({ status: 'parsing', message: 'Filing the paper…' })
    try {
      let next
      if (isImage) {
        const { timetable: filed } = await withTimeout(
          prepareImageTimetable(file), 20000, 'the image'
        )
        next = { ...filed }
      } else {
        const { timetable: filed, bytes, pageCount } = await withTimeout(
          prepareTimetablePdf(file), 20000, 'the PDF'
        )
        const pages = await withTimeout(
          renderPdfPagesFromSource(bytes, MAX_TIMETABLE_PAGES), 30000, 'the PDF'
        )
        if (!pages.length) {
          setUploadState({ status: 'error', message: 'That PDF has no page to draw.' })
          return
        }
        next = { ...filed, pages }
      }

      const previousId = timetable?.id
      setTimetable(next)
      saveTimetable(next)
      storePdf(next.id, file).catch((error) => {
        console.warn('The original file could not be kept for next time', error)
      })
      if (next.pages?.length) {
        storePages(next.id, next.pages).catch(() => { /* drawn again next launch */ })
      }
      if (previousId && previousId !== 'blank' && previousId !== next.id) {
        deleteStoredPdf(previousId).catch(() => { /* already gone */ })
        deleteStoredPages(previousId).catch(() => { /* already gone */ })
      }

      const pageLabel = next.pageCount === 1 ? '1 page' : next.pageCount + ' pages'
      setUploadState({ status: 'ok', message: 'Filed ' + pageLabel + ' · zoom in to read' })
    } catch (error) {
      console.warn('Timetable file could not be read', error)
      setUploadState({ status: 'error', message: 'The file could not be read. Try another one.' })
    }
  }

  // Take the paper out of the folder without touching the rest of the desk.
  const clearTimetable = () => {
    const previousId = timetable?.id
    const blank = blankTimetable()
    setTimetable(blank)
    saveTimetable(blank)
    setUploadState({ status: 'idle', message: '' })
    if (previousId && previousId !== 'blank') {
      deleteStoredPdf(previousId).catch(() => { /* already gone */ })
      deleteStoredPages(previousId).catch(() => { /* already gone */ })
    }
  }


  const resetTheDesk = () => {
    const confirmed = window.confirm(
      'Empty the desk? Every task, step, note, calendar entry, exam, event and filed PDF is deleted. This cannot be undone.'
    )
    if (!confirmed) return
    const { previousTimetableId } = resetDesk()
    const cleanup = previousTimetableId && previousTimetableId !== 'sample' && previousTimetableId !== 'blank'
      ? Promise.all([
        deleteStoredPdf(previousTimetableId).catch(() => { /* already gone */ }),
        deleteStoredPages(previousTimetableId).catch(() => { /* already gone */ })
      ])
      : Promise.resolve()
    // Reload once the bytes are gone, but never hang the reset on storage.
    Promise.race([
      cleanup,
      new Promise((resolve) => { window.setTimeout(resolve, 800) })
    ]).finally(() => window.location.reload())
  }

  const content = (which) => {
    if (which === 'notes') {
      return (
        <NotesView
          notes={notes}
          onChange={updateNote}
          onAdd={addNote}
          onDelete={deleteNote}
        />
      )
    }
    if (which === 'settings') {
      return (
        <SettingsView
          prefs={prefs}
          onChange={updatePrefs}
          weather={weather}
          timetable={timetable}
          tasks={tasks}
          now={now}
          lamp={lamp}
          onToggleLamp={(on) => { lampSwitch(prefs.sound, on); setLamp(on ? 'on' : 'off') }}
          reduceMotion={reduceMotion}
          osReduce={osReduce}
          onReset={resetTheDesk}
        />
      )
    }
    return (
      <TriFoldFolio
        leftContent={
          <TaskManager
            tasks={tasks}
            onToggle={toggleTask}
            onAdd={addTask}
            onUrgent={toggleTaskUrgent}
            onDelete={deleteTask}
            onRepeat={setTaskRepeat}
            onAddSubtask={addSubtask}
            onToggleSubtask={toggleSubtask}
            onUpdateSubtask={updateSubtask}
            onDeleteSubtask={deleteSubtask}
            onToggleSubtasksOpen={toggleSubtasksOpen}
            selectedDay={selectedDay}
            showCompleted={prefs.showCompleted}
            hour12={prefs.hour12}
            quickAddSignal={quickAdd}
            focusTaskId={focusTask}
          />
        }
        centerContent={
          <CalendarSheet
            now={now}
            tasks={tasks}
            events={events}
            selectedDay={selectedDay}
            onSelectDay={setSelectedDay}
            onAddEvent={addEvent}
            onUpdateEvent={updateEvent}
            onToggleEventUrgent={toggleEventUrgent}
            onDeleteEvent={deleteEvent}
          />
        }
        open={folioOpen}
        onOpenChange={handleFolioChange}
        sound={prefs.sound}
        rightContent={
          <EvidenceFolder
            timetable={timetable}
            uploadState={uploadState}
            onFile={uploadPdf}
            onClear={clearTimetable}
            exams={exams}
            scheduleEvents={scheduleEvents}
            onAddExam={addExam}
            onUpdateExam={updateExam}
            onDeleteExam={deleteExam}
            onAddScheduleEvent={addScheduleEvent}
            onUpdateScheduleEvent={updateScheduleEvent}
            onDeleteScheduleEvent={deleteScheduleEvent}
          />
        }
      />
    )
  }

  const desk = (
    <div className={'desk view-' + view + (expandedSection ? ' is-section-open' : '')} ref={deskRef}>
      <DeskScene
        onToggleLamp={toggleLamp}
        lampOn={lamp === 'on'}
        active={view === 'room' && !roomPanel}
        notes={notes}
        weather={weather}
        folioOpen={folioOpen}
        onOpenFolio={openFolioFromRoom}
        onOpenNotes={() => switchView('notes')}
        onOpenStopwatch={() => (roomPanel === 'stopwatch' ? closeTimekeeper() : openTimekeeper())}
        watchRef={watchRef}
        timekeeperOpen={roomPanel === 'stopwatch'}
        sound={prefs.sound}
        reduceMotion={reduceMotion}
        menuInset={menuHeight}
        scheduleEvents={scheduleEvents}
      />
      <div className="ambient-window" aria-hidden="true">
        <span className="ambient-window__glow" />
        <span className="ambient-window__city" />
        <span className="ambient-window__tower">
          <span className="ambient-window__clock" />
          <span className="ambient-window__windows" />
        </span>
        {!reduceMotion && (
          <span className="rain">
            {RAIN.map((drop) => (
              <span
                className="rain-drop"
                key={drop}
                style={{ animationDelay: `${(drop % 8) * 0.31 - 1.2}s`, animationDuration: `${2.1 + (drop % 5) * 0.22}s` }}
              />
            ))}
          </span>
        )}
        <span className="ambient-window__frame" />
      </div>
      <div className="ambient-lamp" aria-hidden="true" />
      <div className="desk-grain" aria-hidden="true" />
      <div className="desk-vignette" aria-hidden="true" />
      <span className="desk-scratch desk-scratch--a" aria-hidden="true" />
      <span className="desk-scratch desk-scratch--b" aria-hidden="true" />
      <span className="desk-scratch desk-scratch--c" aria-hidden="true" />

      <TopBar
        view={view}
        onChange={switchView}
        weather={weather}
        now={now}
      />

      {view !== 'room' && (
        <main className="desk-main">
          <PaperStage
            view={view}
            previous={previous}
            tick={tick}
            onDone={() => setPrevious(null)}
          >
            {content}
          </PaperStage>
        </main>
      )}

      {view !== 'room' && (
        <DeskProps
          notes={notes}
          onOpenNotes={() => switchView('notes')}
          folioOpen={folioOpen}
        />
      )}

      {focusTask && (
        <ReminderAlert
          task={tasks.find((task) => task.id === focusTask) || null}
          hour12={prefs.hour12}
          onDone={markDone}
          onSnooze={snoozeTask}
          onRepeat={setTaskRepeat}
          onClose={() => setFocusTask(null)}
        />
      )}

      {view !== 'room' && missed.length > 0 && (
        <div className="missed-strip" role="status">
          <span className="missed-strip__label">While you were out</span>
          <span className="missed-strip__list">
            {missed.slice(0, 4).map((item) => (
              <span className="missed-strip__item" key={item.id}>{item.title}</span>
            ))}
            {missed.length > 4 && (
              <span className="missed-strip__item">+{missed.length - 4} more</span>
            )}
          </span>
          <button type="button" className="missed-strip__close" onClick={() => setMissed([])}>
            Noted
          </button>
        </div>
      )}

      {view !== 'room' && alarmStanding && (
        <div className="timer-strip">
          <span className="timer-strip__label">Timekeeper</span>
          <span className="timer-strip__text">
            The timer has finished — the watch on the desk is ringing.
          </span>
          <button
            type="button"
            className="timer-strip__action"
            onClick={() => timekeeper.snoozeTimer()}
          >
            {SNOOZE_MINUTES} more minutes
          </button>
          <button
            type="button"
            className="timer-strip__action"
            onClick={() => { switchView('room'); openTimekeeper() }}
          >
            Answer
          </button>
        </div>
      )}

      <span className="visually-hidden" role="status" aria-live="polite">
        {alarmStanding ? 'The timer has finished. The watch on the desk is ringing.' : ''}
      </span>

      <span className="desk-signature" aria-hidden="true">TODAY'S DESK · PRIVATE PAPERS</span>

      {view === 'room' && (
        <div className="room-hud">
          <p className="room-hud__hint">Drag or press ← → to look around · Home faces the desk · touch the lamp, the folio, the watch or the notes</p>
          <div className="room-hud__actions" role="group" aria-label="Desk objects">
            <button type="button" onClick={toggleLamp}>
              {lamp === 'on' ? 'Lamp off' : 'Lamp on'}
            </button>
            <button type="button" onClick={openFolioFromRoom}>Open casebook</button>
            <button
              type="button"
              data-timekeeper-trigger
              onClick={() => (roomPanel === 'stopwatch' ? closeTimekeeper() : openTimekeeper())}
            >
              Timekeeper
            </button>
            <button type="button" onClick={() => switchView('notes')}>Wall notes</button>
          </div>
        </div>
      )}

      <TimekeeperCase
        open={roomPanel === 'stopwatch'}
        onClose={closeTimekeeper}
      />

    </div>
  )

  return <ReduceMotionProvider value={reduceMotion}>{desk}</ReduceMotionProvider>
}
