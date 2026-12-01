import { describe, it, expect, beforeEach, vi } from 'vitest'

// The room is a WebAudio graph and Node has no ears, so the test lends the desk
// a graph that only records what it was asked to do. What matters here is the
// one number the alarm changes: the level the master gain was ramped to.
function parameter(initial = 1) {
  return {
    value: initial,
    ramps: [],
    setValueAtTime(value) { this.value = value; return this },
    linearRampToValueAtTime(value) { this.value = value; this.ramps.push(value); return this },
    exponentialRampToValueAtTime(value) { this.value = value; this.ramps.push(value); return this },
    setTargetAtTime(value) { this.value = value; return this },
    cancelScheduledValues() { return this },
    cancelAndHoldAtTime() { return this }
  }
}

function node() {
  const shape = {
    gain: parameter(1),
    frequency: parameter(0),
    detune: parameter(0),
    Q: parameter(1),
    buffer: null,
    loop: false,
    type: '',
    connect() { return shape },
    disconnect() {},
    start() {},
    stop() {},
    // the noise loops fill this; a short array is enough, writes past its end
    // are dropped the same way a real buffer would clamp them
    getChannelData() { return new Float32Array(64) }
  }
  return shape
}

function fakeAudio() {
  const gains = []
  return {
    gains,
    currentTime: 0,
    sampleRate: 8000,
    state: 'running',
    destination: node(),
    resume: () => Promise.resolve(),
    createGain() { const created = node(); gains.push(created); return created },
    createBuffer: () => node(),
    createBufferSource: () => node(),
    createBiquadFilter: () => node(),
    createOscillator: () => node(),
    createStereoPanner: () => node()
  }
}

const level = (master) => master.gain.ramps[master.gain.ramps.length - 1]

let ctx

beforeEach(() => {
  vi.resetModules()
  ctx = fakeAudio()
  globalThis.window = {
    AudioContext: class { constructor() { return ctx } },
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (id) => clearTimeout(id)
  }
})

describe('the alarm and the room tone', () => {
  it('ducks the room while the watch rings and hands it back afterwards', async () => {
    const sound = await import('../src/desk/sound.js')
    sound.setAmbience('rain', true)

    const master = ctx.gains[0]
    expect(sound.ambienceState().running).toBe(true)
    expect(level(master)).toBe(1)

    sound.duckAmbience(true)
    expect(level(master)).toBeCloseTo(0.3)
    expect(sound.ambienceState().running).toBe(true)

    sound.duckAmbience(false)
    expect(level(master)).toBe(1)
  })

  it('ramps once per change, so a frame loop can call it freely', async () => {
    const sound = await import('../src/desk/sound.js')
    sound.setAmbience('rain', true)

    const master = ctx.gains[0]
    const scheduled = master.gain.ramps.length

    sound.duckAmbience(true)
    sound.duckAmbience(true)
    sound.duckAmbience(true)
    expect(master.gain.ramps.length).toBe(scheduled + 1)

    sound.duckAmbience(false)
    sound.duckAmbience(false)
    expect(master.gain.ramps.length).toBe(scheduled + 2)
  })

  it('comes up already ducked when the alarm started before the weather did', async () => {
    const sound = await import('../src/desk/sound.js')

    // the watch rings in an empty room: there is no graph to fade yet
    sound.duckAmbience(true)
    expect(sound.ambienceState().running).toBe(false)

    sound.setAmbience('rain', true)
    const master = ctx.gains[0]
    expect(level(master)).toBeCloseTo(0.3)

    sound.duckAmbience(false)
    expect(level(master)).toBe(1)
  })

  it('stays quiet and calm when there is no audio device at all', async () => {
    globalThis.window = { setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (id) => clearTimeout(id) }
    const sound = await import('../src/desk/sound.js')

    expect(() => sound.setAmbience('rain', true)).not.toThrow()
    expect(() => sound.duckAmbience(true)).not.toThrow()
    expect(() => sound.duckAmbience(false)).not.toThrow()
    expect(sound.ambienceState().running).toBe(false)
  })
})
