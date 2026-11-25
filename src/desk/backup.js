// Export and restore the whole desk as one JSON file.
//
// On desktop the tasks live in data.json (through the bridge) while the notes,
// calendar, exams, timetable and preferences live in localStorage — so a copy
// that only carried data.json would restore only half a desk. A bundle holds
// both, and the shell's own file dialogs pick where it goes.

import { drawerSnapshot, restoreDrawer } from './data.js'

const bridge = typeof window !== 'undefined' ? window.taskBridge : null

export function canMoveFiles() {
  return Boolean(bridge?.saveFile && bridge?.pickFile)
}

export async function exportDesk() {
  if (!canMoveFiles()) return { ok: false, reason: 'Only the desktop app can write a file.' }
  // The file on disk is the truth for tasks and settings; read it, do not
  // trust the renderer's in-memory copy.
  const stored = bridge.load ? await bridge.load() : null
  const bundle = {
    app: 'casebook',
    version: 1,
    exportedAt: new Date().toISOString(),
    data: stored
      ? {
          tasks: stored.tasks || [],
          settings: stored.settings || {},
          meta: stored.meta || {},
          pdfs: stored.pdfs || []
        }
      : null,
    drawer: drawerSnapshot()
  }
  const bytes = Array.from(new TextEncoder().encode(JSON.stringify(bundle, null, 2)))
  const stamp = new Date().toISOString().slice(0, 10)
  return bridge.saveFile({ name: 'casebook-' + stamp + '.json', bytes })
}

export async function importDesk() {
  if (!canMoveFiles()) return { ok: false, reason: 'Only the desktop app can read a file.' }
  const picked = await bridge.pickFile()
  if (!picked?.data) return { ok: false, reason: 'No file was chosen.' }

  let bundle
  try {
    const binary = atob(picked.data)
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0))
    bundle = JSON.parse(new TextDecoder().decode(bytes))
  } catch (error) {
    return { ok: false, reason: 'That file is not a Casebook copy.' }
  }

  if (!bundle || bundle.app !== 'casebook') return { ok: false, reason: 'That file is not a Casebook copy.' }
  const data = bundle.data
  if (!data || !Array.isArray(data.tasks)) return { ok: false, reason: 'That copy has no tasks in it.' }

  // Everything is validated before anything is written: a half-restored desk
  // is worse than a refused restore.
  await bridge.save({
    tasks: data.tasks,
    settings: data.settings && typeof data.settings === 'object' ? data.settings : {},
    meta: data.meta && typeof data.meta === 'object' ? data.meta : {},
    pdfs: Array.isArray(data.pdfs) ? data.pdfs : []
  })
  restoreDrawer(bundle.drawer)
  return { ok: true, name: picked.name, tasks: data.tasks.length }
}
