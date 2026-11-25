// The desk's small sounds: a paper click, the leather folio opening and
// closing, the clock ticking under the timekeeper and its finishing chime.
// Synthesized with WebAudio, so the app stays fully offline with no audio files.

// Every level in one place, so the desk can be tuned by ear from here alone.
// They sit deliberately low: ambience should be felt under the app, not heard
// over it. Raise a number to make that sound louder, lower it to back it off.
const LEVELS = {
  click: 0.03, // paper click on buttons and pages
  folioRustle: 0.055, // the sheet sliding as the casebook opens or closes
  folioKnock: 0.05, // the boards meeting the desk at the end of the movement
  tick: 0.03, // one beat of the timekeeper
  chime: 0.12, // the three-note chime when the timer finishes
}

let audioCtx = null

function context() {
  try {
    if (!audioCtx) {
      const AudioCtor = window.AudioContext || window.webkitAudioContext
      if (AudioCtor) audioCtx = new AudioCtor()
    }
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume()
    return audioCtx
  } catch (error) {
    return null
  }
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
    const source = noise(ctx, 0.03)
    const filter = ctx.createBiquadFilter()
    const gain = ctx.createGain()
    filter.type = 'bandpass'
    filter.frequency.value = tock ? 2100 : 2900
    filter.Q.value = 5
    gain.gain.value = LEVELS.tick
    source.connect(filter).connect(gain).connect(ctx.destination)
    source.start(ctx.currentTime)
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
