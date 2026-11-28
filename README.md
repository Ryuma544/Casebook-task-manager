# Casebook

An offline-first desk for Windows: tasks with reminders, notes, a calendar, a
timetable folder and the hours between. Electron shell, React renderer, Vite
build. Everything stays on the machine — no accounts, no telemetry, no CDN.

## What it does

- **Casebook cover** — the app opens on a leather cover; click it to enter the
  desk. The top bar can close it again.
- **Task manager** — due date and time, a margin note, an urgent stamp, steps
  per task, complete/reopen, a case-solved stamp, and repeats (daily, weekdays,
  weekly, monthly) that roll over when you tick them.
- **Reminders** — a Windows notification while the app is running, a reminder
  card on the desk, a catch-up strip for anything missed while it was closed, a
  tray pause, and a log you can open from Settings.
- **Notes** — movable paper scraps on the desk.
- **Calendar sheet** — month view with the tasks filed against each day.
- **Evidence folder** — a timetable PDF or image you drop on the folder, with
  page-through and zoom; separate panels for major exams and an event
  timetable. The desk starts empty; you file your own file.
- **Timekeeper** — stopwatch and countdown timer on the brass plate.
- **Sound** — synthesized paper, the folio and the lamp switch, the
  timekeeper's tick and chime, and weather ambience: rain on the glass, wind,
  far thunder and a low room tone. All generated locally, with no audio files;
  the room tone pauses when the window is minimised or hidden in the tray.
- **Weather strip** — current conditions and place in the top bar, cached for
  offline use.
- **The window behind the desk** — a stadium at dusk whose glass follows the
  real daylight: sunrise and sunset for your latitude, the current season, the
  weather (clear, cloud, rain, storm) and a sun or moon that travels the pane.
- **Settings** — reminders, sound, clock, completed tasks, the desk lamp, desk
  conditions, start at login, backup and restore, and "empty the desk".

## Requirements

- Windows 10 or 11.
- Node.js 20.19 or newer and npm, for building and running from source.

## Run from source

```sh
npm install
npm run desktop        # builds the renderer, then launches the app
```

For a live-reloading window, run the renderer and the shell in two terminals:

```sh
npm run dev            # Vite on http://localhost:5173
npm run desktop:dev    # Electron pointed at that server
```

`npm run build` alone produces the renderer in `dist/` without launching.

## Build the installer

```sh
npm run dist:win
```

Writes the NSIS installer to `release/`. electron-builder downloads its own
tooling on first run. The `afterPack` hook hardens the packaged executable:
ASAR integrity validation and the permissive Electron fuses are turned off
before the binary is signed.

## Tests

```sh
npm test               # unit tests: dates, recurrence, reminders, repeat rollover, sky
npm run build && npm run verify:desktop
```

`verify:desktop` launches the built app against a throwaway data folder and
drives the paths a unit test cannot reach: a clicked notification, the tray
pause, the missed strip, and the backup/restore dialogs. It takes about two and
a half minutes because it runs a real one-minute countdown.

## Data

Everything is under Electron's user-data folder, `%APPDATA%\Casebook\Casebook\`:

- `data.json` — tasks and settings, written atomically, with a quarantined copy
  and a last-good backup if the file is ever unreadable.
- `pdfs/` — the filed timetable PDF or image and its rendered page cache.
- `casebook.log` — the reminder and tray log.

Notes, calendar events, exams, the timetable summary and preferences live in the
renderer's `localStorage`, which Electron also keeps inside that folder.
Settings → Backup writes both halves into one JSON file and can restore it.

Reminders are delivered by the running app. If it is closed when one falls due,
the task stays untouched and appears in the catch-up strip the next time the
desk opens.

## Security

The renderer is sandboxed with context isolation and no Node integration. It
reaches the shell only through the preload bridge, and every IPC call is
checked to come from the app's own top-level frame. Navigation and new windows
are denied; http(s) links open in the default browser, and geolocation is the
only permission granted. Production HTML carries a Content-Security-Policy
that allows only local assets and the weather/geocoding hosts, and
`npm run dist:win` additionally embeds ASAR integrity and disables the Node and
inspector fuses in the executable.

## Project structure

```
index.html                     app shell
vite.config.js                 relative base for file:// loading
vitest.config.js               test runner
electron/main.js               window, tray, IPC, reminders, atomic data and PDF files
electron/preload.cjs           contextBridge API (window.taskBridge)
electron/reminder-ops.js       reminder file operations shared with the shell
electron/tray.png              tray icon
src/main.jsx                   React entry
src/desk/App.jsx               desk state, weather and location, views, PDF filing
src/desk/data.js               desk storage, timetable parsing, PDF painting
src/desk/pdfStore.js           PDF bytes and page cache through the bridge
src/desk/desk.css              design tokens and all desk styles
src/desk/sky.js                sunrise/sunset, daylight, season, sun placement
src/desk/backup.js             export and restore the whole desk
src/desk/repeat-choice.js      repeat presets and their mapping to rules
src/desk/sound.js              desk sounds and room ambience (WebAudio, no files)
src/desk/components/           top bar, task manager, calendar, folder, notes,
                               settings, stopwatch, cover, desk scene, alerts
src/dates.js                   date formatting and local-time helpers
src/model.js                   task model, normalization and repeat rollover
src/recurrence.js              recurrence engine
src/reminders/plan.js          alarm computation (shared with Electron main)
tests/                         unit tests
scripts/after-pack.mjs         Electron fuses and ASAR integrity
scripts/patch-nsis.mjs         NSIS folder-path workaround
scripts/verify-desktop.mjs     end-to-end desktop check
public/fonts/                  the desk's three typefaces
build/icon.png, build/icon.ico app icons
```

## Known limitations

- Windows only: the shell uses Windows notifications, a tray icon and an NSIS
  installer, and nothing is built for other platforms.
- Reminders fire only while Casebook is running; a missed one is surfaced the
  next time it opens rather than by the operating system.
- The PDF viewer renders to canvas, so text cannot be selected or searched.
- The weather strip contacts Open-Meteo and a public IP geolocation service. It
  works offline from its cache but says nothing about how old that reading is.

## Licence

MIT — see [LICENSE](LICENSE).
