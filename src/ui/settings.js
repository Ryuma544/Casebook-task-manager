// Settings. Diagnostics are read from the platform adapter; backup/restore
// works through the platform's save and pick dialogs.

import { esc, icon } from './dom.js'
import { announce, showToast } from './toast.js'
import { fmtFull } from '../dates.js'
import { exportBackup, readBackup, applyBackup } from '../backup.js'

const LEAD_OPTIONS = [0, 5, 10, 15, 30, 60]

export function createSettingsView({ platform, store, openClassSchedule, onDataImported }) {
  const root = document.getElementById('settingsView')
  let modeDialog = null

  function buildShell() {
    root.innerHTML =
      '<div class="settings">' +
        '<section class="settings-section" aria-labelledby="setAppearance">' +
          '<h2 class="settings-heading" id="setAppearance">Appearance</h2>' +
          '<div class="settings-row">' +
            '<div class="settings-copy"><p class="settings-label">Theme</p>' +
              '<p class="settings-hint">Follow the system or choose a theme.</p></div>' +
            '<div class="segmented" role="group" aria-label="Theme">' +
              '<button type="button" data-theme-choice="system">System</button>' +
              '<button type="button" data-theme-choice="light">Light</button>' +
              '<button type="button" data-theme-choice="dark">Dark</button>' +
            '</div>' +
          '</div>' +
          '<div class="settings-row">' +
            '<label class="settings-label" for="weekStart">Week starts on</label>' +
            '<select class="input input--select" id="weekStart" data-setting="weekStart">' +
              '<option value="0">Sunday</option><option value="1">Monday</option>' +
            '</select>' +
          '</div>' +
          '<div class="settings-row">' +
            '<label class="settings-label" for="hour12">Time format</label>' +
            '<select class="input input--select" id="hour12" data-setting="hour12">' +
              '<option value="true">12-hour</option><option value="false">24-hour</option>' +
            '</select>' +
          '</div>' +
        '</section>' +

        '<section class="settings-section" aria-labelledby="setReminders">' +
          '<h2 class="settings-heading" id="setReminders">Reminders</h2>' +
          '<div class="settings-row">' +
            '<div class="settings-copy"><p class="settings-label">Sound</p>' +
              '<p class="settings-hint">Play a short chime when a reminder fires.</p></div>' +
            '<label class="switch"><input type="checkbox" data-setting="sound"><span class="switch-track" aria-hidden="true"></span></label>' +
          '</div>' +
          '<div class="settings-row">' +
            '<label class="settings-label" for="defaultSnooze">Default snooze</label>' +
            '<select class="input input--select" id="defaultSnooze" data-setting="defaultSnooze">' +
              '<option value="5">5 minutes</option><option value="15">15 minutes</option>' +
              '<option value="60">1 hour</option><option value="tomorrow">Tomorrow, 9:00 AM</option>' +
            '</select>' +
          '</div>' +
          '<div class="settings-row">' +
            '<label class="settings-label" for="defaultLead">Default reminder lead time</label>' +
            '<select class="input input--select" id="defaultLead" data-setting="defaultLead">' +
              LEAD_OPTIONS.map((minutes) =>
                '<option value="' + minutes + '">' + (minutes === 0 ? 'At due time' : minutes + ' min before') + '</option>'
              ).join('') +
            '</select>' +
          '</div>' +
          '<p class="settings-hint settings-hint--block">Individual tasks can override this with their own offsets in the task editor.</p>' +
        '</section>' +

        '<section class="settings-section" aria-labelledby="setNotify">' +
          '<h2 class="settings-heading" id="setNotify">Notifications</h2>' +
          '<div class="settings-row settings-row--stack">' +
            '<div class="settings-row-head">' +
              '<p class="settings-label">Diagnostics</p>' +
              '<button type="button" class="btn btn-quiet btn-sm" data-diag-refresh>Refresh</button>' +
            '</div>' +
            '<ul class="diag-list" data-diag-list><li class="diag-row"><span>Checking…</span></li></ul>' +
            '<div class="settings-actions">' +
              '<button type="button" class="btn btn-secondary btn-sm" data-notify-enable>Allow notifications</button>' +
              '<button type="button" class="btn btn-secondary btn-sm" data-notify-test>Send test notification</button>' +
            '</div>' +
            '<details class="diag-help"><summary>Battery optimisation help</summary>' +
              '<div data-battery-help></div>' +
            '</details>' +
          '</div>' +
        '</section>' +

        '<section class="settings-section" aria-labelledby="setBackup">' +
          '<h2 class="settings-heading" id="setBackup">Backup</h2>' +
          '<div class="settings-row settings-row--stack">' +
            '<p class="settings-hint" data-backup-status></p>' +
            '<div class="settings-actions">' +
              '<button type="button" class="btn btn-secondary btn-sm" data-backup-export>Export backup</button>' +
              '<button type="button" class="btn btn-secondary btn-sm" data-backup-import>Import backup</button>' +
            '</div>' +
            '<p class="settings-hint">One JSON file with tasks, settings and every PDF. Import merges by task id or replaces everything.</p>' +
          '</div>' +
        '</section>' +

        '<section class="settings-section" aria-labelledby="setTools">' +
          '<h2 class="settings-heading" id="setTools">Tools</h2>' +
          '<div class="settings-row">' +
            '<div class="settings-copy"><p class="settings-label">Class schedule</p>' +
              '<p class="settings-hint">Create weekly recurring classes with a 15 minute reminder.</p></div>' +
            '<button type="button" class="btn btn-secondary btn-sm" data-class-schedule>Add classes</button>' +
          '</div>' +
        '</section>' +

        '<section class="settings-section" data-desktop-only hidden aria-labelledby="setDesktop">' +
          '<h2 class="settings-heading" id="setDesktop">Desktop</h2>' +
          '<div class="settings-row">' +
            '<div class="settings-copy"><p class="settings-label">Start at login</p>' +
              '<p class="settings-hint">Keeps reminders firing after a restart.</p></div>' +
            '<label class="switch"><input type="checkbox" data-setting="startAtLogin"><span class="switch-track" aria-hidden="true"></span></label>' +
          '</div>' +
          '<p class="settings-hint settings-hint--block">Closing the window keeps Tasks running in the notification area.</p>' +
        '</section>' +

        '<section class="settings-section" aria-labelledby="setAbout">' +
          '<h2 class="settings-heading" id="setAbout">About</h2>' +
          '<dl class="about-list">' +
            '<div><dt>Platform</dt><dd data-about-platform></dd></div>' +
            '<div><dt>Version</dt><dd>1.0.0</dd></div>' +
            '<div><dt>Storage</dt><dd data-about-storage>On this device</dd></div>' +
          '</dl>' +
        '</section>' +
      '</div>'

    root.querySelectorAll('[data-theme-choice]').forEach((button) => {
      button.addEventListener('click', () => {
        store.setSettings({ theme: button.dataset.themeChoice })
      })
    })

    root.addEventListener('change', onSettingChange)
    root.addEventListener('click', onClick)
    root.querySelector('[data-about-platform]').textContent = platform.label || platform.id
    root.querySelector('[data-desktop-only]').hidden = platform.id !== 'desktop'
  }

  function onSettingChange(event) {
    const el = event.target.closest('[data-setting]')
    if (!el) return
    const key = el.dataset.setting
    let value
    if (el.type === 'checkbox') value = el.checked
    else if (key === 'weekStart' || key === 'defaultLead') value = Number(el.value)
    else if (key === 'defaultSnooze') value = el.value === 'tomorrow' ? 'tomorrow' : Number(el.value)
    else if (key === 'hour12') value = el.value === 'true'
    else value = el.value

    const patch = { [key]: value }
    store.setSettings(patch)

    if (key === 'startAtLogin' && platform.id === 'desktop') {
      platform.setStartAtLogin?.(value).catch(() => {})
    }
    if (key === 'theme') announce('Theme: ' + value)
  }

  async function onClick(event) {
    const button = event.target.closest('[data-diag-refresh], [data-notify-enable], [data-notify-test], [data-backup-export], [data-backup-import], [data-class-schedule]')
    if (!button) return

    if (button.dataset.diagRefresh !== undefined) return refreshDiagnostics()
    if (button.dataset.classSchedule !== undefined) return openClassSchedule?.()
    if (button.dataset.notifyTest !== undefined) return sendTest()
    if (button.dataset.notifyEnable !== undefined) return enableNotifications()
    if (button.dataset.backupExport !== undefined) return doExport()
    if (button.dataset.backupImport !== undefined) return doImport()
  }

  async function enableNotifications() {
    const permission = await platform.requestNotifications()
    const granted = permission === 'granted'
    await store.setSettings({ notify: granted, notifyPromptDismissed: granted })
    showToast({
      title: granted ? 'Notifications enabled' : 'Notifications not enabled',
      description: granted ? undefined : 'Allow them in system settings, then refresh this screen.',
      duration: 4500
    })
    refreshDiagnostics()
  }

  async function sendTest() {
    const ok = await platform.showNotification({
      title: 'Test reminder',
      body: 'Notifications are working on this device.'
    })
    showToast({ title: ok ? 'Test notification sent' : 'Could not send a notification', duration: 4000 })
  }

  async function refreshDiagnostics() {
    const list = root.querySelector('[data-diag-list]')
    list.innerHTML = '<li class="diag-row"><span>Checking…</span></li>'
    let diag
    try {
      diag = await platform.diagnostics()
    } catch (error) {
      list.innerHTML = '<li class="diag-row"><span>Diagnostics unavailable</span></li>'
      return
    }
    const rows = [
      ['Permission', diag.permission],
      ['Exact alarms', diag.exactAlarm],
      ['Battery', diag.battery],
      ['Scheduled', String(diag.scheduled ?? 0)]
    ]
    list.innerHTML = rows.map(([label, value]) =>
      '<li class="diag-row"><span>' + esc(label) + '</span>' +
      '<span class="diag-value diag-value--' + esc(String(value)) + '">' + esc(String(value)) + '</span></li>'
    ).join('')

    const help = root.querySelector('[data-battery-help]')
    const notes = Array.isArray(diag.notes) ? diag.notes : []
    let body = ''
    if (platform.id === 'android') {
      body =
        '<ol class="diag-steps">' +
          '<li>Open Android Settings → Apps → Tasks → Battery.</li>' +
          '<li>Choose “Unrestricted” (Samsung: remove from “Sleeping apps”).</li>' +
          '<li>Settings → Apps → Tasks → Alarms &amp; reminders → allow.</li>' +
        '</ol>'
    }
    body += notes.map((note) => '<p class="settings-hint">' + esc(note) + '</p>').join('')
    help.innerHTML = body || '<p class="settings-hint">No extra steps for this platform.</p>'

    root.querySelector('[data-about-storage]').textContent = platform.storage.kind === 'file'
      ? 'Desktop app data folder'
      : 'On this device (IndexedDB)'
  }

  function syncValues() {
    const settings = store.getSettings()
    root.querySelectorAll('[data-setting]').forEach((el) => {
      const key = el.dataset.setting
      if (el.type === 'checkbox') el.checked = !!settings[key]
      else if (key === 'hour12') el.value = settings.hour12 ? 'true' : 'false'
      else el.value = String(settings[key])
    })
    root.querySelectorAll('[data-theme-choice]').forEach((button) => {
      button.setAttribute('aria-pressed', String(settings.theme === button.dataset.themeChoice))
    })

    const status = root.querySelector('[data-backup-status]')
    status.textContent = settings.lastBackupAt
      ? 'Last backup ' + fmtFull(settings.lastBackupAt, settings.hour12)
      : 'No backup taken yet.'
  }

  async function doExport() {
    try {
      const result = await exportBackup({ store, platform })
      showToast({
        title: 'Backup saved',
        description: result.name + ' · ' + result.counts.tasks + ' tasks, ' + result.counts.pdfs + ' PDFs',
        duration: 5000
      })
      syncValues()
    } catch (error) {
      showToast({ title: 'Backup failed', description: String(error.message || error), duration: 6000 })
    }
  }

  function chooseMode() {
    if (!modeDialog) {
      modeDialog = document.createElement('dialog')
      modeDialog.className = 'sheet sheet--small'
      modeDialog.setAttribute('aria-labelledby', 'importTitle')
      modeDialog.innerHTML =
        '<form class="sheet-form" method="dialog">' +
          '<header class="sheet-head"><h2 class="sheet-title" id="importTitle">Import backup</h2></header>' +
          '<div class="sheet-body"><p class="settings-hint">Merge keeps the tasks already on this device. Replace deletes them first.</p></div>' +
          '<footer class="sheet-actions">' +
            '<span class="sheet-spacer"></span>' +
            '<button type="button" class="btn btn-quiet" data-mode="cancel">Cancel</button>' +
            '<button type="button" class="btn btn-secondary" data-mode="merge">Merge</button>' +
            '<button type="button" class="btn btn-primary" data-mode="replace">Replace</button>' +
          '</footer>' +
        '</form>'
      document.body.appendChild(modeDialog)
    }

    return new Promise((resolve) => {
      const onClickMode = (event) => {
        const button = event.target.closest('[data-mode]')
        if (!button) return
        cleanup()
        resolve(button.dataset.mode === 'cancel' ? null : button.dataset.mode)
      }
      const cleanup = () => {
        modeDialog.removeEventListener('click', onClickMode)
        modeDialog.removeEventListener('cancel', onCancel)
        if (modeDialog.open) modeDialog.close()
      }
      const onCancel = (event) => {
        event.preventDefault()
        cleanup()
        resolve(null)
      }
      modeDialog.addEventListener('click', onClickMode)
      modeDialog.addEventListener('cancel', onCancel)
      if (!modeDialog.open) modeDialog.showModal()
    })
  }

  async function doImport() {
    const file = await platform.pickFile({ accept: 'application/json,.json' })
    if (!file) return
    let data
    try {
      data = await readBackup(file)
    } catch (error) {
      showToast({ title: 'Could not read that backup', description: String(error.message || error), duration: 6000 })
      return
    }
    const mode = await chooseMode()
    if (!mode) return
    try {
      const result = await applyBackup({ store, platform, data, mode })
      showToast({
        title: 'Backup restored',
        description: result.addedTasks + ' tasks · ' + result.addedPdfs + ' PDFs · ' + result.mode,
        duration: 5000
      })
      announce('Backup imported')
      syncValues()
      refreshDiagnostics()
      onDataImported?.()
    } catch (error) {
      showToast({ title: 'Import failed', description: String(error.message || error), duration: 6000 })
    }
  }

  function init() {
    buildShell()
    syncValues()
    refreshDiagnostics()
    store.on('settings', syncValues)
  }

  function refresh() {
    syncValues()
    refreshDiagnostics()
  }

  return { init, refresh }
}
