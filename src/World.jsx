import { useEffect, useRef } from 'react'

// Pixel-art KL, drawn in code at low resolution and scaled up with crisp pixels.
// World coordinates: y = 0 is street level, positive is up (sky), negative is underground.
// Skyline uses chunky pixel-art proportions (towers ~5-6x taller than wide), heights still
// in real order: Merdeka 118 > Petronas > Exchange 106 > Menara KL.
const SKY_TOP = 300
const BOTTOM = -300
const WORLD_H = SKY_TOP - BOTTOM

const B_LEVELS = [
  { name: 'B1', top: -16 },
  { name: 'B2', top: -52 },
  { name: 'B3', top: -88 },
]
const LEVEL_H = 34
const CONCOURSE = { top: -132, bottom: -176 }
const PLATFORM = { top: -190, floor: -236, pit: -252 }

export const CAMERA = {
  home: 105,
  naik: (p) => 50 + p * 150,
  turun: (p) => 40 - p * 255,
}

// Per-answer lift ride (Cho, 2026-12-09): after each answer a lift climbs from the street to the
// landmark of that answer's tier (the same places the tier labels name), or down into the MRT in
// Turun. Purely a show: the camera returns to the running-score height afterwards.
const RIDE_STOPS = {
  up: { 10: ['shop', 12], 30: ['kl', 62], 60: ['ex', 97], 85: ['pet', 104], 100: ['mer', 172] },
  down: { 10: ['shaft', -6], 30: ['shaft', -32], 60: ['shaft', -104], 85: ['shaft', -152], 100: ['shaft', -222] },
}
const RIDE_COL = { 10: '#c7cfcb', 30: '#ffffff', 60: '#38d27e', 85: '#5b9bff', 100: '#ffc20e' }
export const RIDE_PAN = 0.35 // seconds to swing the camera to the street before the lift moves
export function rideTime(score, dir) {
  const stop = RIDE_STOPS[dir]?.[score]
  if (!stop) return 0
  return 0.9 + 1.9 * (Math.abs(stop[1]) / (dir === 'up' ? 172 : 222))
}
const easeInOut = (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2)

function rng(seed) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// 3x5 pixel font, just what the signs need.
const FONT = {
  B: ['110', '101', '110', '101', '110'],
  M: ['101', '111', '111', '101', '101'],
  R: ['110', '101', '110', '101', '101'],
  T: ['111', '010', '010', '010', '010'],
  1: ['010', '110', '010', '010', '111'],
  2: ['110', '001', '010', '100', '111'],
  3: ['110', '001', '010', '001', '110'],
}

// Landmark x positions, shared with the animation layer.
function layout(W) {
  const cx = Math.floor(W / 2)
  return { cx, kl: cx - 41, pet: cx - 33, ex: cx + 5, mer: cx + 36 }
}

function buildWorld(W) {
  const c = document.createElement('canvas')
  c.width = W
  c.height = WORLD_H
  const g = c.getContext('2d')
  const r = rng(118)
  const row = (y) => SKY_TOP - y
  // fill a rect whose TOP edge is at world y, extending h pixels downward
  const R = (x, yTop, w, h, col) => {
    g.fillStyle = col
    g.fillRect(Math.round(x), row(yTop), Math.round(w), Math.round(h))
  }
  const P = (x, y, col) => R(x, y, 1, 1, col)
  const text = (str, x, yTop, col) => {
    let tx = x
    for (const ch of str) {
      const f = FONT[ch]
      if (f) f.forEach((line, j) => [...line].forEach((b, i) => b === '1' && P(tx + i, yTop - j, col)))
      tx += 4
    }
  }
  const windows = []
  const L = layout(W)

  // ---- sky: dusk bands with dithered edges ----
  const bands = [
    [0, '#f7a24b'], [16, '#ef8350'], [34, '#d8655e'], [56, '#a94f6f'], [82, '#74427a'],
    [112, '#4b3672'], [148, '#2e2b63'], [190, '#1c2150'], [238, '#121838'],
  ]
  for (let i = 0; i < bands.length; i++) {
    const [y0, col] = bands[i]
    const y1 = i + 1 < bands.length ? bands[i + 1][0] : SKY_TOP
    R(0, y1, W, y1 - y0, col)
    if (i > 0) {
      const below = bands[i - 1][1]
      for (let x = 0; x < W; x += 2) P(x + 1, y0, below)
      for (let x = 0; x < W; x += 2) P(x, y0 - 2, col)
    }
  }
  for (let i = 0; i < W * 0.9; i++) {
    const y = 140 + r() * (SKY_TOP - 140)
    P(r() * W, y, r() < 0.2 ? '#ffffff' : '#9aa6d8')
  }

  // ---- background filler buildings ----
  for (let x = -3; x < W; ) {
    const w = 7 + Math.floor(r() * 9)
    const h = 12 + Math.floor(r() * (r() < 0.2 ? 38 : 20))
    const col = ['#2b2f4a', '#33375a', '#282b40', '#3a3556'][Math.floor(r() * 4)]
    R(x, h, w, h, col)
    R(x, h, w, 1, '#4a4f74')
    for (let wy = 4; wy < h - 2; wy += 3) {
      for (let wx = 1; wx < w - 1; wx += 2) {
        if (r() < 0.3) {
          P(x + wx, wy, '#ffd27a')
          if (r() < 0.15) windows.push([x + wx, wy])
        }
      }
    }
    x += w + Math.floor(r() * 2)
  }

  // ---- Menara KL on Bukit Nanas ----
  {
    const x = L.kl
    for (let y = 0; y < 10; y++) {
      const half = Math.round(Math.sqrt(Math.max(0, 1 - (y / 10) ** 2)) * 13)
      R(x - half, y + 1, half * 2, 1, '#2e6b3c')
      for (let i = -half; i < half; i += 2) if (r() < 0.4) P(x + i, y + 1, '#3f8a4c')
    }
    R(x - 1, 58, 3, 48, '#d9d6cc') // shaft
    R(x - 1, 58, 1, 48, '#f4f1e8')
    // the pod
    R(x - 2, 58, 5, 2, '#d9d6cc')
    R(x - 4, 60, 9, 2, '#ece6d6')
    R(x - 5, 64, 11, 4, '#ece6d6')
    R(x - 5, 63, 11, 2, '#5e86b0')
    R(x - 3, 66, 7, 2, '#ece6d6')
    R(x, 84, 1, 18, '#e8e8e8') // antenna
  }

  // ---- Petronas Twin Towers ----
  const tower = (x) => {
    // [from y, to y, width] stepped setbacks, then pinnacle
    const steps = [[0, 60, 14], [60, 70, 12], [70, 77, 10], [77, 81, 8], [81, 84, 6]]
    for (const [y0, y1, w] of steps) {
      const ox = x + (14 - w) / 2
      R(ox, y1, w, y1 - y0, '#c4ccd6')
      for (let sx = 1; sx < w; sx += 2) R(ox + sx, y1, 1, y1 - y0, '#8f9bab')
      R(ox, y1, 1, y1 - y0, '#e9eef4')
      for (let wy = y0 + 4; wy < y1 - 1; wy += 4) R(ox, wy, w, 1, '#aeb8c4') // floor bands
      for (let wy = y0 + 5; wy < y1 - 2; wy += 6) windows.push([ox + 2 + Math.floor(r() * (w - 3)), wy])
    }
    R(x + 6, 97, 2, 13, '#dfe5ec') // pinnacle
    R(x + 5, 90, 4, 2, '#dfe5ec')
  }
  tower(L.pet)
  tower(L.pet + 20)
  R(L.pet + 14, 36, 6, 2, '#aab4c0') // skybridge
  for (let i = 0; i < 3; i++) { P(L.pet + 14 + i, 32 + i, '#8f9bab'); P(L.pet + 19 - i, 32 + i, '#8f9bab') }

  // ---- Exchange 106 ----
  {
    const x = L.ex
    R(x, 88, 16, 88, '#1f3b57')
    R(x, 88, 2, 88, '#3d6488')
    for (let y = 4; y < 85; y += 3) for (let i = 3; i < 15; i += 2) if (r() < 0.3) { P(x + i, y, '#9cc7ee'); if (r() < 0.1) windows.push([x + i, y]) }
    R(x + 2, 92, 12, 4, '#2c4d6d')
    R(x + 7, 98, 2, 6, '#2c4d6d')
  }

  // ---- Merdeka 118: slender faceted glass column, crystal crown, long spire ----
  {
    const x = L.mer
    const bodyTop = 96 // straight-ish faceted body
    const crownTop = 120 // facets converge to a point
    const halfAt = (y) => {
      if (y < bodyTop) return 10 - 3 * Math.pow(y / bodyTop, 1.6) // very gentle taper
      const t = (y - bodyTop) / (crownTop - bodyTop)
      return Math.max(0.5, 7 * (1 - t))
    }
    const tri = (v) => Math.abs(((v % 2) + 2) % 2 - 1) // triangle wave 0..1
    for (let y = 0; y < crownTop; y++) {
      const half = halfAt(y)
      const x0 = Math.round(x - half)
      const x1 = Math.round(x + half)
      // two long zig-zag seams make the tall diamond facets of the facade
      const seamA = x - half * 0.15 + (tri(y / 26) - 0.5) * half * 0.9
      const seamB = x + half * 0.55 + (tri(y / 26 + 0.5) - 0.5) * half * 0.5
      for (let px = x0; px < x1; px++) {
        let col
        if (px < seamA) col = '#6f9ad0' // lit facet (sun side)
        else if (px < seamB) col = '#3f669c'
        else col = '#264673' // shaded facet
        if (Math.abs(px - seamA) < 0.6 || Math.abs(px - seamB) < 0.6) col = '#9cc0ea' // glass seam glint
        P(px, y + 1, col)
      }
      P(x0, y + 1, '#b9d4f2') // left edge highlight
      if (y < bodyTop && y % 6 === 0 && r() < 0.5) windows.push([x0 + 2 + Math.floor(r() * Math.max(1, x1 - x0 - 3)), y + 1])
    }
    // podium
    R(x - 14, 6, 28, 6, '#2b3f5c')
    R(x - 14, 6, 28, 1, '#4b6a90')
    R(x, 148, 1, 28, '#e6edf3') // spire
  }

  // ---- shophouses at street level ----
  const facades = ['#e9c46a', '#f4a261', '#8ecae6', '#e5989b', '#b5e48c', '#fdf0d5', '#cdb4db']
  for (let x = 0; x < W; x += 8) {
    const col = facades[Math.floor(r() * facades.length)]
    R(x, 12, 8, 12, col)
    R(x, 13, 8, 2, '#8a4a32')
    R(x + 2, 9, 1, 2, '#3b4a5a')
    R(x + 5, 9, 1, 2, '#3b4a5a')
    R(x + 1, 4, 6, 4, '#2a2320')
  }

  // ---- elevated LRT guideway over the street ----
  R(0, 22, W, 2, '#a3acb6')
  R(0, 20, W, 1, '#6b7280')
  for (let x = 5; x < W; x += 22) {
    R(x, 20, 2, 20, '#8b939c')
    R(x - 1, 20, 4, 1, '#6b7280')
  }

  // ---- street ----
  R(0, 0, W, 1, '#bdb5a4')
  R(0, -1, W, 6, '#3b3b3e')
  for (let x = 0; x < W; x += 6) R(x, -4, 3, 1, '#f2d16b')
  R(0, -7, W, 1, '#bdb5a4')

  // ---- earth ----
  R(0, -8, W, -BOTTOM - 8, '#4a3628')
  for (let i = 0; i < W * 50; i++) {
    const y = -8 - r() * (-BOTTOM - 8)
    P(r() * W, y, y < -120 ? '#3a332e' : '#3d2c20')
  }

  // ---- basement parking ----
  const carCols = ['#d62828', '#f1faee', '#457b9d', '#2a2a2a', '#c0c0c0', '#e9c46a', '#6a994e']
  for (const lv of B_LEVELS) {
    const fy = lv.top - LEVEL_H // floor
    R(0, lv.top, W, 4, '#8b8d8f')
    R(0, lv.top - 4, W, LEVEL_H - 4, '#565b60')
    R(0, fy + 2, W, 2, '#7c8084')
    for (let x = 4; x < W; x += 24) {
      R(x, lv.top - 4, 3, LEVEL_H - 6, '#9a9c9e')
      R(x, lv.top - 16, 3, 2, '#e6b800')
      R(x, lv.top - 18, 3, 1, '#1d1d1d')
    }
    for (let x = 10; x < W - 10; x += 12) {
      if (r() < 0.75) {
        const col = carCols[Math.floor(r() * carCols.length)]
        R(x + 2, fy + 8, 6, 2, col)
        R(x, fy + 6, 10, 3, col)
        R(x + 3, fy + 8, 1, 1, '#9ad1f0')
        R(x + 6, fy + 8, 1, 1, '#9ad1f0')
        P(x + 2, fy + 3, '#111')
        P(x + 7, fy + 3, '#111')
      }
      R(x - 1, fy + 3, 1, 2, '#f2d16b')
    }
    R(L.cx - 7, lv.top - 7, 13, 9, '#1d4ed8')
    text(lv.name, L.cx - 4, lv.top - 9, '#ffffff')
  }

  // ---- MRT concourse ----
  R(0, CONCOURSE.top, W, 4, '#8b8d8f')
  R(0, CONCOURSE.top - 4, W, CONCOURSE.top - CONCOURSE.bottom - 4, '#ddd6c6')
  for (let x = 0; x < W; x += 5) for (let y = CONCOURSE.top - 6; y > CONCOURSE.bottom; y -= 5) P(x, y, '#c9c1ae')
  R(0, CONCOURSE.top - 10, W, 3, '#0b8a4a')
  R(0, CONCOURSE.bottom + 2, W, 2, '#9b9384')
  for (let x = 8; x < W - 8; x += 10) {
    R(x, CONCOURSE.bottom + 9, 2, 7, '#6b7280')
    R(x + 2, CONCOURSE.bottom + 7, 3, 1, '#ef4444')
  }
  R(L.cx - 8, CONCOURSE.top - 14, 15, 9, '#0b8a4a')
  text('MRT', L.cx - 6, CONCOURSE.top - 16, '#ffffff')
  for (let i = 0; i < 16; i++) R(W - 26 + i, CONCOURSE.bottom - i, 3, 2, i % 2 ? '#9ca3af' : '#6b7280')

  // ---- MRT platform ----
  R(0, PLATFORM.top, W, PLATFORM.top - PLATFORM.pit, '#cfc8b6')
  R(0, PLATFORM.top - 6, W, 3, '#0b8a4a')
  for (let x = 3; x < W; x += 16) R(x, PLATFORM.top - 14, 10, 5, '#f5f5f4')
  R(0, PLATFORM.floor, W, 4, '#9a9384')
  R(0, PLATFORM.floor - 4, W, PLATFORM.floor - PLATFORM.pit - 4, '#1b1b1d')
  R(0, PLATFORM.pit + 3, W, 1, '#8d8d8d')
  R(0, PLATFORM.pit + 1, W, 1, '#8d8d8d')

  return { canvas: c, windows }
}

// Crowd on the platform (that's where "everyone" is).
function makeCrowd(W) {
  const r = rng(7)
  const people = []
  const shirts = ['#e63946', '#f1faee', '#457b9d', '#1d3557', '#ffb703', '#2a9d8f', '#e76f51', '#8338ec']
  const skins = ['#f1c27d', '#c68642', '#8d5524', '#e0ac69']
  for (let x = 1; x < W - 1; x += 2) {
    if (r() < 0.6) people.push({ x, shirt: shirts[Math.floor(r() * 8)], skin: skins[Math.floor(r() * 4)], ph: r() * 6 })
  }
  return people
}

// Fireworks palette: KL New Year's Eve, but pixel.
const SPARKS = ['#ffd166', '#ff5d8f', '#7ae0ff', '#ffffff', '#b8f35b', '#ff9f43']

export default function World({ target, burst, ride }) {
  const ref = useRef(null)
  const targetRef = useRef(target)
  const rideRef = useRef(null) // { s, dir, at (s), camFrom, arrived }
  useEffect(() => {
    rideRef.current = ride && RIDE_STOPS[ride.dir]?.[ride.s] ? { ...ride, at: null, camFrom: null, arrived: false } : null
  }, [ride])
  const burstsRef = useRef([]) // pending firework requests {t, at}
  useEffect(() => { targetRef.current = target }, [target])
  useEffect(() => {
    if (burst) burstsRef.current.push({ t: burst.t, at: performance.now() / 1000 })
  }, [burst])
  // dev-only handle for eyeballing camera spots and fireworks; stripped from prod builds
  useEffect(() => {
    if (!import.meta.env.DEV) return
    window.__world = { cam: (v) => { targetRef.current = v }, burst: (t) => burstsRef.current.push({ t }) }
    return () => { delete window.__world }
  }, [])

  useEffect(() => {
    const cv = ref.current
    const ctx = cv.getContext('2d')
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    let W, H, world, crowd, raf, cam = targetRef.current, last = performance.now(), acc = 0
    const r = rng(3)
    const sparks = [] // live firework particles in world coords
    const clouds = Array.from({ length: 8 }, (_, i) => ({ x: r() * 200, y: 30 + i * 32 + r() * 14, w: 8 + Math.floor(r() * 12), v: 0.8 + r() * 1.8 }))

    function resize() {
      // ~100 art pixels across a phone: chunky, readable pixel art
      const s = Math.min(8, Math.max(3, Math.round(Math.min(window.innerWidth, 900) / 100)))
      W = Math.ceil(window.innerWidth / s)
      H = Math.ceil(window.innerHeight / s)
      cv.width = W
      cv.height = H
      world = buildWorld(W)
      crowd = makeCrowd(W)
      ctx.imageSmoothingEnabled = false
    }
    resize()
    window.addEventListener('resize', resize)

    const anchor = () => Math.round(H * 0.5)
    const toScreen = (y) => anchor() - (y - cam)

    function frame(now) {
      raf = requestAnimationFrame(frame)
      const dt = Math.min(0.1, (now - last) / 1000)
      last = now
      acc += dt
      if (acc < 1 / 30 && !reduce) return
      const step = acc
      acc = 0
      const t = now / 1000
      const tgt = targetRef.current
      const L0 = layout(W)
      let car = null // lift car this frame: { x, y, moving }
      const rd = rideRef.current
      if (rd && !reduce) {
        if (rd.at === null) { rd.at = t; rd.camFrom = cam }
        const [where, top] = RIDE_STOPS[rd.dir][rd.s]
        const dur = rideTime(rd.s, rd.dir)
        const e = t - rd.at
        const p = easeInOut(Math.min(1, Math.max(0, (e - RIDE_PAN) / dur)))
        const y0 = rd.dir === 'up' ? 1 : -2
        // lift positions beside each landmark; Merdeka's runs in the gap by Exchange 106 so it stays on a phone screen
        const raw = { shop: L0.cx - 3, kl: L0.kl + 2, ex: L0.ex + 16, pet: L0.pet + 34, mer: L0.mer - 15, shaft: W - 40 }[where]
        const x = Math.min(W - 7, Math.max(2, raw))
        car = { x, y: y0 + (top - y0) * p, moving: p > 0 && p < 1, y0 }
        // keep the car a little below centre going up (so you see where it's heading), above going down
        const follow = car.y + (rd.dir === 'up' ? 1 : -1) * H * 0.12
        const k = easeInOut(Math.min(1, e / RIDE_PAN))
        cam = rd.camFrom + (follow - rd.camFrom) * k
        if (p >= 1 && !rd.arrived) {
          rd.arrived = true
          if (rd.s >= 85) burstsRef.current.push({ t: rd.s })
          if (rd.s >= 100) rd.flash = t
        }
      } else {
        cam = reduce ? tgt : cam + (tgt - cam) * Math.min(1, step * 2.2)
      }
      const topRow = Math.round(SKY_TOP - cam - anchor())
      ctx.fillStyle = '#121838'
      ctx.fillRect(0, 0, W, H)
      ctx.drawImage(world.canvas, 0, topRow, W, H, 0, 0, W, H)

      const P = (x, y, col) => { ctx.fillStyle = col; ctx.fillRect(Math.round(x), Math.round(toScreen(y)), 1, 1) }
      const RR = (x, yTop, w, h, col) => { ctx.fillStyle = col; ctx.fillRect(Math.round(x), Math.round(toScreen(yTop)), w, h) }
      const visible = (y, pad = 30) => toScreen(y) > -pad && toScreen(y) < H + pad
      const L = layout(W)

      for (const c of clouds) {
        if (!visible(c.y)) continue
        const x = ((c.x + (reduce ? 0 : t * c.v)) % (W + 40)) - 20
        RR(x, c.y, c.w, 2, 'rgba(255,214,190,0.55)')
        RR(x + 2, c.y + 1, c.w - 5, 1, 'rgba(255,230,210,0.6)')
      }

      const tick = Math.floor(t * 1.5)
      world.windows.forEach(([x, y], i) => {
        if (!visible(y, 2)) return
        if (((i * 7919 + tick * 104729) % 11) === 0) P(x, y, '#3a3556')
        else if (((i * 31 + tick * 17) % 13) === 0) P(x, y, '#fff6c8')
      })

      if (Math.floor(t * 1.2) % 2 === 0) {
        P(L.mer, 149, '#ff3b3b')
        P(L.kl, 85, '#ff3b3b')
        P(L.pet + 6, 98, '#ff3b3b')
        P(L.pet + 26, 98, '#ff3b3b')
      }

      // KL Tower pod: a light running round the observation deck
      if (visible(63)) P(L.kl - 5 + (Math.floor(t * 8) % 11), 63, '#ffe08a')

      if (!reduce) {
        // shooting star now and then, high up
        const ss = t % 11
        if (ss < 0.6 && visible(270)) {
          const sx = (Math.floor(t / 11) * 37) % W
          for (let k = 0; k < 5; k++) P(sx + ss * 60 - k, 280 - ss * 20 + k * 0.4, k ? 'rgba(255,255,255,0.5)' : '#fff')
        }
        // plane with blinking nav lights
        const pl = t % 28
        if (pl < 16 && visible(232)) {
          const x = -12 + (pl / 16) * (W + 24)
          RR(x, 232, 7, 1, '#d7dde6')
          RR(x + 1, 233, 2, 1, '#d7dde6')
          RR(x + 3, 231, 2, 1, '#b8c0cc')
          if (Math.floor(t * 3) % 2) { P(x + 6, 232, '#ff4d4d'); P(x, 232, '#5dff8a') }
        }
        // flock of birds heading home
        const bf = t % 19
        if (bf < 10 && visible(118)) {
          const flap = Math.floor(t * 5) % 2
          for (let k = 0; k < 5; k++) {
            const x = W + 10 - (bf / 10) * (W + 30) + k * 4 + (k % 2) * 2
            const y = 118 + Math.abs(2 - k) * 2 + Math.sin(t * 2 + k) * 1
            if (flap) { P(x, y, '#1c1530'); P(x + 1, y + 1, '#1c1530'); P(x + 2, y, '#1c1530') }
            else RR(x, y, 3, 1, '#1c1530')
          }
        }
      }

      // LRT train gliding along the guideway
      if (visible(24)) {
        const lp = reduce ? 4 : t % 16
        if (lp < 9) {
          const x = -30 + (lp / 9) * (W + 40)
          RR(x, 27, 26, 5, '#f1f5f9')
          RR(x, 24, 26, 1, '#1d4ed8')
          for (let wx = 2; wx < 24; wx += 4) RR(x + wx, 26, 2, 2, '#1f2a3a')
          RR(x + 12, 27, 1, 5, '#9aa3ad') // gap between the two cars
        }
      }

      // street traffic: back lane (right to left) then front lane (left to right)
      if (visible(0)) {
        const lane = (speed, off, w) => ((reduce ? off : t * speed + off) % (W + w + 20)) - w - 10
        // y is the top edge, drawn downward; road runs y -1..-6
        const tx = W - lane(16, 30, 7) // red taxi, back lane
        RR(tx, -1, 7, 2, '#dc2626'); RR(tx + 2, 0, 3, 1, '#f8fafc')
        const mx = W - lane(24, 90, 3) // motorbike, back lane
        RR(mx, -2, 3, 1, '#111827'); P(mx + 1, -1, '#f59e0b')
        const bx = lane(10, 0, 14) // bus, front lane
        RR(bx, -1, 14, 4, '#e11d48'); RR(bx + 2, -2, 10, 1, '#bfe3ff')
        RR(bx + 2, -5, 2, 1, '#111'); RR(bx + 10, -5, 2, 1, '#111')
        const gx = lane(10, (W + 44) / 2, 14) // green e-hailing car, front lane: same pace as the bus, half a lap behind
        RR(gx, -4, 7, 2, '#16a34a'); RR(gx + 2, -3, 3, 1, '#bbf7d0')
        const m2 = lane(27, 140, 3)
        RR(m2, -5, 3, 1, '#1f2937'); P(m2 + 1, -4, '#38bdf8')
      }

      // basement: ceiling lights, one of them dying (every KL car park has one)
      for (const [li, lv] of B_LEVELS.entries()) {
        if (!visible(lv.top - 5, 4)) continue
        for (let x = 14, k = 0; x < W; x += 24, k++) {
          const dying = li === 1 && k === 1 && !reduce && (Math.sin(t * 23) > 0.6 || Math.sin(t * 3.1) > 0.85)
          RR(x, lv.top - 5, 6, 1, dying ? '#5b5f63' : '#fdf6d0')
        }
      }
      // escalator steps moving down
      if (visible(CONCOURSE.bottom - 8, 20)) {
        const step = reduce ? 0 : Math.floor(t * 6)
        for (let i = 0; i < 16; i++) if ((i + step) % 4 === 0) RR(W - 26 + i, CONCOURSE.bottom - i, 3, 1, '#e5e7eb')
      }

      // fireworks: spawn from requests, then simulate
      while (burstsRef.current.length) {
        const req = burstsRef.current.shift()
        const big = req.t >= 100
        const shots = reduce ? 0 : big ? 4 : 1
        for (let b = 0; b < shots; b++) {
          const cxw = big ? L.cx + (b - 1.5) * W * 0.22 : L.pet + 17
          const cyw = cam + H * (0.18 + 0.08 * (b % 2)) // upper part of whatever is on screen
          const col = SPARKS[(b + Math.floor(t)) % SPARKS.length]
          const n = big ? 34 : 22
          for (let k = 0; k < n; k++) {
            const a = (k / n) * Math.PI * 2
            const v = (big ? 26 : 18) * (0.6 + 0.4 * ((k * 7) % 5) / 4)
            sparks.push({ x: cxw, y: cyw, vx: Math.cos(a) * v, vy: Math.sin(a) * v, born: t + b * 0.4, life: 2.4, col })
          }
        }
      }
      for (let i = sparks.length - 1; i >= 0; i--) {
        const sp = sparks[i]
        const age = t - sp.born
        if (age < 0) continue
        if (age > sp.life) { sparks.splice(i, 1); continue }
        const x = sp.x + sp.vx * age
        const y = sp.y + sp.vy * age - 6 * age * age // gravity pulls down (y is up)
        ctx.globalAlpha = 1 - (age / sp.life) ** 2
        const px = age < 0.8 ? 2 : 1 // fat sparks first, fine embers after
        ctx.fillStyle = age < 0.15 ? '#ffffff' : sp.col
        ctx.fillRect(Math.round(x), Math.round(toScreen(y)), px, px)
        ctx.globalAlpha = 1
      }

      if (visible(PLATFORM.floor, 50)) {
        const cycle = 12
        const ph = reduce ? 4 : t % cycle
        const len = Math.max(W + 20, 110)
        let tx
        if (ph < 3) tx = W - (1 - (1 - ph / 3) ** 2) * (W + 10) // slows into the station
        else if (ph < 7) tx = -10
        else if (ph < 9) tx = -10 - ((ph - 7) / 2) ** 2 * (len + 20)
        else tx = W + 20
        if (tx < W) {
          const ty = PLATFORM.floor + 18
          RR(tx, ty, len, 34, '#e5e7eb')
          RR(tx, ty - 2, len, 2, '#0b8a4a')
          for (let wx = tx + 3; wx < tx + len - 5; wx += 8) RR(wx, ty - 5, 5, 6, '#2b3a4a')
          RR(tx, ty - 20, len, 2, '#0b8a4a')
        }
        RR(0, PLATFORM.floor, W, 4, '#9a9384')
        RR(0, PLATFORM.floor, W, 1, '#f2d16b')
        for (const p of crowd) {
          const bob = reduce ? 0 : Math.floor((t * 2 + p.ph) % 4) === 0 ? 1 : 0
          const fy = PLATFORM.floor + 1
          RR(p.x, fy + 7 + bob, 1, 2, p.skin)
          RR(p.x, fy + 5 + bob, 1, 3, p.shirt)
          RR(p.x, fy + 2 + bob, 1, 3, '#1f2937')
        }
      }

      if (car) {
        const col = RIDE_COL[rd.s]
        const up = rd.dir === 'up'
        // guide rail along the building, cable from the car
        ctx.globalAlpha = 0.35
        RR(car.x + 2, up ? car.y : car.y0, 1, Math.abs(car.y - car.y0), '#ffffff')
        ctx.globalAlpha = 0.25
        RR(car.x - 1, car.y + 2, 7, 8, col) // glow
        ctx.globalAlpha = 1
        RR(car.x, car.y + 1, 5, 6, '#1b2430') // car body: dark frame, lit glass, coloured roof
        RR(car.x + 1, car.y, 3, 4, '#fff6c8')
        RR(car.x, car.y + 1, 5, 1, col)
        if (car.moving && rd.s >= 60) {
          // speed streaks trailing the car
          for (let k = 0; k < 3; k++) {
            const ly = up ? car.y - 8 - k * 4 - ((t * 40) % 4) : car.y + 4 + k * 4 + ((t * 40) % 4)
            ctx.globalAlpha = 0.6 - k * 0.18
            RR(car.x + (k % 2 ? 0 : 4), ly, 1, 3, col)
          }
          ctx.globalAlpha = 1
        }
      }
      if (rd?.flash) {
        const a = 1 - (t - rd.flash) / 0.6
        if (a > 0) {
          ctx.globalAlpha = a * 0.8
          ctx.fillStyle = '#fff8dc'
          ctx.fillRect(0, 0, W, H)
          ctx.globalAlpha = 1
        }
      }
    }
    raf = requestAnimationFrame(frame)
    const onVis = () => { if (document.hidden) cancelAnimationFrame(raf); else { last = performance.now(); raf = requestAnimationFrame(frame) } }
    document.addEventListener('visibilitychange', onVis)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', resize)
      document.removeEventListener('visibilitychange', onVis)
    }
  }, [])

  return <canvas ref={ref} className="world" aria-hidden="true" />
}
