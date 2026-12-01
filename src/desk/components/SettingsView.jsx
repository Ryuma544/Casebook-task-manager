import { useEffect, useRef, useState } from 'react'
import { Bell, Volume2, Clock, ListChecks, Lamp, FileText, MapPin, Trash2, ShieldCheck, ClipboardList, FolderOpen, Timer, Power, Download, Upload, ScrollText, Copy, RotateCcw } from 'lucide-react'
import { useGSAP } from '@gsap/react'
import gsap from 'gsap'
import { fmtBriefDate, restoreDrawer } from '../data.js'
import { canMoveFiles, exportDesk, importDesk } from '../backup.js'

function Toggle({ checked, onChange, label }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className={'desk-toggle' + (checked ? ' is-on' : '')}
      onClick={() => onChange(!checked)}
    >
      <span className="desk-toggle__track" aria-hidden="true">
        <span className="desk-toggle__knob" />
      </span>
      <span className="desk-toggle__state">{checked ? 'ON' : 'OFF'}</span>
    </button>
  )
}

export default function SettingsView({
  prefs, onChange, weather, timetable, tasks, now, lamp, onToggleLamp, reduceMotion, osReduce, onReset
}) {
  const sheetRef = useRef(null)

  // Start at login and the armed count live in the shell, not in the desk's
  // preferences, so they are read from it and written straight back.
  const [shellInfo, setShellInfo] = useState(null)
  useEffect(() => {
    const bridge = typeof window !== 'undefined' ? window.taskBridge : null
    if (!bridge?.info) return undefined
    let alive = true
    bridge.info()
      .then((info) => { if (alive) setShellInfo(info || {}) })
      .catch(() => { /* no shell, no switch */ })
    return () => { alive = false }
  }, [])

  const startAtLogin = shellInfo ? Boolean(shellInfo.startAtLogin) : null

  const changeStartAtLogin = async (checked) => {
    const bridge = typeof window !== 'undefined' ? window.taskBridge : null
    if (!bridge?.startAtLogin) return
    try {
      const enabled = await bridge.startAtLogin(checked)
      setShellInfo((info) => ({ ...(info || {}), startAtLogin: Boolean(enabled) }))
    } catch (error) {
      /* leave the switch showing the state the OS still has */
    }
  }

  // The updater lives in the shell; the desk only reads its state and asks it
  // to check or install. Events arrive on the same channel as reminder actions.
  const [update, setUpdate] = useState(null)
  useEffect(() => {
    const bridge = typeof window !== 'undefined' ? window.taskBridge : null
    if (!bridge?.updatesStatus) return undefined
    let alive = true
    bridge.updatesStatus()
      .then((info) => { if (alive) setUpdate(info || null) })
      .catch(() => { /* leave the block reading the channel */ })
    const off = bridge.onAction?.((payload) => {
      if (payload?.type === 'update:status') setUpdate(payload)
    })
    return () => {
      alive = false
      if (typeof off === 'function') off()
    }
  }, [])

  const runUpdateCheck = async () => {
    const bridge = typeof window !== 'undefined' ? window.taskBridge : null
    if (!bridge?.checkForUpdates) return
    setUpdate((current) => ({ ...(current || {}), state: 'checking' }))
    try {
      const info = await bridge.checkForUpdates()
      if (info) setUpdate(info)
    } catch (error) {
      setUpdate((current) => ({ ...(current || {}), state: 'error', error: 'The check could not be run.' }))
    }
  }

  const installUpdate = async () => {
    const bridge = typeof window !== 'undefined' ? window.taskBridge : null
    const result = await bridge?.installUpdate?.()
    if (result && result.ok === false) {
      setUpdate((current) => ({ ...(current || {}), state: 'error', error: result.reason }))
    }
  }

  const updateLine = (() => {
    if (!update) return 'Reading the update channel…'
    const version = update.version ? 'Version ' + update.version + '. ' : ''
    switch (update.state) {
      case 'unconfigured': return version + 'This build has no update feed configured.'
      case 'checking': return 'Checking the update feed…'
      case 'idle': return version + 'Up to date.'
      case 'downloading': return 'Downloading version ' + update.latest + ' · ' + (update.progress || 0) + '%'
      case 'ready': return 'Version ' + update.latest + ' is downloaded. Restart to install it.'
      case 'skipped': return 'Version ' + update.latest + ' is skipped. A newer release will be offered.'
      case 'error': return 'The update check failed: ' + (update.error || 'unknown error')
      default: return version + 'Update state: ' + update.state
    }
  })()

  const [backup, setBackup] = useState({ busy: false, message: '' })
  const [backupList, setBackupList] = useState([])
  const [diagnosticNote, setDiagnosticNote] = useState('')
  const [updateLater, setUpdateLater] = useState(false)

  const refreshBackups = async () => {
    const bridge = typeof window !== 'undefined' ? window.taskBridge : null
    if (!bridge?.backups) return
    try {
      const list = await bridge.backups()
      setBackupList(Array.isArray(list) ? list : [])
    } catch (error) {
      /* the desk still works without the backup list */
    }
  }

  useEffect(() => { refreshBackups() }, [])

  useEffect(() => {
    if (update?.state !== 'ready') setUpdateLater(false)
  }, [update?.state])

  const runExport = async () => {
    setBackup({ busy: true, message: '' })
    try {
      const result = await exportDesk()
      setBackup({
        busy: false,
        message: result?.ok
          ? 'A copy was written to ' + (result.path || 'the file you chose') + '.'
          : (result?.reason || 'The copy was not written.')
      })
    } catch (error) {
      setBackup({ busy: false, message: 'The copy was not written.' })
    }
  }

  const runImport = async () => {
    const sure = window.confirm(
      'Restore a copy over this desk? Every task, note and entry currently on it is replaced.'
    )
    if (!sure) return
    setBackup({ busy: true, message: '' })
    try {
      const result = await importDesk()
      if (!result?.ok) {
        setBackup({ busy: false, message: result?.reason || 'Nothing was restored.' })
        return
      }
      // Everything is read fresh from the file and the drawer.
      window.location.reload()
    } catch (error) {
      setBackup({ busy: false, message: 'That copy could not be restored.' })
    }
  }

  const runRestore = async (generation) => {
    const sure = window.confirm(
      'Restore this backup over the desk? Every task, note and entry currently on it is replaced.'
    )
    if (!sure) return
    const bridge = typeof window !== 'undefined' ? window.taskBridge : null
    if (!bridge?.restoreBackup) return
    setBackup({ busy: true, message: '' })
    try {
      const result = await bridge.restoreBackup(generation)
      if (!result?.ok) {
        setBackup({ busy: false, message: result?.reason || 'Nothing was restored.' })
        return
      }
      // The tasks came back in the file; the notes, calendar and timetable live
      // in localStorage, so the shell hands them back for the desk to write.
      if (result.drawer) restoreDrawer(result.drawer)
      // The in-memory desk is stale now; read it back from the restored file.
      window.location.reload()
    } catch (error) {
      setBackup({ busy: false, message: 'That backup could not be restored.' })
    }
  }

  const copyDiagnostics = async () => {
    const bridge = typeof window !== 'undefined' ? window.taskBridge : null
    if (!bridge?.diagnostics) return
    try {
      const result = await bridge.diagnostics()
      setDiagnosticNote(result?.ok
        ? 'Diagnostics copied to the clipboard.'
        : 'Diagnostics could not be copied.')
    } catch (error) {
      setDiagnosticNote('Diagnostics could not be copied.')
    }
  }

  const skipThisVersion = async () => {
    const bridge = typeof window !== 'undefined' ? window.taskBridge : null
    if (!bridge?.skipUpdate) return
    try {
      const info = await bridge.skipUpdate()
      if (info) setUpdate(info)
    } catch (error) {
      setUpdate((current) => ({ ...(current || {}), state: 'error', error: 'The version could not be skipped.' }))
    }
  }

  const openLog = () => {
    const bridge = typeof window !== 'undefined' ? window.taskBridge : null
    bridge?.openLog?.()
  }
  useGSAP(() => {
    if (reduceMotion) return
    gsap.fromTo('.settings-block', { y: 16, opacity: 0 }, {
      y: 0, opacity: 1, duration: 0.5, stagger: 0.08, ease: 'power2.out'
    })
  }, { scope: sheetRef })

  const rows = [
    { key: 'notifications', label: 'Reminders', hint: 'Toll the small bell when a line falls due.', Icon: Bell },
    { key: 'sound', label: 'Desk sounds', hint: 'Paper, the lamp switch and the room\u2019s quiet ambience.', Icon: Volume2 },
    { key: 'roomAmbience', label: 'Room ambience', hint: 'Rain, wind and far thunder beneath the desk sounds.', Icon: Volume2 },
    { key: 'useLocation', label: 'Use my location', hint: 'Let the weather dial ask the OS for a position. Off keeps the last reading and sends nothing.', Icon: MapPin },
    { key: 'autoUpdate', label: 'Install updates automatically', hint: 'Check the feed at launch and every six hours, and fetch a new version in the background.', Icon: Download },
    { key: 'reduceMotion', label: 'Reduce motion', hint: 'Quiets the rain, the drifting paper, the case and the folio.', Icon: Clock },
    { key: 'hour12', label: '12-hour clock', hint: 'Show 4:00 PM rather than 16:00.', Icon: Clock },
    { key: 'showCompleted', label: 'Keep finished lines', hint: 'Leave completed tasks visible on the clipboard.', Icon: ListChecks }
  ]

  // Which value is in force, and where it came from: Windows until the switch
  // is used, the switch after that. Either way it is one setting for the
  // whole desk, so the row says so rather than leaving it to the toggle.
  const followingSystem = prefs.reduceMotionChoice == null
  const motionSource = followingSystem
    ? 'Following Windows, which is currently ' + (osReduce ? 'reduced' : 'full') + '.'
    : 'Set here; Windows cannot change it.'

  return (
    <section className="settings-page parchment" ref={sheetRef} aria-label="Desk settings">
      <span className="brass-pin brass-pin--tl" aria-hidden="true" />
      <span className="brass-pin brass-pin--tr" aria-hidden="true" />
      <span className="paper-stain paper-stain--g" aria-hidden="true" />

      <header className="settings-head">
        <p className="notes-head__eyebrow">The back of the drawer</p>
        <h1 className="settings-head__title">DESK SETTINGS</h1>
        <p className="settings-head__sub">A few brass switches, and the state of the desk.</p>
      </header>

      <div className="settings-columns">
        <div className="settings-block">
          <h2 className="settings-block__title">PREFERENCES</h2>
          <div className="settings-rows">
            {rows.map(({ key, label, hint, Icon }) => {
              const copy = key === 'reduceMotion' ? hint + ' ' + motionSource : hint
              return (
                <div className="settings-row" key={key}>
                  <span className="settings-row__icon"><Icon size={17} strokeWidth={1.4} aria-hidden="true" /></span>
                  <span className="settings-row__copy">
                    <span className="settings-row__label">{label}</span>
                    <span className="settings-row__hint">{copy}</span>
                    {key === 'reduceMotion' && !followingSystem && (
                      <button
                        type="button"
                        className="settings-row__link"
                        onClick={() => onChange({ reduceMotionChoice: null })}
                      >
                        Follow Windows instead
                      </button>
                    )}
                  </span>
                  <Toggle
                    checked={key === 'reduceMotion' ? reduceMotion : !!prefs[key]}
                    label={label}
                    onChange={(checked) => {
                      onChange(key === 'reduceMotion' ? { reduceMotionChoice: checked } : { [key]: checked })
                      if (key === 'notifications') {
                        window.taskBridge?.reminderToggle(checked)
                      }
                    }}
                  />
                </div>
              )
            })}
            {/* Only the desktop shell can register a login item. */}
            {startAtLogin !== null && (
              <div className="settings-row">
                <span className="settings-row__icon"><Power size={17} strokeWidth={1.4} aria-hidden="true" /></span>
                <span className="settings-row__copy">
                  <span className="settings-row__label">Start with Windows</span>
                  <span className="settings-row__hint">Keep the desk in the tray so reminders still ring after a restart.</span>
                </span>
                <Toggle checked={startAtLogin} label="Start with Windows" onChange={changeStartAtLogin} />
              </div>
            )}
            <div className="settings-row">
              <span className="settings-row__icon"><Lamp size={17} strokeWidth={1.4} aria-hidden="true" /></span>
              <span className="settings-row__copy">
                <span className="settings-row__label">Desk lamp</span>
                <span className="settings-row__hint">Warm pool of light over the papers.</span>
              </span>
              <Toggle checked={lamp === 'on'} label="Desk lamp" onChange={onToggleLamp} />
            </div>
          </div>
        </div>

        <div className="settings-block">
          <h2 className="settings-block__title">DESK CONDITIONS</h2>
          <dl className="conditions">
            <div>
              <dt>Today</dt>
              <dd>{fmtBriefDate(now)}</dd>
            </div>
            <div>
              <dt><MapPin size={12} aria-hidden="true" /> Weather</dt>
              <dd>{weather.temp}°C · {weather.label} · {weather.place}</dd>
            </div>
            <div>
              <dt><FileText size={12} aria-hidden="true" /> In the folder</dt>
              <dd>{timetable.fileName}</dd>
            </div>
            <div>
              <dt>On the clipboard</dt>
              <dd>{tasks.filter((task) => !task.done).length} open · {tasks.filter((task) => task.done).length} filed</dd>
            </div>
            {shellInfo && (
              <div>
                <dt>Reminders</dt>
                <dd>
                  {shellInfo.pausedUntil
                    ? 'paused until ' + new Date(shellInfo.pausedUntil).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                    : (shellInfo.scheduled || 0) + ' armed'}
                </dd>
              </div>
            )}
          </dl>

          <div className="settings-note">
            <ShieldCheck size={18} strokeWidth={1.3} aria-hidden="true" />
            <p>Everything on this desk is kept on this device. No accounts, no cloud, no post.</p>
          </div>

          <button type="button" className="settings-reset" onClick={onReset}>
            <Trash2 size={14} aria-hidden="true" /> Empty the desk
          </button>
          <p className="settings-reset__hint">Wipes every task, step, note, calendar entry, exam, event and the filed PDF. The desk starts blank.</p>

          {canMoveFiles() && (
            <div className="settings-backup">
              <div className="settings-backup__row">
                <button type="button" className="settings-reset settings-reset--quiet" onClick={runExport} disabled={backup.busy}>
                  <Download size={14} aria-hidden="true" /> Save a copy
                </button>
                <button type="button" className="settings-reset settings-reset--quiet" onClick={runImport} disabled={backup.busy}>
                  <Upload size={14} aria-hidden="true" /> Restore a copy
                </button>
              </div>
              <p className="settings-reset__hint">
                One JSON file holding every task, note, calendar entry and setting. Three
                rolling copies of the last good data.json are kept beside it.
              </p>
              {backupList.length > 0 && (
                <div className="settings-backup__list">
                  {backupList.map((item) => (
                    <div className="settings-backup__item" key={item.name}>
                      <span>
                        {new Date(item.at).toLocaleString([], {
                          day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'
                        })}
                        <span className="settings-backup__size"> · {Math.max(1, Math.round(item.size / 1024))} KB</span>
                      </span>
                      <button
                        type="button"
                        className="settings-reset settings-reset--quiet"
                        onClick={() => runRestore(item.generation)}
                        disabled={backup.busy}
                      >
                        <RotateCcw size={13} aria-hidden="true" /> Restore
                      </button>
                    </div>
                  ))}
                </div>
              )}
              {backup.message && <p className="settings-reset__hint" role="status">{backup.message}</p>}
            </div>
          )}

          <button type="button" className="settings-reset settings-reset--quiet" onClick={openLog}>
            <ScrollText size={14} aria-hidden="true" /> Open the reminder log
          </button>
          <p className="settings-reset__hint">Every alarm that was armed or fired is written beside the data file.</p>

          <button type="button" className="settings-reset settings-reset--quiet" onClick={copyDiagnostics}>
            <Copy size={14} aria-hidden="true" /> Copy diagnostics
          </button>
          <p className="settings-reset__hint">
            Version, update state and recent log lines — no task text or notes.
            {diagnosticNote ? ' ' + diagnosticNote : ''}
          </p>

          <div className="settings-backup settings-updates">
            <div className="settings-backup__row">
              <button
                type="button"
                className="settings-reset settings-reset--quiet"
                onClick={runUpdateCheck}
                disabled={!update || ['checking', 'downloading', 'unconfigured'].includes(update.state)}
              >
                <Download size={14} aria-hidden="true" /> Check for updates
              </button>
              {update?.state === 'ready' && !updateLater && (
                <button type="button" className="settings-reset settings-reset--quiet" onClick={installUpdate}>
                  <Power size={14} aria-hidden="true" /> Restart and install
                </button>
              )}
              {update?.state === 'ready' && !updateLater && (
                <button type="button" className="settings-reset settings-reset--quiet" onClick={skipThisVersion}>
                  <RotateCcw size={14} aria-hidden="true" /> Skip this version
                </button>
              )}
              {update?.state === 'ready' && updateLater && (
                <button type="button" className="settings-reset settings-reset--quiet" onClick={() => setUpdateLater(false)}>
                  <Download size={14} aria-hidden="true" /> Show update
                </button>
              )}
            </div>
            {update?.state === 'ready' && update.notes && (
              <p className="settings-reset__hint settings-updates__notes">{update.notes}</p>
            )}
            <p className="settings-reset__hint" role="status">{updateLine}</p>
            {update?.state === 'ready' && !updateLater && (
              <button type="button" className="settings-reset settings-reset--quiet" onClick={() => setUpdateLater(true)}>
                <Clock size={14} aria-hidden="true" /> Later
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="settings-notes">
        <article className="settings-card">
          <span className="settings-card__num">I</span>
          <ClipboardList size={54} strokeWidth={0.75} className="settings-card__icon" aria-hidden="true" />
          <h3>The clipboard</h3>
          <p>Lines are filed by the day they are due. Tick a box and the case is stamped solved.</p>
        </article>
        <article className="settings-card">
          <span className="settings-card__num">II</span>
          <FolderOpen size={54} strokeWidth={0.75} className="settings-card__icon" aria-hidden="true" />
          <h3>The folder</h3>
          <p>Drop a timetable PDF on the manila folder. The pages are kept as paper — zoom in, page through, and the file never leaves the device.</p>
        </article>
        <article className="settings-card">
          <span className="settings-card__num">III</span>
          <Timer size={54} strokeWidth={0.75} className="settings-card__icon" aria-hidden="true" />
          <h3>The timekeeper</h3>
          <p>The dial starts or pauses. The brass plate beside it shows the stopwatch and the countdown timer — click either line to set or reset it.</p>
        </article>
      </div>

      <footer className="settings-foot">
        <span className="settings-foot__rule" aria-hidden="true" />
        <p className="hand">A cleared desk hides nothing. Begin with one line.</p>
      </footer>
    </section>
  )
}
