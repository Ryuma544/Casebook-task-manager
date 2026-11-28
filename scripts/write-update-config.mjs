// Writes the update feed into dist/update-config.json. Run after `vite build`
// and before electron-builder; `npm run dist:win` does both.
//
//   CASEBOOK_UPDATE_URL=https://example.com/casebook/ npm run dist:win
//
// Without the variable the app still builds, and its Settings says that this
// build has no update feed configured.

import fs from 'node:fs'
import path from 'node:path'
import { normalizeFeedUrl } from '../electron/update-feed.js'

const root = path.resolve(import.meta.dirname, '..')
const raw = process.env.CASEBOOK_UPDATE_URL || ''
const url = normalizeFeedUrl(raw)

if (raw && !url) {
  console.error('CASEBOOK_UPDATE_URL must be https, or http on localhost: ' + raw)
  process.exit(1)
}

const rawChannel = (process.env.CASEBOOK_UPDATE_CHANNEL || 'stable').trim().toLowerCase()
if (!/^[a-z0-9-]{1,32}$/.test(rawChannel)) {
  console.error('CASEBOOK_UPDATE_CHANNEL must be 1-32 lowercase letters, digits or dashes: ' + rawChannel)
  process.exit(1)
}

const target = path.join(root, 'dist', 'update-config.json')
fs.mkdirSync(path.dirname(target), { recursive: true })
fs.writeFileSync(target, JSON.stringify({ url: url || '', channel: rawChannel }, null, 2) + '\n')
console.log(url
  ? 'Update feed: ' + url + ' (channel ' + rawChannel + ')'
  : 'Update feed: not configured (update checks disabled)')
