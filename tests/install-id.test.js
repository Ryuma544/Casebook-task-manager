import { describe, expect, it } from 'vitest'
import { resolveInstallId, rolloutBucket } from '../electron/install-id.js'

const makeId = () => 'generated-id-0001'

describe('resolveInstallId', () => {
  it('generates an id without writing data.json when no file exists yet', () => {
    const resolved = resolveInstallId({ data: null, sidecar: '', createId: makeId })
    expect(resolved).toEqual({
      id: 'generated-id-0001',
      writeData: false,
      writeSidecar: true
    })
  })

  it('reuses the sidecar id on the next first-run launch', () => {
    const resolved = resolveInstallId({ data: null, sidecar: 'kept-id-1234\n', createId: makeId })
    expect(resolved.id).toBe('kept-id-1234')
    expect(resolved.writeData).toBe(false)
    expect(resolved.writeSidecar).toBe(false)
  })

  it('stamps an existing file but never a missing one', () => {
    const existing = resolveInstallId({
      data: { tasks: [], meta: {} },
      sidecar: '',
      createId: makeId
    })
    expect(existing.writeData).toBe(true)
    expect(existing.writeSidecar).toBe(true)

    const missing = resolveInstallId({ data: null, sidecar: '', createId: makeId })
    expect(missing.writeData).toBe(false)
  })

  it('prefers the id already in data.json', () => {
    const resolved = resolveInstallId({
      data: { tasks: [], meta: { updateId: 'from-the-file' } },
      sidecar: 'from-the-sidecar',
      createId: makeId
    })
    expect(resolved.id).toBe('from-the-file')
    expect(resolved.writeData).toBe(false)
    expect(resolved.writeSidecar).toBe(true)
  })

  it('adopts a sidecar id into an existing file without an id', () => {
    const resolved = resolveInstallId({
      data: { tasks: [], meta: {} },
      sidecar: 'from-the-sidecar',
      createId: makeId
    })
    expect(resolved.id).toBe('from-the-sidecar')
    expect(resolved.writeData).toBe(true)
    expect(resolved.writeSidecar).toBe(false)
  })

  it('ignores an unreadable sidecar', () => {
    const resolved = resolveInstallId({ data: null, sidecar: 'not an id!', createId: makeId })
    expect(resolved.id).toBe('generated-id-0001')
    expect(resolved.writeSidecar).toBe(true)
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
