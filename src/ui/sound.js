// Short three-note chime, generated with WebAudio so there is no audio asset
// and nothing to download. Browsers require a user gesture before audio.

let audioCtx = null

export function unlockAudio() {
  try {
    if (!audioCtx) {
      const AudioCtor = window.AudioContext || window.webkitAudioContext
      if (AudioCtor) audioCtx = new AudioCtor()
    }
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume()
  } catch (error) {
    /* no audio available */
  }
}

export function beep(enabled = true) {
  if (!enabled) return
  try {
    unlockAudio()
    if (!audioCtx) return
    const start = audioCtx.currentTime
    const notes = [880, 1174.66, 1567.98]
    notes.forEach((frequency, index) => {
      const osc = audioCtx.createOscillator()
      const gain = audioCtx.createGain()
      const at = start + index * 0.16
      osc.type = 'sine'
      osc.frequency.value = frequency
      gain.gain.setValueAtTime(0.0001, at)
      gain.gain.exponentialRampToValueAtTime(0.16, at + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.3)
      osc.connect(gain)
      gain.connect(audioCtx.destination)
      osc.start(at)
      osc.stop(at + 0.32)
    })
  } catch (error) {
    /* no audio available */
  }
}
