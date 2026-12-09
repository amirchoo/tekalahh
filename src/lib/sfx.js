// Game feel: tiny synthesized sounds + phone vibration. No audio files to download.
// The AudioContext is created on the first tap/keypress (browsers block audio before that).

const MUTE_KEY = 'tekalahh:muted'
let ctx = null
let master = null
let muted = (() => { try { return localStorage.getItem(MUTE_KEY) === '1' } catch { return false } })()
const listeners = new Set()

function audio() {
  if (muted) return null
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext
    if (!AC) return null
    ctx = new AC()
    master = ctx.createGain()
    master.gain.value = 0.55
    master.connect(ctx.destination)
  }
  if (ctx.state === 'suspended') ctx.resume()
  return ctx
}

export const isMuted = () => muted
export function setMuted(m) {
  muted = m
  try { localStorage.setItem(MUTE_KEY, m ? '1' : '0') } catch { /* private mode */ }
  listeners.forEach((f) => f(m))
}
export function onMuteChange(f) { listeners.add(f); return () => listeners.delete(f) }

function buzz(pattern) {
  if (muted) return
  try { navigator.vibrate?.(pattern) } catch { /* not supported (iOS) */ }
}

// One oscillator note with a fast attack and exponential decay.
function tone(freq, { at = 0, dur = 0.12, type = 'sine', vol = 0.3, slide = 0 } = {}) {
  const a = audio()
  if (!a) return
  const t = a.currentTime + at
  const o = a.createOscillator()
  const g = a.createGain()
  o.type = type
  o.frequency.setValueAtTime(freq, t)
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), t + dur)
  g.gain.setValueAtTime(0.0001, t)
  g.gain.exponentialRampToValueAtTime(vol, t + 0.006)
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  o.connect(g).connect(master)
  o.start(t)
  o.stop(t + dur + 0.02)
}

// A short filtered noise burst: the "tap" of a key.
let noiseBuf = null
function click(freq, vol, dur = 0.035) {
  const a = audio()
  if (!a) return
  if (!noiseBuf) {
    noiseBuf = a.createBuffer(1, Math.floor(a.sampleRate * 0.06), a.sampleRate)
    const d = noiseBuf.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length)
  }
  const t = a.currentTime
  const src = a.createBufferSource()
  src.buffer = noiseBuf
  const f = a.createBiquadFilter()
  f.type = 'bandpass'
  f.frequency.value = freq
  f.Q.value = 3
  const g = a.createGain()
  g.gain.setValueAtTime(vol, t)
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  src.connect(f).connect(g).connect(master)
  src.start(t)
  src.stop(t + dur + 0.01)
}

// C major-ish ladder for rising "hit" arpeggios.
const LADDER = [523.25, 659.25, 783.99, 1046.5, 1318.5, 1568]

export const sfx = {
  // Each letter: a soft tap that climbs a little as the word gets longer.
  key(len = 1) {
    click(1900 + Math.min(len, 14) * 70 + Math.random() * 180, 0.32)
    tone(380 + Math.min(len, 14) * 18, { dur: 0.04, type: 'triangle', vol: 0.05 })
    buzz(4)
  },
  del() {
    click(900 + Math.random() * 120, 0.26)
  },
  tap() {
    click(1400, 0.3, 0.05)
    buzz(6)
  },
  wrong() {
    tone(150, { dur: 0.22, type: 'square', vol: 0.12, slide: 0.6 })
    tone(98, { at: 0.02, dur: 0.26, type: 'sine', vol: 0.35, slide: 0.7 })
    buzz([30, 40, 30])
  },
  // score 0 = time out; otherwise more notes and a brighter top for rarer answers.
  hit(score) {
    if (!score) {
      tone(330, { dur: 0.25, type: 'triangle', vol: 0.18, slide: 0.5 })
      buzz(60)
      return
    }
    const steps = score >= 100 ? 6 : score >= 85 ? 4 : score >= 60 ? 3 : 2
    for (let i = 0; i < steps; i++) {
      tone(LADDER[i], { at: i * 0.07, dur: 0.18, type: 'triangle', vol: 0.22 })
    }
    if (score >= 100) {
      tone(LADDER[5] * 2, { at: steps * 0.07, dur: 0.5, type: 'sine', vol: 0.12 })
      buzz([20, 50, 20, 50, 60])
    } else buzz(score >= 85 ? [20, 40, 40] : 20)
  },
  // Near miss: two soft questioning notes and a light tap.
  hint() {
    tone(660, { dur: 0.1, type: 'triangle', vol: 0.18 })
    tone(880, { at: 0.09, dur: 0.14, type: 'triangle', vol: 0.16 })
    buzz(12)
  },
  // Lift ride: a soft hum that slides up (or down) over the ride, then the hit plays on arrival.
  climb(dur, up = true) {
    tone(up ? 220 : 330, { dur, type: 'sawtooth', vol: 0.025, slide: up ? 2.2 : 0.45 })
    tone(up ? 110 : 165, { dur, type: 'sine', vol: 0.08, slide: up ? 2.2 : 0.45 })
  },
  tick(urgent) {
    tone(urgent ? 1250 : 880, { dur: 0.05, type: 'square', vol: 0.05 })
    if (urgent) buzz(10)
  },
  count() {
    click(2600, 0.18, 0.02)
  },
}
