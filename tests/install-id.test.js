import { describe, expect, it } from 'vitest'
import { chooseInstallId, rolloutBucket } from '../electron/install-id.js'

const makeId = () => 'generated-id-0001'

describe('chooseInstallId', () => {
  it('reuses the id kept on disk', () => {
    expect(chooseInstallId('kept-id-1234\n', makeId)).toBe('kept-id-1234')
  })

  it('generates one when the file is missing or unusable', () => {
    expect(chooseInstallId('', makeId)).toBe('generated-id-0001')
    expect(chooseInstallId(undefined, makeId)).toBe('generated-id-0001')
    expect(chooseInstallId('not an id!', makeId)).toBe('generated-id-0001')
  })
})

describe('rolloutBucket', () => {
  it('is stable and inside the percentage range', () => {
    for (const id of ['a', 'install-1', 'generated-id-0001']) {
      expect(rolloutBucket(id)).toBe(rolloutBucket(id))
      expect(rolloutBucket(id)).toBeGreaterThanOrEqual(0)
      expect(rolloutBucket(id)).toBeLessThan(100)
    }
  })
})
