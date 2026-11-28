// Builds release/latest.json for the generic feed. Run after dist:win, then
// upload latest.json and the installer to the same release asset directory.
//
//   npm run dist:win
//   npm run update:manifest
//
// The manifest is the only thing the updater trusts: the installer must match
// its SHA-256 and size before it is allowed to become an update.

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const releaseDir = path.join(root, 'release')
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))

const installers = fs.readdirSync(releaseDir)
  .filter((name) => /\.exe$/i.test(name) && !/__uninstaller/i.test(name))
  .map((name) => {
    const file = path.join(releaseDir, name)
    return { name, file, at: fs.statSync(file).mtimeMs }
  })
  .sort((a, b) => b.at - a.at)

if (!installers.length) {
  console.error('No installer in release/. Run npm run dist:win first.')
  process.exit(1)
}

const { name, file } = installers[0]
const bytes = fs.readFileSync(file)
const sha256 = crypto.createHash('sha256').update(bytes).digest('hex')
const rollout = process.env.CASEBOOK_ROLLOUT
  ? Number(process.env.CASEBOOK_ROLLOUT)
  : null
if (rollout !== null && (!Number.isFinite(rollout) || rollout < 0 || rollout > 100)) {
  console.error('CASEBOOK_ROLLOUT must be a number between 0 and 100')
  process.exit(1)
}

const manifest = {
  version: pkg.version,
  file: name,
  sha256,
  size: bytes.length,
  releaseDate: new Date().toISOString(),
  ...(process.env.CASEBOOK_UPDATE_CHANNEL ? { channel: process.env.CASEBOOK_UPDATE_CHANNEL } : {}),
  ...(rollout !== null ? { rollout } : {})
}
const target = path.join(releaseDir, 'latest.json')
fs.writeFileSync(target, JSON.stringify(manifest, null, 2) + '\n')
console.log('Wrote release/latest.json for ' + name + ' (' + bytes.length + ' bytes, sha256 ' + sha256.slice(0, 12) + '…)')
