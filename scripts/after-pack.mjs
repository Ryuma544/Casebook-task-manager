// electron-builder afterPack hook (Windows).
//
// The packaged app used to ship with Electron's default, permissive fuses:
// ELECTRON_RUN_AS_NODE worked, --inspect was honoured, and app.asar had no
// integrity check, so the shipped code could be launched as Node or replaced.
//
// This hook runs after app.asar is packed and before the installer is built:
//   1. embeds the ASAR header hash in the PE resource Integrity/ElectronAsar,
//   2. flips the Electron fuses to disable the risky features.
//
// Both edits happen before code signing, so the signature (when present)
// covers the hardened binary.

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

import { flipFuses, FuseVersion, FuseV1Options } from '@electron/fuses'
import asar from '@electron/asar'
import { NtExecutable, NtExecutableResource } from 'resedit'

const { getRawHeader } = asar

function writeAsarIntegrityResource(exePath, asarPath) {
  // Electron hashes the ASAR header (the JSON directory blob), not the whole
  // archive. On Windows the expected hash is a resource of type "Integrity"
  // named "ElectronAsar" whose payload is a JSON array.
  const headerHash = crypto
    .createHash('sha256')
    .update(Buffer.from(getRawHeader(asarPath).headerString, 'utf8'))
    .digest('hex')

  const payload = Buffer.from(
    JSON.stringify([{ file: 'resources\\app.asar', alg: 'sha256', value: headerHash }]),
    'utf8'
  )

  const exe = NtExecutable.from(fs.readFileSync(exePath), { ignoreCert: true })
  const resources = NtExecutableResource.from(exe)

  // Replace rather than duplicate if a previous build left the entry behind.
  resources.entries = resources.entries.filter(
    (entry) => !(entry.type === 'Integrity' && entry.id === 'ElectronAsar')
  )
  resources.entries.push({ type: 'Integrity', id: 'ElectronAsar', lang: 1033, bin: payload })
  resources.outputResource(exe)

  fs.writeFileSync(exePath, Buffer.from(exe.generate()))
  return headerHash
}

export default async function afterPack(context) {
  if (context.electronPlatformName !== 'win32') return

  const exePath = path.join(
    context.appOutDir,
    `${context.packager.appInfo.productFilename}.exe`
  )
  const asarPath = path.join(context.appOutDir, 'resources', 'app.asar')

  if (!fs.existsSync(exePath)) {
    throw new Error(`afterPack: executable not found at ${exePath}`)
  }
  if (!fs.existsSync(asarPath)) {
    throw new Error(`afterPack: app.asar not found at ${asarPath}`)
  }

  const headerHash = writeAsarIntegrityResource(exePath, asarPath)

  await flipFuses(exePath, {
    version: FuseVersion.V1,
    // No ELECTRON_RUN_AS_NODE: the app never needs to run as plain Node.
    [FuseV1Options.RunAsNode]: false,
    // Encrypt the Chromium cookie store with OS-level keys.
    [FuseV1Options.EnableCookieEncryption]: true,
    // Ignore NODE_OPTIONS and --inspect in the shipped binary.
    [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
    [FuseV1Options.EnableNodeCliInspectArguments]: false,
    // Verify app.asar against the embedded hash and load only from it.
    [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
    [FuseV1Options.OnlyLoadAppFromAsar]: true,
    // The app does not ship a browser-process V8 snapshot.
    [FuseV1Options.LoadBrowserProcessSpecificV8Snapshot]: false
  })

  console.log(`Hardened ${path.basename(exePath)}: ASAR integrity ${headerHash}, fuses applied.`)
}
