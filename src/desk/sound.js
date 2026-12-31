// The desk's small sounds: a paper click, the leather folio opening and
// closing, the lamp switch, the clock ticking under the timekeeper, its
// finishing chime and the pocket watch. Synthesized with WebAudio, so the app
// stays fully offline with no audio files. There is no room tone: only what
// the reader touches makes a sound.

// Every level in one place, so the desk can be tuned by ear from here alone.
// They sit deliberately low: the desk should be felt under the app, not heard
// over it. Raise a number to make that sound louder, lower it to back it off.
const LEVELS = {
  click: 0.03, // paper click on buttons and pages
  folioRustle: 0.055, // the sheet sliding as the casebook opens or closes
  folioKnock: 0.05, // the boards meeting the desk at the end of the movement
  tick: 0.038, // one beat of the timekeeper
  chime: 0.12, // the three-note chime when the timer finishes
  switch: 0.045, // the brass lamp switch answering a touch
  pocketSnap: 0.055, // the hunter cover letting go of its catch
  pocketLatch: 0.04, // the cover coming back down onto the case
  pocketRing: 0.024, // the alarm ringing against the case, per hammer blow
}

let audioCtx = null

function context() {
  try {
    if (!audioCtx) {
      const AudioCtor = window.AudioContext || window.webkitAudioContext
      if (AudioCtor) audioCtx = new AudioCtor()
    }
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume().catch(() => {})
    return audioCtx
  } catch (error) {
    return null
  }
}

// Building the WebAudio context can take a moment on the first sound. The desk
// asks for it while it is idle, so the first click is not the one that pays.
export function warmSound() {
  context()
}

// A decaying burst of noise, the raw material for paper, leather and ticks.
function noise(ctx, seconds) {
  const length = Math.max(1, Math.floor(ctx.sampleRate * seconds))
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate)
  const data = buffer.getChannelData(0)
  for (let index = 0; index < length; index += 1) {
    data[index] = (Math.random() * 2 - 1) * (1 - index / length) ** 2
  }
  const source = ctx.createBufferSource()
  source.buffer = buffer
  return source
}

// A band of noise sliding up or down the spectrum: a sheet or a board moving
// over itself.
function rustle(ctx, at, { duration, from, to, gain = LEVELS.folioRustle }) {
  const source = noise(ctx, duration)
  const filter = ctx.createBiquadFilter()
  filter.type = 'bandpass'
  filter.Q.value = 0.8
  filter.frequency.setValueAtTime(from, at)
  filter.frequency.exponentialRampToValueAtTime(to, at + duration)
  const amp = ctx.createGain()
  amp.gain.setValueAtTime(0.0001, at)
  amp.gain.exponentialRampToValueAtTime(gain, at + duration * 0.35)
  amp.gain.exponentialRampToValueAtTime(0.0001, at + duration)
  source.connect(filter).connect(amp).connect(ctx.destination)
  source.start(at)
}

// The muffled knock of a board being laid down on the desk.
function knock(ctx, at, gain = LEVELS.folioKnock) {
  const osc = ctx.createOscillator()
  const amp = ctx.createGain()
  osc.type = 'sine'
  osc.frequency.setValueAtTime(130, at)
  osc.frequency.exponentialRampToValueAtTime(58, at + 0.14)
  amp.gain.setValueAtTime(0.0001, at)
  amp.gain.exponentialRampToValueAtTime(gain, at + 0.012)
  amp.gain.exponentialRampToValueAtTime(0.0001, at + 0.22)
  osc.connect(amp).connect(ctx.destination)
  osc.start(at)
  osc.stop(at + 0.24)
}

// The dry click of paper being moved.
export function click(enabled = true) {
  if (!enabled) return
  const ctx = context()
  if (!ctx) return
  try {
    const at = ctx.currentTime
    const source = noise(ctx, 0.18)
    const filter = ctx.createBiquadFilter()
    const gain = ctx.createGain()
    filter.type = 'bandpass'
    filter.frequency.value = 1700
    filter.Q.value = 0.7
    gain.gain.value = LEVELS.click
    source.connect(filter).connect(gain).connect(ctx.destination)
    source.start(at)
  } catch (error) {
    /* no audio available */
  }
}

export function folioOpen(enabled = true) {
  if (!enabled) return
  const ctx = context()
  if (!ctx) return
  try {
    const at = ctx.currentTime + 0.01
    rustle(ctx, at, { duration: 0.52, from: 700, to: 2600 })
    knock(ctx, at + 0.44)
  } catch (error) {
    /* no audio available */
  }
}

export function folioClose(enabled = true) {
  if (!enabled) return
  const ctx = context()
  if (!ctx) return
  try {
    const at = ctx.currentTime + 0.01
    rustle(ctx, at, { duration: 0.95, from: 2400, to: 700 })
    knock(ctx, at + 1)
  } catch (error) {
    /* no audio available */
  }
}

// One beat of the movement. Alternating tick and tock keeps it from sounding
// like a metronome.
export function tick(enabled = true, tock = false) {
  if (!enabled) return
  const ctx = context()
  if (!ctx) return
  try {
    const at = ctx.currentTime
    const source = noise(ctx, 0.03)
    const filter = ctx.createBiquadFilter()
    const gain = ctx.createGain()
    filter.type = 'bandpass'
    filter.frequency.value = tock ? 2100 : 2900
    filter.Q.value = 5
    gain.gain.value = LEVELS.tick
    source.connect(filter).connect(gain).connect(ctx.destination)
    source.start(at)

    // A short wooden body under the escapement so the tick reads as a clock
    // rather than a hiss, even at low volume.
    const osc = ctx.createOscillator()
    const body = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(tock ? 1350 : 1750, at)
    body.gain.setValueAtTime(0.0001, at)
    body.gain.exponentialRampToValueAtTime(LEVELS.tick * 0.42, at + 0.004)
    body.gain.exponentialRampToValueAtTime(0.0001, at + 0.045)
    osc.connect(body).connect(ctx.destination)
    osc.start(at)
    osc.stop(at + 0.05)
  } catch (error) {
    /* no audio available */
  }
}

// The wooden-and-brass answer of the desk lamp's switch.
export function lampSwitch(enabled = true, on = true) {
  if (!enabled) return
  const ctx = context()
  if (!ctx) return
  try {
    const at = ctx.currentTime + 0.005
    const source = noise(ctx, 0.09)
    const filter = ctx.createBiquadFilter()
    const gain = ctx.createGain()
    filter.type = 'bandpass'
    filter.frequency.value = on ? 2400 : 1800
    filter.Q.value = 1.6
    gain.gain.value = LEVELS.switch
    source.connect(filter).connect(gain).connect(ctx.destination)
    source.start(at)

    const osc = ctx.createOscillator()
    const thud = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(on ? 190 : 160, at)
    osc.frequency.exponentialRampToValueAtTime(90, at + 0.07)
    thud.gain.setValueAtTime(0.0001, at)
    thud.gain.exponentialRampToValueAtTime(LEVELS.switch * 0.7, at + 0.008)
    thud.gain.exponentialRampToValueAtTime(0.0001, at + 0.09)
    osc.connect(thud).connect(ctx.destination)
    osc.start(at)
    osc.stop(at + 0.1)
  } catch (error) {
    /* no audio available */
  }
}

// The hunter cover letting go: the catch trips with a dry metallic click and
// the hinge rings for a moment under it.
export function pocketSnap(enabled = true) {
  if (!enabled) return
  const ctx = context()
  if (!ctx) return
  try {
    const at = ctx.currentTime + 0.005
    const source = noise(ctx, 0.08)
    const band = ctx.createBiquadFilter()
    const gain = ctx.createGain()
    band.type = 'bandpass'
    band.frequency.value = 3200
    band.Q.value = 2.2
    gain.gain.value = LEVELS.pocketSnap
    source.connect(band).connect(gain).connect(ctx.destination)
    source.start(at)

    const osc = ctx.createOscillator()
    const ring = ctx.createGain()
    osc.type = 'triangle'
    osc.frequency.setValueAtTime(2650, at)
    osc.frequency.exponentialRampToValueAtTime(1400, at + 0.09)
    ring.gain.setValueAtTime(0.0001, at)
    ring.gain.exponentialRampToValueAtTime(LEVELS.pocketSnap * 0.5, at + 0.006)
    ring.gain.exponentialRampToValueAtTime(0.0001, at + 0.16)
    osc.connect(ring).connect(ctx.destination)
    osc.start(at)
    osc.stop(at + 0.18)
  } catch (error) {
    /* no audio available */
  }
}

// The cover shutting: a lower, drier click with the small weight of the case
// behind it, and no ring — the case takes the impact.
export function pocketLatch(enabled = true) {
  if (!enabled) return
  const ctx = context()
  if (!ctx) return
  try {
    const at = ctx.currentTime + 0.005
    const source = noise(ctx, 0.06)
    const band = ctx.createBiquadFilter()
    const gain = ctx.createGain()
    band.type = 'bandpass'
    band.frequency.value = 1900
    band.Q.value = 1.4
    gain.gain.value = LEVELS.pocketLatch
    source.connect(band).connect(gain).connect(ctx.destination)
    source.start(at)

    const osc = ctx.createOscillator()
    const body = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(420, at)
    osc.frequency.exponentialRampToValueAtTime(180, at + 0.05)
    body.gain.setValueAtTime(0.0001, at)
    body.gain.exponentialRampToValueAtTime(LEVELS.pocketLatch * 0.8, at + 0.005)
    body.gain.exponentialRampToValueAtTime(0.0001, at + 0.08)
    osc.connect(body).connect(ctx.destination)
    osc.start(at)
    osc.stop(at + 0.09)
  } catch (error) {
    /* no audio available */
  }
}

// The alarm ringing: the hammer striking the inside of the case in a dry
// mechanical rattle, with the case hopping on the felt underneath it. One call
// is one short burst — the scene re-arms it while the alarm stands, so
// answering the alarm or muting the desk stops the sound within a burst rather
// than leaving a loop behind that nothing is left holding.
export function pocketRing(enabled = true) {
  if (!enabled) return
  const ctx = context()
  if (!ctx) return
  try {
    const start = ctx.currentTime + 0.01
    for (let index = 0; index < 9; index += 1) {
      const at = start + index * 0.033 + Math.random() * 0.005
      const source = noise(ctx, 0.045)
      const band = ctx.createBiquadFilter()
      band.type = 'bandpass'
      band.frequency.value = index % 2 ? 3350 : 2650
      band.Q.value = 3.2
      const gain = ctx.createGain()
      gain.gain.value = LEVELS.pocketRing * (0.75 + Math.random() * 0.25)
      source.connect(band).connect(gain).connect(ctx.destination)
      source.start(at)
    }

    const osc = ctx.createOscillator()
    const body = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(190, start)
    osc.frequency.exponentialRampToValueAtTime(120, start + 0.06)
    body.gain.setValueAtTime(0.0001, start)
    body.gain.exponentialRampToValueAtTime(LEVELS.pocketRing * 0.5, start + 0.008)
    body.gain.exponentialRampToValueAtTime(0.0001, start + 0.09)
    osc.connect(body).connect(ctx.destination)
    osc.start(start)
    osc.stop(start + 0.1)
  } catch (error) {
    /* no audio available */
  }
}

export function beep(enabled = true) {
  if (!enabled) return
  const ctx = context()
  if (!ctx) return
  try {
    const start = ctx.currentTime
    const notes = [880, 1174.66, 1567.98]
    notes.forEach((frequency, index) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      const at = start + index * 0.16
      osc.type = 'sine'
      osc.frequency.value = frequency
      gain.gain.setValueAtTime(0.0001, at)
      gain.gain.exponentialRampToValueAtTime(LEVELS.chime, at + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.3)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(at)
      osc.stop(at + 0.32)
    })
  } catch (error) {
    /* no audio available */
  }
}
