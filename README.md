# Tasks

An offline task list with reminders that survive the app being closed. One
codebase, three targets:

| Target | How it runs | Reminders fire |
| --- | --- | --- |
| **Android** (primary) | Capacitor, local notifications | OS alarm manager, app closed or rebooted |
| **Windows** (secondary) | Electron, scheduler in the main process | Main process + tray, window closed |
| **Web / PWA** (fallback) | Vite static build | While a tab or the installed PWA is running |

No accounts, no network calls, no CDN. Inter is bundled as woff2, pdf.js is
bundled locally, and all data stays on the device.

## What it does

- **Today strip + swipe** — progress ring, streak, and touch swipes on rows (right = done, left = snooze 15 min).
- **Quick add with natural language** — `lab report fri 5pm`,
  `call mom in 2 hours`, `tomorrow 9am gym every weekday`, `#exams !high`.
  A preview chip shows the parsed date; Escape or a click ignores it.
- **List and calendar** — month grid with dots for overdue / soon / done,
  `+N more`, keyboard navigation and a day panel that reuses the task row.
- **Recurring tasks** — daily, weekly (pick weekdays), monthly, every N
  days/weeks, end on a date or after N times. Completing one creates the next;
  editing offers "apply to all future".
- **Reminders** — per-task offsets (at due, 5/10/15/30/60, custom), a default
  lead time, snooze 5/15/60 minutes or tomorrow 9 AM, missed-reminder summary.
- **Timetable PDFs** — multiple named PDFs, canvas rendering, pinch zoom, fit
  width, fullscreen, last page remembered, share/download, undo on remove.
- **Organise** — tags, tag chips, search, priority filter/sort, notes.
- **Backup** — one JSON file with tasks, settings and PDFs; merge or replace.
  A weekly "back up now?" nudge can be dismissed.
- **Settings** — theme, week start, 12/24h, sound, snooze and lead defaults,
  notification diagnostics, test notification.

## Requirements

- **Node.js 20 or newer** and npm. Check with `node -v`.
- **Android:** Android Studio (which includes the Android SDK and a JDK) and a
  device or emulator. `npx cap doctor android` tells you what is missing.
- **Windows installer:** Windows 10/11 and Node. electron-builder downloads its
  own tooling on first run.
- **Web:** any modern browser.

## Run in the browser

```sh
npm install
npm run dev          # http://localhost:5173
npm test             # dates, parser, recurrence, migration
npm run build        # static build in dist/
npm run preview      # serve the production build
```

The build is fully static and uses relative paths, so it also works from a USB
stick or any static host. Install it from the browser menu to get the PWA.

## Build the Android debug APK

One time, create the native project (needs Android Studio installed):

```sh
npm install
npm run android:add          # creates android/ (Capacitor)
npm run android:prepare      # adds exact-alarm + notification permissions
```

Every build after that:

```sh
npm run android:apk
```

That runs the Vite build, `cap sync`, the manifest patch, and Gradle. The APK
lands at:

```
android/app/build/outputs/apk/debug/app-debug.apk
```

Install it with `adb install -r android/app/build/outputs/apk/debug/app-debug.apk`,
or open `android/` in Android Studio with `npm run android:open` and press Run.

Notes:

- `npm run android:prepare` is idempotent. Re-run it after deleting `android/`.
- On macOS/Linux the Gradle command is `./gradlew assembleDebug`; the npm script
  uses `gradlew.bat` for Windows. Both produce the same APK.
- On Android 13+ the app asks for notification permission on first launch.
  On Android 12+ it also asks for "alarms & reminders" (exact alarms). If the
  prompt was dismissed, open Settings → Apps → Tasks → Alarms & reminders.
- Some manufacturers (Xiaomi, Samsung, OnePlus, Oppo) kill background alarms.
  Settings → Apps → Tasks → Battery → **Unrestricted** is required for reliable
  delivery. The Settings screen has the same instructions under diagnostics.

## Build the Windows installer

```sh
npm install
npm run dist:win
```

Output: `release/Tasks Setup <version>.exe` (NSIS installer) plus an unpacked
build. Run the app in development with:

```sh
npm run build
npm run desktop
```

`npm run desktop:dev` uses the Vite dev server instead (start `npm run dev` in
another terminal first).

The window's close button hides the app to the notification area; quit from the
tray menu. Start at login is in Settings → Desktop. If `npm install` cannot
download the Electron binary (offline/proxy), install Electron separately or
run `npm rebuild electron`.

If packaging stops with `Cannot create symbolic link : A required privilege is
not held by the client` while extracting `winCodeSign`, the terminal is not
allowed to create symlinks (Windows needs Developer Mode or an elevated
terminal). Either enable Developer Mode, or build without editing the exe's
resources:

```sh
npm run build
npx electron-builder --win nsis --config.win.signAndEditExecutable=false
```

That still writes the installer to `release/`, but the bundled `Tasks.exe` keeps
Electron's default icon and version metadata and is unsigned either way. The
app itself behaves identically.

Data lives in `%APPDATA%/Tasks/data.json` with PDFs in `%APPDATA%/Tasks/pdfs/`.
Writes are atomic (temp file + rename + fsync).

## How reminders work on each platform

### Android (primary)

- `@capacitor/local-notifications` hands alarms to the Android alarm manager, so
  they fire with the app closed or after a reboot (the plugin's boot receiver
  restores pending notifications).
- A high-importance channel `task-reminders` is created with sound and vibration.
- Notification actions **Done** and **Snooze** are registered; the action is
  applied when the app next runs (or immediately if it is running).
- Exact alarms require `SCHEDULE_EXACT_ALARM`/`USE_EXACT_ALARM`, added by
  `npm run android:prepare`. `POST_NOTIFICATIONS` is requested at runtime on
  Android 13+.
- Only the next **60** reminders are scheduled (Android limits pending alarms).
  The window is topped up on launch, on resume, after every change, and every
  10 minutes while the app is open.
- The app never runs a background service; the OS owns the alarms.

### Windows (Electron)

- The scheduler lives in the **main process**, independent of the window. It
  keeps the next 60 alarms and shows native notifications at the right time.
- The tray icon shows the next task in its tooltip; closing the window hides it
  to the tray. Start at login is optional.
- A single-instance lock prevents two copies from scheduling duplicates.
- Notification **action buttons are macOS-only** in Electron; on Windows the
  notification click opens the app on that task, where Done/Snooze are one tap
  away. The app applies Done/Snooze from the main process when actions are
  available.

### Web / PWA (fallback)

- Reminders fire from page timers plus a 15 second foreground check. There is no
  background wake-up: the tab (or installed PWA) must be running.
- `BroadcastChannel` leader election makes only one tab fire OS notifications;
  other tabs still show their own in-app toast.
- A service worker caches the app so it opens offline and handles notification
  clicks.

## Data, migration and backup

- Storage is IndexedDB (`task-reminder`, version 3) with object stores for
  `tasks`, `settings`, `meta` and `pdfs` (PDF blobs live here, never in
  localStorage).
- On first run the old `task-reminder-v1` localStorage value is imported,
  normalized and copied into `meta.legacyBackup` plus a
  `task-reminder-v1-backup` localStorage key. The original key is left intact.
  The import runs once, inside the IndexedDB upgrade transaction.
- A task is `{ id, title, note, dueAt, done, doneAt, snoozeUntil, notifiedFor,
  tags[], priority, repeat, remindBefore[], seriesId, createdAt, updatedAt,
  deletedAt }`.
- Delete is soft for 6 seconds (Undo), then purged.
- Backup exports JSON:
  `{ format: "task-reminder-backup", version, tasks, settings, pdfs[{ ..., data: base64 }] }`.
  Import merges by task id (newest `updatedAt` wins) or replaces everything.

## Project structure

```
index.html                  app shell (static markup, theme pre-paint)
vite.config.js              relative base for web/Capacitor/Electron
vitest.config.js            test runner
capacitor.config.json       Android app id, webDir
electron/main.js            main-process scheduler, tray, atomic data
electron/preload.cjs        contextBridge API
src/main.js                 bootstrap, navigation, reminder callbacks
src/state.js                reactive store, settings defaults
src/model.js                task model, normalization, next occurrence
src/storage/idb.js          IndexedDB + schema versions + legacy migration
src/storage/file.js         Electron file backend over IPC
src/dates.js                formatting, month grid, local time helpers
src/recurrence.js           recurrence engine
src/parser.js               natural-language parser
src/backup.js               export / merge / replace
src/reminders/plan.js       alarm computation (shared with Electron main)
src/reminders/index.js      scheduling, checks, missed batches, OS actions
src/reminders/leader.js     BroadcastChannel leader election
src/platform/index.js       runtime adapter selection
src/platform/web.js         browser adapter
src/platform/android.js     Capacitor adapter
src/platform/desktop.js     Electron adapter
src/ui/dom.js               esc(), icons, keyed reconciliation
src/ui/toast.js             toasts + aria-live announcements
src/ui/taskRow.js           task row + row menu + time refresh
src/ui/list.js              list view, composer, filters
src/ui/calendar.js          month grid + day panel
src/ui/editor.js            task editor dialog
src/ui/actions.js           complete/undo/snooze/delete actions
src/ui/timetable.js         pdf.js viewer
src/ui/settings.js          settings + diagnostics + backup UI
src/ui/classSchedule.js     class schedule helper
src/styles.css              design tokens + all components
tests/                      dates, parser, recurrence, migration
scripts/make-icons.mjs      generates PNG icons locally
scripts/patch-android.mjs   adds Android manifest permissions
public/                     manifest, service worker, icons
```

## Tests

```sh
npm test
```

Covers date maths (including DST), the recurrence engine (weekly blocks,
monthly clamping, endings), the parser (every documented example) and the
IndexedDB legacy migration including the one-time backup.

## Known limitations

- Web reminders cannot wake a closed browser. Only the Android and Windows apps
  deliver with the app closed.
- Windows notifications have no action buttons because Electron's
  `Notification` actions are macOS-only. Clicking opens the task in the app.
- Android exact alarms and background delivery depend on the manufacturer's
  battery policy; the diagnostics screen explains what to change.
- The PDF viewer renders to canvas, so text selection and searching inside a
  PDF are not available. Very large PDFs are bounded by the 20 MB upload limit.
- Multiple browser tabs do not live-sync edits; leader election only prevents
  duplicate notifications.
- Backups containing several PDFs can be large because PDFs are base64 encoded
  inside the JSON file.
- Monthly recurrence clamps to the last day of short months (31 → 28/30) and
  returns to the original day in longer months.
- The Android app icon is the Capacitor default until you replace
  `android/app/src/main/res/mipmap-*` with your own artwork.
