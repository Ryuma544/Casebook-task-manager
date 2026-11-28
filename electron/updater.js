// The updater. It reads a small latest.json from a generic HTTPS feed, prepares
// it in the background and waits for the reader to restart. No third-party
// updater dependency and no silent install: the installer is only launched by
// an explicit request from the desk.
//
// A feed is a directory containing:
//   latest.json
//   Casebook Setup 1.2.3.exe
// latest.json names the installer, its SHA-256 and its size. The download is
// written to a .part file and only becomes an installer after the hash matches.

import { app, net } from 'electron'
import { spawn } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'

import { compareVersions, inRollout, normalizeFeedUrl, parseManifest } from './update-feed.js'

const CHECK_TIMEOUT = 20000
const DOWNLOAD_TIMEOUT = 30 * 60000

function shortError(error) {
  const text = error?.message || String(error || 'unknown error')
  return text.slice(0, 300)
}

export function createUpdater({
  feedUrl, downloadDir, channel = 'stable', rolloutBucket = 0,
  isSkipped = () => false, log = () => {}, onStatus = () => {}, onReady = () => {}
}) {
  const feed = normalizeFeedUrl(feedUrl)
  let state = {
    state: feed ? 'idle' : 'unconfigured',
    version: app.getVersion(),
    feed: feed || '',
    latest: null,
    notes: '',
    progress: 0,
    installerPath: '',
    error: ''
  }
  let busy = false

  const snapshot = () => ({ ...state })
  const publish = (patch) => {
    state = { ...state, ...patch }
    onStatus(snapshot())
    return snapshot()
  }

  async function fetchManifest() {
    const response = await net.fetch(new URL('latest.json', feed).href, {
      cache: 'no-store',
      signal: AbortSignal.timeout(CHECK_TIMEOUT)
    })
    if (!response.ok) throw new Error('the update feed answered HTTP ' + response.status)
    const manifest = parseManifest(await response.text(), feed)
    if (!manifest) throw new Error('the update feed is not a valid Casebook manifest')
    return manifest
  }

  async function download(manifest) {
    fs.mkdirSync(downloadDir, { recursive: true })
    const finalPath = path.join(downloadDir, manifest.file)
    const partPath = finalPath + '.part'
    publish({ state: 'downloading', progress: 0, error: '', installerPath: '' })

    const response = await net.fetch(manifest.downloadUrl, {
      cache: 'no-store',
      signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT)
    })
    if (!response.ok || !response.body) {
      throw new Error('the installer answered HTTP ' + response.status)
    }

    const hash = crypto.createHash('sha256')
    let received = 0
    let lastPercent = -1
    // A Transform does the hashing and progress in the same pass; pipeline
    // carries write errors (a full disk, a dropped connection) to this caller
    // instead of leaving an unhandled stream error in the shell.
    const meter = new Transform({
      transform(chunk, _encoding, callback) {
        const buffer = Buffer.from(chunk)
        hash.update(buffer)
        received += buffer.length
        const percent = Math.min(99, Math.floor((received / manifest.size) * 100))
        if (percent !== lastPercent) {
          lastPercent = percent
          publish({ state: 'downloading', progress: percent })
        }
        callback(null, buffer)
      }
    })

    try {
      await pipeline(Readable.fromWeb(response.body), meter, fs.createWriteStream(partPath))
    } catch (error) {
      try { fs.unlinkSync(partPath) } catch (inner) { /* already gone */ }
      throw error
    }

    if (received !== manifest.size) {
      try { fs.unlinkSync(partPath) } catch (error) { /* already gone */ }
      throw new Error('the installer was ' + received + ' bytes, expected ' + manifest.size)
    }
    const digest = hash.digest('hex')
    if (digest !== manifest.sha256) {
      try { fs.unlinkSync(partPath) } catch (error) { /* already gone */ }
      throw new Error('the installer did not match its recorded SHA-256')
    }

    fs.renameSync(partPath, finalPath)
    const ready = publish({
      state: 'ready',
      progress: 100,
      latest: manifest.version,
      notes: manifest.notes,
      installerPath: finalPath
    })
    log('[update] downloaded ' + manifest.version + ' to ' + finalPath +
      ' (' + received + ' bytes, sha256 verified)')
    onReady(ready)
    return ready
  }

  async function check() {
    if (!feed) return publish({ state: 'unconfigured' })
    if (busy) return snapshot()
    busy = true
    try {
      log('[update] checking ' + feed)
      publish({ state: 'checking', error: '' })
      const manifest = await fetchManifest()
      if (compareVersions(manifest.version, app.getVersion()) <= 0) {
        return publish({ state: 'idle', latest: manifest.version, progress: 0, notes: '' })
      }
      if (manifest.channel && manifest.channel !== channel) {
        log('[update] ' + manifest.version + ' is on the ' + manifest.channel + ' channel; this build follows ' + channel)
        return publish({ state: 'idle', latest: manifest.version, progress: 0, notes: '' })
      }
      if (!inRollout(manifest.rollout, rolloutBucket)) {
        log('[update] ' + manifest.version + ' is staged and not yet offered to this install')
        return publish({ state: 'idle', latest: manifest.version, progress: 0, notes: '' })
      }
      if (isSkipped(manifest.version)) {
        return publish({ state: 'skipped', latest: manifest.version, progress: 0, notes: '' })
      }
      return await download(manifest)
    } catch (error) {
      const message = shortError(error)
      log('[update] check failed: ' + message)
      return publish({ state: 'error', error: message })
    } finally {
      busy = false
    }
  }

  function skip() {
    if (!state.latest) return snapshot()
    return publish({ state: 'skipped', progress: 0, installerPath: '', error: '' })
  }

  function install() {
    if (state.state !== 'ready' || !state.installerPath || !fs.existsSync(state.installerPath)) {
      return { ok: false, reason: 'No downloaded update is waiting.' }
    }
    if (process.platform !== 'win32') {
      return { ok: false, reason: 'Updates install only on Windows.' }
    }
    const installer = state.installerPath
    log('[update] launching installer ' + path.basename(installer))
    // The NSIS installer is per-user; /S runs it without a wizard. It must not
    // start while Casebook still owns the files, so it is spawned once the app
    // is already on its way out; --updated tells the installer this is an
    // in-place upgrade rather than a fresh install.
    app.once('will-quit', () => {
      const child = spawn(installer, ['/S', '--updated'], { detached: true, stdio: 'ignore' })
      child.unref()
    })
    app.quit()
    return { ok: true }
  }

  return {
    check,
    install,
    skip,
    snapshot,
    get configured() { return Boolean(feed) }
  }
}
