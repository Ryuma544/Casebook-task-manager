// Pure helpers for the update feed. No Electron here, so every rule about
// what counts as a usable manifest can be tested without launching the app.

import path from 'node:path'

// A deliberately small semver comparison: enough for release tags, and clear
// about what it does not understand (build metadata is ignored).
export function compareVersions(left, right) {
  const parse = (value) => {
    const text = String(value || '').trim().replace(/^v/i, '')
    const [core, prerelease = ''] = text.split('+')[0].split('-', 2)
    const parts = core.split('.').map((part) => {
      const number = Number.parseInt(part, 10)
      return Number.isFinite(number) && number >= 0 ? number : 0
    })
    while (parts.length < 3) parts.push(0)
    return { parts, prerelease }
  }
  const a = parse(left)
  const b = parse(right)
  for (let index = 0; index < 3; index += 1) {
    if (a.parts[index] !== b.parts[index]) return a.parts[index] > b.parts[index] ? 1 : -1
  }
  // A prerelease is older than the release with the same core version.
  if (a.prerelease === b.prerelease) return 0
  if (!a.prerelease) return 1
  if (!b.prerelease) return -1
  return a.prerelease > b.prerelease ? 1 : -1
}

// The feed is a directory holding latest.json and the installer. HTTPS only,
// with plain HTTP accepted for a loopback test server and nothing else.
export function normalizeFeedUrl(raw) {
  if (typeof raw !== 'string') return null
  const value = raw.trim()
  if (!value) return null
  let url
  try {
    url = new URL(value.endsWith('/') ? value : value + '/')
  } catch (error) {
    return null
  }
  if (url.protocol === 'https:') return url.href
  if (url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) {
    return url.href
  }
  return null
}

// latest.json:
// { "version": "1.2.0", "file": "Casebook Setup 1.2.0.exe",
//   "sha256": "<64 hex>", "size": 123456, "notes": "..." }
export function parseManifest(input, feedUrl) {
  let data = input
  if (typeof input === 'string') {
    try { data = JSON.parse(input) } catch (error) { return null }
  }
  if (!data || typeof data !== 'object') return null
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(String(data.version || ''))) return null

  // The installer name is a name, never a path: a feed must not be able to
  // make the updater read or write outside its own download folder.
  const file = path.basename(String(data.file || ''))
  if (!file || file !== data.file || !/\.exe$/i.test(file)) return null
  if (!/^[a-f0-9]{64}$/i.test(String(data.sha256 || ''))) return null
  // A number, not a numeric string: the manifest is generated, not typed.
  const size = data.size
  if (typeof size !== 'number' || !Number.isFinite(size) || size <= 0 || size > 2 * 1024 * 1024 * 1024) return null

  const channel = data.channel === undefined
    ? ''
    : String(data.channel).trim().toLowerCase()
  if (channel && !/^[a-z0-9-]{1,32}$/.test(channel)) return null
  // A staged release may name the percentage of installs that should see it.
  let rollout = 100
  if (data.rollout !== undefined) {
    if (typeof data.rollout !== 'number' || !Number.isFinite(data.rollout) || data.rollout < 0 || data.rollout > 100) {
      return null
    }
    rollout = data.rollout
  }

  const base = normalizeFeedUrl(feedUrl)
  if (!base) return null
  let downloadUrl
  try {
    downloadUrl = new URL(file, base).href
  } catch (error) {
    return null
  }

  return {
    version: String(data.version),
    file,
    sha256: String(data.sha256).toLowerCase(),
    size,
    notes: typeof data.notes === 'string' ? data.notes.slice(0, 2000) : '',
    channel,
    rollout,
    downloadUrl
  }
}

// A stable per-install bucket (0-99) decides whether a staged release is for
// this copy. A 100% rollout is everyone; an unreadable bucket stays on stable.
export function inRollout(rollout, bucket) {
  if (!Number.isFinite(rollout) || rollout >= 100) return true
  if (!Number.isFinite(bucket)) return false
  return bucket >= 0 && bucket < rollout
}
