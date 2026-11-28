// Build THIRD_PARTY_NOTICES.md from the production dependencies that ship in
// the renderer. Run with `npm run notices` after changing a dependency.
//
// Only the packages in `dependencies` are shipped; electron-builder, vite and
// the test tools are development-only and are not redistributed. The texts are
// copied verbatim from each package's own licence file.

import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
const names = Object.keys(pkg.dependencies || {}).sort()
const candidates = ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'COPYING', 'COPYING.md', 'LICENCE']

function licenceText(dir) {
  for (const name of candidates) {
    const file = path.join(dir, name)
    if (!fs.existsSync(file)) continue
    const text = fs.readFileSync(file, 'utf8').trim()
    if (text) return { name, text }
  }
  return null
}

const rows = []
const notices = []

for (const name of names) {
  const dir = path.join(root, 'node_modules', name)
  const metaPath = path.join(dir, 'package.json')
  if (!fs.existsSync(metaPath)) {
    rows.push('| ' + name + ' | — | not installed |')
    continue
  }
  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'))
  const declared = typeof meta.license === 'string'
    ? meta.license
    : Array.isArray(meta.licenses)
      ? meta.licenses.map((item) => item.type).filter(Boolean).join(', ')
      : 'see text'
  const found = licenceText(dir)
  rows.push('| ' + name + ' | ' + meta.version + ' | ' + declared + ' |')
  notices.push(
    '## ' + name + ' ' + meta.version + '\n\n' +
    'Declared licence: ' + declared + '\n\n' +
    (found
      ? '```text\n' + found.text.replace(/```/g, '` ` `') + '\n```\n'
      : '_No licence file was included in the installed package. See the project page for the full text._\n')
  )
}

const header = [
  '# Third-party notices',
  '',
  'Casebook is MIT licensed (see LICENSE). It bundles the following packages,',
  'each under its own licence. The full texts follow the summary.',
  '',
  '| Package | Version | Licence |',
  '| --- | --- | --- |',
  ...rows,
  '',
  'Development-only tooling (Electron, Vite, electron-builder, Vitest and their',
  'dependencies) is not redistributed in the installer and is therefore not',
  'listed here.',
  '',
  '---',
  ''
].join('\n')

const target = path.join(root, 'THIRD_PARTY_NOTICES.md')
fs.writeFileSync(target, header + '\n' + notices.join('\n') + '\n')
console.log('Wrote ' + path.relative(root, target) + ' (' + names.length + ' packages)')
