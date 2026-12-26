// A brief radio squelch. Synthesized locally without microphone access.
export function createIntercom() {
  let audio: AudioContext | undefined
  return {
    key() {
      try {
        if (typeof AudioContext === 'undefined') return
        audio ??= new AudioContext()
        if (audio.state === 'suspended') void audio.resume().catch(() => {})
        const buffer = audio.createBuffer(1, Math.round(audio.sampleRate * .14), audio.sampleRate)
        const samples = buffer.getChannelData(0)
        let previous = 0
        for (let i = 0; i < samples.length; i++) {
          const t = i / audio.sampleRate
          const noise = Math.random() * 2 - 1
          const click = Math.sin(2 * Math.PI * 840 * t) * Math.exp(-50 * t)
          const fade = Math.min(1, t / .003, (.14 - t) / .035)
          samples[i] = fade * (.065 * click + .012 * (noise - previous) * Math.exp(-14 * t))
          previous = noise
        }
        const signal = audio.createBufferSource()
        signal.buffer = buffer
        signal.connect(audio.destination)
        signal.start()
      } catch { /* A blocked cue must never prevent speech or captions. */ }
    },
    close() {
      if (audio && audio.state !== 'closed') void audio.close().catch(() => {})
      audio = undefined
    },
  }
}
