// Backup and restore: one JSON file with tasks, settings and every PDF
// (base64 encoded inline, so there is no zip dependency).

import { normalizeTask, normalizeTags } from './model.js'
import { normalizeSettings } from './state.js'

export const BACKUP_FORMAT = 'task-reminder-backup'
export const BACKUP_VERSION = 1

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1] || '')
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

function base64ToBlob(base64, mime = 'application/pdf') {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return new Blob([bytes], { type: mime })
}

export async function buildBackup({ store, platform }) {
  const storage = platform.storage
  const pdfs = []
  for (const meta of await storage.listPdfs()) {
    const record = await storage.getPdf(meta.id)
    if (!record || !record.blob) continue
    pdfs.push({ ...meta, data: await blobToBase64(record.blob) })
  }

  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    tasks: store.getTasks().map((task) => ({ ...task, deletedAt: null })),
    settings: store.getSettings(),
    pdfs
  }
}

export async function exportBackup({ store, platform }) {
  const payload = await buildBackup({ store, platform })
  const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' })
  const name = 'tasks-backup-' + new Date().toISOString().slice(0, 10) + '.json'
  const result = await platform.saveFile({ name, blob })
  await store.setSettings({ lastBackupAt: Date.now(), backupNudgeDismissed: 0 })
  return { name, result, counts: { tasks: payload.tasks.length, pdfs: payload.pdfs.length } }
}

export async function readBackup(file) {
  if (!file) return null
  let data = null
  try {
    data = JSON.parse(await file.text())
  } catch (error) {
    throw new Error('That file is not valid JSON')
  }
  if (!data || data.format !== BACKUP_FORMAT) throw new Error('That is not a Tasks backup file')
  if (!Array.isArray(data.tasks)) throw new Error('The backup has no tasks')
  return data
}

export async function applyBackup({ store, platform, data, mode = 'merge' }) {
  const storage = platform.storage
  const incomingTasks = data.tasks.map(normalizeTask).filter(Boolean)
  const incomingPdfs = Array.isArray(data.pdfs) ? data.pdfs : []
  let addedTasks = 0
  let addedPdfs = 0

  if (mode === 'replace') {
    const existingPdfs = await storage.listPdfs()
    for (const pdf of existingPdfs) await storage.deletePdf(pdf.id)
    await store.replaceAll(
      { tasks: incomingTasks, settings: normalizeSettings({ ...store.getSettings(), ...data.settings }) },
      { keepSettings: false }
    )
    addedTasks = incomingTasks.length
  } else {
    const current = new Map(store.getTasks().map((task) => [task.id, task]))
    const merged = []
    for (const task of incomingTasks) {
      const existing = current.get(task.id)
      if (!existing || (task.updatedAt || 0) > (existing.updatedAt || 0)) {
        merged.push(task)
      }
    }
    await store.insertTasks(merged, { silent: true })
    addedTasks = merged.length
    if (data.settings && typeof data.settings === 'object') {
      const tags = normalizeTags(store.getSettings().tagFilter)
      await store.setSettings({ ...data.settings, tagFilter: data.settings.tagFilter ?? tags, lastBackupAt: Date.now() })
    }
  }

  const existingPdfIds = new Set((await storage.listPdfs()).map((pdf) => pdf.id))
  for (const pdf of incomingPdfs) {
    if (!pdf || !pdf.id || !pdf.data) continue
    if (mode === 'merge' && existingPdfIds.has(pdf.id)) continue
    await storage.putPdf({
      id: pdf.id,
      name: pdf.name || 'timetable',
      size: pdf.size || 0,
      mime: pdf.mime || 'application/pdf',
      createdAt: pdf.createdAt || Date.now(),
      blob: base64ToBlob(pdf.data, pdf.mime)
    })
    addedPdfs += 1
  }

  if (mode === 'replace' && incomingPdfs.length) {
    const first = incomingPdfs[0]
    await store.setSettings({ pdfId: first.id })
  }

  await store.setSettings({ lastBackupAt: Date.now() })
  return { addedTasks, addedPdfs, mode }
}
