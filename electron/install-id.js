import crypto from 'node:crypto'

// A stable bucket for staged rollouts. The id is kept in its own file, never in
// data.json: a missing data.json is how the desk knows to migrate tasks saved
// in the browser's localStorage, and writing an empty one before the renderer
// mounts would strand them.
export function chooseInstallId(stored, createId = () => crypto.randomUUID()) {
  const clean = typeof stored === 'string' ? stored.trim() : ''
  return /^[A-Za-z0-9-]{8,64}$/.test(clean) ? clean : createId()
}

export function rolloutBucket(id) {
  return crypto.createHash('sha256').update(String(id)).digest().readUInt32BE(0) % 100
}
