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
- **Quick capture** — `Ctrl+Alt+C` anywhere in Windows brings the desk forward
  with the new-task composer open.
- **Settings** — reminders, sound and room ambience, location use, reduced
  motion, the clock, completed tasks, the desk lamp, desk conditions, start at
  login, backup and restore (including the three rolling copies), the reminder
  log, diagnostics, automatic updates (later/skip), and "empty the desk".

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

Writes the NSIS installer to `release/`.   electron-builder downloads its own
  tooling on first run. The `afterPack` hook hardens the packaged executable:
  ASAR integrity validation and the permissive Electron fuses are turned off
  before the binary is signed. Set `CSC_LINK` and `CSC_KEY_PASSWORD` to sign it
  (see Releasing below); without them the installer builds unsigned.

## Tests

```sh
npm test               # unit tests: dates, recurrence, reminders, clock changes,
                       # schema migration, the update feed, the PDF fixture,
                       # repeat rollover, sky
npm run build && npm run verify:desktop
npm run build && npm run verify:settings   # location, motion, ambience switches
npm run build && npm run verify:updates    # auto check, hash refusal, stub install
CASEBOOK_UPDATE_URL=http://127.0.0.1:9455/ npm run dist:win
npm run verify:packaged-updates           # packaged app, baked feed, stub install
npm run measure:idle                      # 10-second renderer CPU/heap sample
CASEBOOK_INSTALL_REHEARSAL=1 npm run rehearse:installer  # real NSIS, clean VM
```

`verify:desktop` launches the built app against a throwaway data folder and
drives the paths a unit test cannot reach: a clicked notification, the tray
pause, the missed strip, filing a real PDF through the folder's file input,
the page cache and rolling backup on disk, and the backup/restore dialogs. It
takes about two and a half minutes because it runs a real one-minute countdown.

`npm run notices` regenerates `THIRD_PARTY_NOTICES.md` from the installed
production packages.

## Data

Everything is under Electron's user-data folder, `%APPDATA%\Casebook\Casebook\`:

- `data.json` — tasks and settings, written atomically, with a quarantined copy
  if the file is ever unreadable. Every write carries `meta.schemaVersion` so a
  later build can migrate it deliberately.
- `data.json.bak`, `.bak.1`, `.bak.2` — the last three good desks, rotated at
  each launch. Each is a whole-desk bundle: the data file plus the notes,
  calendar, exams, timetable and preferences the desk sent from localStorage.
- `drawer.json` — that localStorage half of the desk, kept current by the
  renderer so a launch-time copy never has to guess it.
- `install-id` — the stable id behind the staged-rollout bucket; kept apart from
  `data.json` so the first launch never creates an empty data file before the
  desk has migrated a browser-saved one.
- `pdfs/` — the filed timetable PDF or image and its rendered page cache.
- `updates/` — a downloaded installer that passed its SHA-256 check, waiting for
  a restart.
- `casebook.log` — reminders, tray events, renderer errors and shell crashes,
  rotated once at 256 KB.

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
only permission granted. Location can be switched off in Settings, which stops
both the OS position request and the IP lookups the dial would otherwise make.
Update feeds must be HTTPS (loopback HTTP is accepted only for tests), the
installer is streamed to a `.part` file, and it is not promoted to a ready
update until its size and SHA-256 match `latest.json`. Production HTML carries a Content-Security-Policy
that allows only local assets and the weather/geocoding hosts, and
`npm run dist:win` additionally embeds ASAR integrity and disables the Node and
inspector fuses in the executable.

## Releasing

1. Bump `version` in `package.json` and commit it.
2. Tag the commit `v1.2.3` and push the tag.
3. CI runs the tests and the renderer build, then `npm run dist:win` and attaches
   the installer and `SHA256SUMS.txt` to a **draft** GitHub release.
4. On Windows, run `release/Casebook Setup 1.2.3.exe` from a clean user account
   once before publishing the draft, and check that the first launch, a filed
   PDF and a reminder still work.

### Automatic updates

Set `CASEBOOK_UPDATE_URL` to the directory holding `latest.json` and the
installer, and `npm run dist:win` bakes it into that build:

```sh
CASEBOOK_UPDATE_URL=https://example.com/casebook/ npm run dist:win
npm run update:manifest
```

`npm run update:manifest` writes `release/latest.json` with the installer's
name, size and SHA-256. Upload the installer, `latest.json` and
`SHA256SUMS.txt` to that directory. For GitHub Releases the feed URL is
`https://github.com/OWNER/REPO/releases/latest/download/`; the installer job
passes the repository secret `CASEBOOK_UPDATE_URL` and attaches all three.

A packaged app checks 30 seconds after launch and every six hours, downloads in
the background, and only offers "Restart and install" once the bytes match the
manifest hash. Nothing installs silently. The **Install updates automatically**
switch stops the background checks; a manual check still works. Ready updates
can be put off for the session or skipped until a newer version appears. Before
the installer runs, the data file and its rolling copies are snapshotted under
`pre-update/` in the Casebook folder. Without a feed URL the build reports "no
update feed configured".

The release channel is baked in with `CASEBOOK_UPDATE_CHANNEL` (default
`stable`); a manifest may name a channel and only matching builds accept it.
`CASEBOOK_ROLLOUT=25` on the manifest stamps a staged percentage, and each
install has a stable bucket in its data file so the offer does not flip on and
off. Updates should not be considered trustworthy until the installer is
signed; an unsigned update is only as good as the HTTPS feed that served it.

### Code signing

The installer is unsigned unless a certificate is configured. `electron-builder`
reads `CSC_LINK` (a base64 PFX or a path to one) and `CSC_KEY_PASSWORD` from the
environment; the installer job passes the repository secrets of the same names.
Without them the build still succeeds and Windows SmartScreen warns on first
run. When `CSC_LINK` is set, the workflow checks every built executable with
`Get-AuthenticodeSignature` and fails the release if any signature is not
valid. The `afterPack` hook hardens the executable before signing, so the
signature covers the final binary.

## Licences

The app is MIT. The bundled production packages and their full licence texts
are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md), which is also copied
beside the packaged app by `npm run dist:win`.

## Project structure

```
index.html                     app shell
vite.config.js                 relative base for file:// loading
vitest.config.js               test runner
electron/main.js               window, tray, IPC, reminders, atomic data and PDF files
electron/updater.js            generic-feed check, verified download, install
electron/update-feed.js        manifest parsing and version comparison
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
scripts/verify-desktop.mjs     end-to-end desktop check, including PDF filing
scripts/verify-settings.mjs    location, reduced-motion and ambience switches
scripts/verify-updates.mjs     automatic update against a loopback feed
scripts/verify-packaged-updates.mjs  baked feed and install in the built app
scripts/measure-idle.mjs       renderer CPU and heap sample
scripts/rehearse-installer.mjs real NSIS install/uninstall in a clean VM
scripts/write-update-config.mjs  bakes feed URL and channel into dist
scripts/make-update-manifest.mjs writes release/latest.json
scripts/pdf-fixture.mjs        generated one-page PDF for that check
scripts/third-party-notices.mjs  regenerates THIRD_PARTY_NOTICES.md
public/fonts/                  the desk's three typefaces
build/icon.png, build/icon.ico app icons
```

## Known limitations

- Windows only: the shell uses Windows notifications, a tray icon and an NSIS
  installer, and nothing is built for other platforms.
- Reminders fire only while Casebook is running; a missed one is surfaced the
  next time it opens rather than by the operating system.
- The PDF viewer renders to canvas, so text cannot be selected or searched.
- The weather strip contacts Open-Meteo and, when location use is on, a public
  IP geolocation service. It works offline from its cache but says nothing about
  how old that reading is.
- Automatic updates do nothing until a release is built with
  `CASEBOOK_UPDATE_URL`; this source tree has no feed and no published releases.
- An update is not installed until the reader presses "Restart and install" (or
  chooses it from the tray), so a downloaded update can wait indefinitely.
- The real NSIS replacement still needs a clean Windows VM; `verify:packaged-updates`
  proves the baked feed, launch flags and clean quit with a stub installer.

## Licence

MIT — see [LICENSE](LICENSE).
"" 
