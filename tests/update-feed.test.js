import { describe, expect, it } from 'vitest'
import { compareVersions, inRollout, normalizeFeedUrl, parseManifest } from '../electron/update-feed.js'

const sha = 'a'.repeat(64)
const manifest = {
  version: '1.2.3',
  file: 'Casebook Setup 1.2.3.exe',
  sha256: sha,
  size: 123456,
  notes: 'Fixes'
}

describe('compareVersions', () => {
  it('orders releases by number, not by string', () => {
    expect(compareVersions('1.10.0', '1.9.9')).toBe(1)
    expect(compareVersions('2.0.0', '1.99.99')).toBe(1)
    expect(compareVersions('1.2.3', '1.2.3')).toBe(0)
    expect(compareVersions('v1.2.3', '1.2.3')).toBe(0)
  })

  it('treats a prerelease as older than the release', () => {
    expect(compareVersions('1.2.3-beta.1', '1.2.3')).toBe(-1)
    expect(compareVersions('1.2.3', '1.2.3-beta.1')).toBe(1)
  })

  it('fills missing parts with zero', () => {
    expect(compareVersions('1.2', '1.2.0')).toBe(0)
  })
})

describe('normalizeFeedUrl', () => {
  it('accepts https and loopback http', () => {
    expect(normalizeFeedUrl('https://updates.example.com/casebook')).toBe('https://updates.example.com/casebook/')
    expect(normalizeFeedUrl('http://127.0.0.1:8123/')).toBe('http://127.0.0.1:8123/')
    expect(normalizeFeedUrl('http://localhost:8123')).toBe('http://localhost:8123/')
  })

  it('refuses everything else', () => {
    expect(normalizeFeedUrl('http://updates.example.com/')).toBeNull()
    expect(normalizeFeedUrl('file:///C:/updates/')).toBeNull()
    expect(normalizeFeedUrl('')).toBeNull()
    expect(normalizeFeedUrl(null)).toBeNull()
    expect(normalizeFeedUrl('not a url')).toBeNull()
  })
})

describe('parseManifest', () => {
  const feed = 'https://updates.example.com/casebook/'

  it('returns absolute download URLs and keeps release notes', () => {
    const parsed = parseManifest(manifest, feed)
    expect(parsed.version).toBe('1.2.3')
    expect(parsed.notes).toBe('Fixes')
    expect(parsed.channel).toBe('')
    expect(parsed.rollout).toBe(100)
    expect(parsed.downloadUrl).toBe('https://updates.example.com/casebook/Casebook%20Setup%201.2.3.exe')
  })

  it('accepts a release channel and a staged rollout, and rejects bad values', () => {
    expect(parseManifest({ ...manifest, channel: 'Beta-1', rollout: 25 }, feed)).toMatchObject({
      channel: 'beta-1', rollout: 25
    })
    expect(parseManifest({ ...manifest, channel: 'not a channel' }, feed)).toBeNull()
    expect(parseManifest({ ...manifest, rollout: -1 }, feed)).toBeNull()
    expect(parseManifest({ ...manifest, rollout: 101 }, feed)).toBeNull()
    expect(parseManifest({ ...manifest, rollout: '25' }, feed)).toBeNull()
  })

  it('rejects a path instead of a bare installer name', () => {
    expect(parseManifest({ ...manifest, file: '../evil.exe' }, feed)).toBeNull()
    expect(parseManifest({ ...manifest, file: 'C:\\evil.exe' }, feed)).toBeNull()
  })

  it('rejects a non-exe, a bad hash, a bad version and a bad size', () => {
    expect(parseManifest({ ...manifest, file: 'notes.txt' }, feed)).toBeNull()
    expect(parseManifest({ ...manifest, sha256: 'abc' }, feed)).toBeNull()
    expect(parseManifest({ ...manifest, version: 'latest' }, feed)).toBeNull()
    expect(parseManifest({ ...manifest, size: 0 }, feed)).toBeNull()
    expect(parseManifest({ ...manifest, size: '12' }, feed)).toBeNull()
  })

  it('refuses a feed that is not https or loopback', () => {
    expect(parseManifest(manifest, 'http://updates.example.com/')).toBeNull()
    expect(parseManifest(manifest, null)).toBeNull()
  })

  it('survives junk input', () => {
    expect(parseManifest('{', feed)).toBeNull()
    expect(parseManifest(null, feed)).toBeNull()
    expect(parseManifest([], feed)).toBeNull()
  })
})

describe('inRollout', () => {
  it('offers a full rollout to every install', () => {
    expect(inRollout(100, 0)).toBe(true)
    expect(inRollout(100, 99)).toBe(true)
  })

  it('offers a staged rollout only to its bucket', () => {
    expect(inRollout(25, 24)).toBe(true)
    expect(inRollout(25, 25)).toBe(false)
    expect(inRollout(0, 0)).toBe(false)
  })

  it('keeps an unreadable bucket out of a staged release', () => {
    expect(inRollout(50, NaN)).toBe(false)
  })
})
