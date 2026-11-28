import crypto from 'node:crypto'

// Which install a staged rollout is talking to. The id must stay the same for
// the life of the install, so it is kept on disk and reused.
//
// It is deliberately NOT stored in data.json when that file does not exist yet:
// a missing data.json is how the desk knows to migrate tasks that were saved in
// the browser's localStorage. Creating an empty file here, before the renderer
// mounts, would make that migration think the desk is already empty.
export function resolveInstallId({ data, sidecar, createId = () => crypto.randomUUID() }) {
  const stored = typeof sidecar === 'string' && /^[A-Za-z0-9-]{8,64}$/.test(sidecar.trim())
    ? sidecar.trim()
    : ''
  const inData = typeof data?.meta?.updateId === 'string' && data.meta.updateId
    ? data.meta.updateId
    : ''
  const id = inData || stored || createId()
  return {
    id,
    // Only a file that is already there may be stamped with the id; a missing
    // one is left for the renderer's first save.
    writeData: Boolean(data) && inData !== id,
    // The sidecar is cheap and always safe, and lets the bucket survive a
    // restored or imported data.json.
    writeSidecar: stored !== id
  }
}

export function rolloutBucket(id) {
  return crypto.createHash('sha256').update(String(id)).digest().readUInt32BE(0) % 100
}
