// Game feel: tiny synthesized sounds + phone vibration. No audio files to download.
// The AudioContext is created on the first tap/keypress (browsers block audio before that).

const MUTE_KEY = 'tekalahh:muted'
const MUSIC_KEY = 'tekalahh:music-off'
let ctx = null
let master = null
let muted = (() => { try { return localStorage.getItem(MUTE_KEY) === '1' } catch { return false } })()
let musicOff = (() => { try { return localStorage.getItem(MUSIC_KEY) === '1' } catch { return false } })()
const listeners = new Set()
const musicListeners = new Set()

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

// Background music has its own switch; the main mute still silences everything.
export const isMusicOn = () => !musicOff
export function setMusicOn(on) {
  musicOff = !on
  try { localStorage.setItem(MUSIC_KEY, on ? '0' : '1') } catch { /* private mode */ }
  musicListeners.forEach((f) => f(on))
}
export function onMusicChange(f) { musicListeners.add(f); return () => musicListeners.delete(f) }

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

// ---- background ambience (Cho, 2026-12-12) ----
// A slow, quiet lo-fi pad (four soft voices) with a warm low-pass that breathes, and now and then a
// short bell phrase through an echo. All synthesized: no audio file to download on mobile data.
// Built so it doesn't loop: the next chord is picked at random from the ones that sound good after
// the current one, each chord lasts 10-20 s, the filter is moved by two slow LFOs at unrelated rates,
// and the bells play random short phrases with uneven gaps. Starts on the first tap (browsers block
// audio before that), follows the mute and music buttons, and fades out while the tab is hidden.
const CHORDS = [
  [146.83, 185.0, 220.0, 277.18], // 0 Dmaj7
  [123.47, 146.83, 185.0, 220.0], // 1 Bm7
  [98.0, 123.47, 146.83, 185.0], // 2 Gmaj7
  [110.0, 146.83, 164.81, 185.0], // 3 A6sus
  [164.81, 196.0, 246.94, 293.66], // 4 Em7
  [92.5, 138.59, 164.81, 220.0], // 5 F#m7
  [98.0, 146.83, 220.0, 246.94], // 6 Gadd9
  [110.0, 164.81, 196.0, 293.66], // 7 A7sus4
]
// Which chords may follow each one (all in D major, so any path sounds fine).
const NEXT = [[1, 2, 4, 5, 6], [2, 4, 6], [3, 0, 5, 7], [0, 1], [7, 3, 2], [1, 2, 6], [3, 0, 7], [3, 0]]
const BELLS = [587.33, 659.25, 739.99, 880.0, 987.77, 1174.66, 1318.51] // D major pentatonic, up high
const AMB_VOL = 0.07 // the whole ambience bed, under master (sfx stay on top)
const rand = (lo, hi) => lo + Math.random() * (hi - lo)
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)]
let amb = null

function ambStart() {
  const a = audio()
  if (!a || amb) return
  const out = a.createGain()
  out.gain.setValueAtTime(0.0001, a.currentTime)
  out.gain.exponentialRampToValueAtTime(AMB_VOL, a.currentTime + 4) // slow fade in
  out.connect(master)

  const lp = a.createBiquadFilter()
  lp.type = 'lowpass'
  lp.frequency.value = 650
  lp.Q.value = 0.4
  lp.connect(out)
  // Two LFOs at unrelated rates (~20 s and ~73 s): the filter's movement takes ages to repeat.
  const nodes = []
  for (const [rate, depth] of [[0.05, 180], [0.0137, 160]]) {
    const lfo = a.createOscillator()
    lfo.frequency.value = rate
    const amt = a.createGain()
    amt.gain.value = depth
    lfo.connect(amt).connect(lp.frequency)
    lfo.start()
    nodes.push(lfo)
  }

  const voices = CHORDS[0].map((f, i) => {
    const g = a.createGain()
    g.gain.value = 0.16
    g.connect(lp)
    const o1 = a.createOscillator()
    const o2 = a.createOscillator()
    o1.type = 'sine'
    o2.type = 'triangle'
    o1.frequency.value = f
    o2.frequency.value = f
    o2.detune.value = i % 2 ? 7 : -7 // slight chorus
    const g2 = a.createGain()
    g2.gain.value = 0.35
    o1.connect(g)
    o2.connect(g2).connect(g)
    o1.start()
    o2.start()
    nodes.push(o1, o2)
    return { o1, o2, g }
  })

  // echo for the bells
  const delay = a.createDelay(1)
  delay.delayTime.value = 0.42
  const fb = a.createGain()
  fb.gain.value = 0.38
  const dlp = a.createBiquadFilter()
  dlp.type = 'lowpass'
  dlp.frequency.value = 1800
  delay.connect(dlp).connect(fb).connect(delay)
  dlp.connect(out)
  const bellBus = a.createGain()
  bellBus.gain.value = 1
  bellBus.connect(out)
  bellBus.connect(delay)

  const note = (freq, at, dur, vol, dest) => {
    const o = a.createOscillator()
    const g = a.createGain()
    o.type = 'sine'
    o.frequency.value = freq
    g.gain.setValueAtTime(0.0001, at)
    g.gain.exponentialRampToValueAtTime(vol, at + 0.03)
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur)
    o.connect(g).connect(dest)
    o.start(at)
    o.stop(at + dur + 0.1)
  }

  let chord = 0
  const timers = { change: 0, bell: 0 }
  const change = () => {
    chord = pick(NEXT[chord])
    const t = a.currentTime
    voices.forEach(({ o1, o2, g }, i) => {
      o1.frequency.setTargetAtTime(CHORDS[chord][i], t, 1.2) // glide, no hard cut
      o2.frequency.setTargetAtTime(CHORDS[chord][i], t, 1.2)
      g.gain.setTargetAtTime(rand(0.11, 0.2), t, 2) // each chord voiced a little differently
    })
    if (Math.random() < 0.4 && !document.hidden) note(CHORDS[chord][0] < 120 ? CHORDS[chord][0] : CHORDS[chord][0] / 2, t + 0.3, 4, 0.35, lp) // soft low root (kept above ~70 Hz, phone speakers lose anything lower)
    timers.change = setTimeout(change, rand(10000, 20000))
  }
  timers.change = setTimeout(change, rand(10000, 20000))

  // A short phrase: 1-4 notes walking up or down the scale, sometimes an octave lower.
  const bell = () => {
    if (amb && !document.hidden) {
      const n = pick([1, 1, 2, 2, 3, 4])
      const low = Math.random() < 0.2 ? 0.5 : 1
      let idx = Math.floor(Math.random() * BELLS.length)
      let at = a.currentTime + 0.05
      for (let k = 0; k < n; k++) {
        note(BELLS[idx] * low, at, rand(1.8, 3), rand(0.14, 0.22), bellBus)
        idx = Math.min(BELLS.length - 1, Math.max(0, idx + pick([-2, -1, -1, 1, 1, 2])))
        at += rand(0.3, 0.7)
      }
    }
    const rest = Math.random() < 0.2 ? rand(18000, 30000) : rand(6000, 15000) // now and then a long quiet
    timers.bell = setTimeout(bell, rest)
  }
  timers.bell = setTimeout(bell, 3000)
  amb = { out, nodes, timers }
}

function ambStop() {
  if (!amb || !ctx) { amb = null; return }
  const { out, nodes, timers } = amb
  amb = null
  clearTimeout(timers.change)
  clearTimeout(timers.bell)
  const t = ctx.currentTime
  out.gain.cancelScheduledValues(t)
  out.gain.setTargetAtTime(0.0001, t, 0.25)
  nodes.forEach((n) => { try { n.stop(t + 1.5) } catch { /* already stopped */ } })
  setTimeout(() => out.disconnect(), 1800)
}

function ambVisible() {
  if (!amb || !ctx) return
  const t = ctx.currentTime
  amb.out.gain.cancelScheduledValues(t)
  amb.out.gain.setTargetAtTime(document.hidden ? 0.0001 : AMB_VOL, t, document.hidden ? 0.2 : 1)
}

export const ambience = {
  // Call once at startup: begins on the first tap/key, then follows mute and tab visibility.
  init() {
    // iOS 17+: respect the silent switch and mix with the player's own music instead of stopping it.
    try { if (navigator.audioSession) navigator.audioSession.type = 'ambient' } catch { /* unsupported */ }
    let started = false // nothing plays before the first tap/key (browsers block it anyway)
    const sync = () => (started && !muted && !musicOff ? ambStart() : ambStop())
    const go = () => { started = true; sync() }
    window.addEventListener('pointerdown', go, { once: true })
    window.addEventListener('keydown', go, { once: true })
    document.addEventListener('visibilitychange', ambVisible)
    onMuteChange(sync)
    onMusicChange(sync)
  },
}
