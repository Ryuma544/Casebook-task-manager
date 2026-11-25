// electron-builder's per-user installer resolves %LOCALAPPDATA%\Programs with
// SHGetKnownFolderPath through NSIS's System.dll. That call faults with
// 0xc0000005 on some Windows 11 builds, so the setup exits before its window
// appears. Use the standard folder directly instead; this is where Windows
// puts per-user programs anyway.
//
// Runs automatically after npm install and before packaging.

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const target = path.join(
  root,
  'node_modules',
  'app-builder-lib',
  'templates',
  'nsis',
  'multiUser.nsh'
)

if (!fs.existsSync(target)) {
  console.log('NSIS template not found; skipping patch.')
  process.exit(0)
}

const source = fs.readFileSync(target, 'utf8')

if (source.includes('StrCpy $0 "$LocalAppData\\Programs"')) {
  console.log('NSIS template already patched.')
  process.exit(0)
}

const original = [
  '      StrCpy $0 "$LocalAppData\\Programs"',
  '      System::Store S',
  '      # Win7 has a per-user programfiles known folder and this can be a non-default location',
  '      System::Call \'SHELL32::SHGetKnownFolderPath(g "${FOLDERID_UserProgramFiles}", i ${KF_FLAG_CREATE}, p 0, *p .r2)i.r1\'',
  '      ${If} $1 == 0',
  '        System::Call \'*$2(&w${NSIS_MAX_STRLEN} .s)\'',
  '        StrCpy $0 $1',
  '        System::Call \'OLE32::CoTaskMemFree(p r2)\'',
  '      ${endif}',
  '      System::Store L',
  '      StrCpy $INSTDIR "$0\\${APP_FILENAME}"',
].join('\n')

const patched = [
  '      # Use the standard per-user programs folder directly. Calling',
  '      # SHGetKnownFolderPath through System.dll crashes on some Windows 11 builds',
  '      # (0xc0000005) before the installer window can even open.',
  '      StrCpy $INSTDIR "$LocalAppData\\Programs\\${APP_FILENAME}"',
].join('\n')

const eol = source.includes('\r\n') ? '\r\n' : '\n'
const originalText = original.split('\n').join(eol)
const patchedText = patched.split('\n').join(eol)

if (!source.includes(originalText)) {
  console.error('NSIS template shape changed; cannot disable the crashing SHGetKnownFolderPath call.')
  process.exit(1)
}

fs.writeFileSync(target, source.replace(originalText, patchedText))
console.log('Patched NSIS installer template.')
