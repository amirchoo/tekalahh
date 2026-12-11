import { STAGES, stageAt } from './lib/game.js'

// Naik climb (Cho, 2026-12-09): the running total is an altitude. One building fills the screen at a
// time (mamak shophouse -> flats -> Menara KL -> Exchange 106 -> Petronas -> Merdeka 118); a little
// climber scales its face, and on reaching the roof leaps across to the next, taller one.
// World coords: y = 0 is the street, up is positive; one point of score = PX art pixels.
export const PX = 1.6
const JUMP = 0.65 // seconds for the leap between buildings
const LEAD = 0.2 // the answer's thump lands before the climber moves
const LAST = STAGES.length - 1
const ROOF = STAGES.map((s) => Math.round(s.to * PX))
const BOT = -110 // every building canvas reaches this far below the street
const TIER_COL = { 0: '#ff8a8f', 10: '#c7cfcb', 30: '#38d27e', 60: '#ff6a5c', 85: '#a98bff', 100: '#ffc20e' }
const SHAKE = { 10: 1, 30: 1.2, 60: 1.8, 85: 2.4, 100: 3.4 } // arrival shake, in art pixels
const SPARKS = ['#ffd166', '#ff5d8f', '#7ae0ff', '#ffffff', '#b8f35b', '#ff9f43']
const ease = (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2)

// Phases of one ride: climb to the roof, leap, climb the next... Shared with App for timing.
// Turun rides go the other way (to < from): climb down a face to the height of the next, shorter
// roof, leap down onto it, climb down that one... A jump phase carries k to k + dk.
export function ridePlan(from, to) {
  const ph = []
  let a = from
  let t = LEAD
  let k = stageAt(from)
  const climb = (b) => {
    const d = 0.35 + (Math.abs(b - a) / 100) * 1.5
    ph.push({ kind: 'climb', k, t0: t, d, a, b })
    t += d
    a = b
  }
  const leap = (dk) => {
    ph.push({ kind: 'jump', k, dk, t0: t, d: JUMP, a })
    t += JUMP
    k += dk
  }
  if (to >= from) {
    while (a < to - 1e-6) {
      if (a >= STAGES[k].to) {
        if (k === LAST) break
        leap(1)
        continue
      }
      climb(Math.min(to, STAGES[k].to))
    }
  } else {
    // standing on a roof (or the summit) you climb down that building; level with the next roof, leap
    while (a > to + 1e-6) {
      if (k > 0 && a <= STAGES[k].from + 1e-6) { leap(-1); continue }
      climb(Math.max(to, k > 0 ? STAGES[k].from : to))
    }
    if (k > 0 && a <= STAGES[k].from + 1e-6 && a > 0) leap(-1) // landed level with a roof: step onto it
  }
  return { ph, dur: ph.length ? t : 0 }
}
export const rideTime = (from, to) => ridePlan(from, to).dur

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

const FONT = {
  M: ['101', '111', '111', '101', '101'],
  A: ['010', '101', '111', '101', '101'],
  K: ['101', '110', '100', '110', '101'],
}

// An offscreen canvas for one building, rows mapped from world y (top) down to BOT.
function art(W, top) {
  const c = document.createElement('canvas')
  c.width = W
  c.height = top - BOT
  const g = c.getContext('2d')
  // fill a rect whose TOP edge is at world y, extending h rows downward
  const R = (x, yTop, w, h, col) => {
    if (w <= 0 || h <= 0) return
    g.fillStyle = col
    g.fillRect(Math.round(x), top - Math.round(yTop), Math.round(w), Math.round(h))
  }
  const P = (x, y, col) => R(x, y, 1, 1, col)
  const text = (str, x, yTop, col) => {
    let tx = x
    for (const ch of str) {
      FONT[ch]?.forEach((line, j) => [...line].forEach((b, i) => b === '1' && P(tx + i, yTop - j, col)))
      tx += 4
    }
  }
  return { c, top, R, P, text, win: [] }
}

function road(A, W, kerb = '#8f8a80') {
  const { R } = A
  R(0, -4, W, 2, kerb)
  R(0, -6, W, 30, '#3b3b3e')
  for (let x = 2; x < W; x += 10) R(x, -20, 5, 1, '#e8e8e8')
  R(0, -36, W, 3, kerb)
  R(0, -39, W, -BOT, '#2a2a2e')
}

// ---- 0: mamak under a row of shophouses ----
function buildMamak(W) {
  const RF = ROOF[0]
  const A = art(W, RF + 60)
  const { R, P } = A
  const r = rng(11)
  const cx = W >> 1
  R(0, 0, W, 1, '#d8ccb4') // kaki lima
  R(0, -1, W, 3, '#b9a98c')
  for (let x = 0; x < W; x += 4) P(x, -2, '#a8987c')
  road(A, W)
  const U = 26
  const facades = ['#e9c46a', '#f4a261', '#8ecae6', '#e5989b', '#b5e48c', '#fdf0d5', '#cdb4db']
  const signs = ['#c1121f', '#1d4ed8', '#f59e0b', '#15803d', '#7c3aed']
  for (let n = -4; n <= 4; n++) {
    const x = cx - 13 + n * U
    if (x > W || x + U < 0) continue
    const mamak = n === 0
    const col = mamak ? '#f1e3b0' : facades[Math.floor(r() * facades.length)]
    R(x, RF - 4, U, RF - 26, col) // upper floors, y 23..60
    R(x, RF - 2, U, 2, '#8a4a32') // cornice
    R(x, RF, U, 2, '#fff3dc') // parapet
    R(x, 42, U, 1, '#8a4a32')
    R(x, 23, U, 1, '#8a4a32')
    for (const wy of [38, 57]) {
      for (const wx of [x + 4, x + 15]) {
        R(wx - 1, wy + 1, 9, 11, '#5a3a2a')
        const lit = r() < 0.45
        R(wx, wy, 7, 9, lit ? '#ffd27a' : '#2b3a4a')
        for (let gx = 1; gx < 7; gx += 2) R(wx + gx, wy, 1, 9, lit ? '#c99a4a' : '#1b2430') // grille
        if (lit && r() < 0.5) A.win.push([wx + 2, wy - 4])
      }
      if (r() < 0.6) { const ax = x + (r() < 0.5 ? 5 : 16); R(ax, wy - 10, 5, 3, '#d0d4d8'); P(ax + 1, wy - 11, '#8a9096') }
    }
    R(x, 22, 2, 22, '#e8dcc0') // five-foot-way pillar
    if (mamak) {
      R(x + 2, 22, U - 2, 6, '#0f7a3a')
      A.text('MAMAK', cx - 10, 21, '#ffd23f')
      R(x + 2, 16, U - 2, 16, '#ffe2a0') // bright inside
      R(x + 3, 16, 8, 1, '#ffffff') // tube light
      R(x + 13, 16, 8, 1, '#ffffff')
      R(x + 4, 12, 8, 1, '#a0522d') // shelf
      for (let i = 0; i < 8; i += 2) P(x + 4 + i, 13, ['#e63946', '#2a9d8f', '#ffb703', '#8338ec'][i / 2])
      R(x + 15, 7, 9, 6, '#c0392b') // counter
      R(x + 15, 7, 9, 1, '#e8e8e8')
      R(x + 3, 15, 7, 5, '#111111') // TV frame (screen animated)
    } else {
      R(x + 2, 22, U - 2, 6, signs[Math.floor(r() * signs.length)])
      for (let i = 4; i < U - 3; i++) if (r() < 0.55) P(x + i, 20 - Math.floor(r() * 3), '#ffffff')
      if (r() < 0.4) {
        R(x + 2, 16, U - 2, 16, '#9aa0a6') // shutter down
        for (let sy = 15; sy > 0; sy -= 2) R(x + 2, sy, U - 2, 1, '#80868c')
      } else {
        R(x + 2, 16, U - 2, 16, '#fff4d6')
        for (const sy of [13, 8]) {
          R(x + 4, sy, U - 7, 1, '#8a5a3a')
          for (let i = 4; i < U - 4; i += 2) if (r() < 0.7) P(x + i, sy + 1, signs[Math.floor(r() * signs.length)])
        }
      }
    }
    // roof clutter
    if (r() < 0.7) { R(x + 15, RF + 8, 7, 6, '#3a7bd5'); R(x + 15, RF + 8, 7, 1, '#6aa0ee'); R(x + 16, RF + 2, 1, 1, '#555'); R(x + 20, RF + 2, 1, 1, '#555') }
    if (r() < 0.6) { R(x + 4, RF + 6, 4, 3, '#d0d0d0'); P(x + 6, RF + 2, '#888'); P(x + 6, RF + 3, '#888') }
  }
  // plastic tables out on the kaki lima
  for (const [tx, a, b] of [[cx - 26, '#d62828', '#2563eb'], [cx - 17, '#2563eb', '#d62828'], [cx + 10, '#d62828', '#d62828'], [cx + 20, '#2563eb', '#2563eb']]) {
    R(tx, 5, 6, 1, '#ececec')
    R(tx + 2, 4, 2, 4, '#cfcfcf')
    R(tx - 2, 3, 2, 1, a); R(tx - 2, 2, 1, 2, a)
    R(tx + 6, 3, 2, 1, b); R(tx + 7, 2, 1, 2, b)
  }
  return A
}

// ---- 1: low-cost flats ----
function buildFlat(W) {
  const RF = ROOF[1]
  const A = art(W, RF + 60)
  const { R, P } = A
  const r = rng(22)
  const cx = W >> 1
  const BW = Math.min(W - 14, 66)
  const x0 = cx - (BW >> 1)
  R(0, 0, W, 1, '#9aa088')
  R(0, -1, W, 3, '#6e7f4f')
  road(A, W)
  R(x0, RF, BW, RF, '#e8e1cf')
  R(x0, RF, 1, RF, '#fff8e6')
  R(x0 + BW - 2, RF, 2, RF, '#bfb6a0')
  const cloth = ['#e63946', '#ffb703', '#2a9d8f', '#ffffff', '#8338ec', '#ff7aa2', '#3a86ff']
  let fl = 0
  for (let fy = 6; fy < RF - 6; fy += 9, fl++) {
    R(x0, fy, BW, 1, fl % 5 === 4 ? '#c75b39' : '#c9c0aa')
    for (let wx = x0 + 3; wx < x0 + BW - 12; wx += 8) {
      const lit = r() < 0.4
      R(wx, fy + 6, 4, 3, lit ? '#ffd27a' : '#3d4a5c')
      if (lit && r() < 0.4) A.win.push([wx + 1, fy + 5])
      if (r() < 0.3) {
        R(wx - 1, fy + 3, 6, 1, '#7a7a7a') // laundry pole
        for (let i = 0; i < 5; i += 2) if (r() < 0.8) R(wx + i - 1, fy + 2, 1, 1 + Math.floor(r() * 2), cloth[Math.floor(r() * cloth.length)])
      } else if (r() < 0.3) R(wx + 4, fy + 3, 2, 2, '#d0d4d8')
    }
  }
  const sx = x0 + BW - 9 // stair core
  R(sx, RF, 6, RF, '#c75b39')
  for (let y = 4; y < RF; y += 4) { P(sx + 1 + ((y / 4) % 2) * 3, y, '#e08a6a'); P(sx + 2, y - 1, '#e08a6a') }
  R(x0 - 1, RF + 2, BW + 2, 2, '#d6cdb6')
  R(x0 + 8, RF + 10, 12, 8, '#3a7bd5')
  R(x0 + 8, RF + 10, 12, 1, '#6aa0ee')
  R(x0 + BW - 18, RF + 9, 10, 7, '#cfc6ae')
  R(x0 + 30, RF + 14, 1, 12, '#9aa0a6')
  return A
}

// ---- 2: Menara KL ----
function buildKL(W) {
  const RF = ROOF[2]
  const A = art(W, RF + 70)
  const { R, P } = A
  const r = rng(33)
  const cx = W >> 1
  for (let y = 0; y < 28; y++) { // Bukit Nanas
    const half = Math.round(Math.sqrt(Math.max(0, 1 - (y / 28) ** 2)) * (W * 0.45))
    R(cx - half, y + 1, half * 2, 1, '#2e6b3c')
    for (let i = -half; i < half; i += 2) if (r() < 0.35) P(cx + i, y + 1, '#3f8a4c')
  }
  R(0, 0, W, 1, '#2e6b3c')
  road(A, W)
  const podB = RF - 38
  R(cx - 4, podB, 8, podB, '#d9d6cc') // shaft
  R(cx - 4, podB, 2, podB, '#f4f1e8')
  R(cx + 2, podB, 2, podB, '#b8b4a8')
  for (let y = 14; y < podB; y += 14) R(cx - 4, y, 8, 1, '#c4c0b4')
  for (let i = 0; i < 10; i++) { // cone under the pod
    const half = Math.round(4 + i * 1.2)
    R(cx - half, podB + 1 + i, half * 2, 1, i % 3 ? '#d9d6cc' : '#c4c0b4')
  }
  const band = (y, half, col) => {
    R(cx - half, y, half * 2, 6, col)
    for (let x = -half + 1; x < half; x += 3) R(cx + x, y, 1, 6, '#3a5f86')
    for (let x = -half + 2; x < half; x += 6) A.win.push([cx + x, y - 2])
  }
  band(podB + 16, 15, '#5e86b0')
  R(cx - 16, podB + 20, 32, 4, '#ece6d6')
  band(podB + 26, 14, '#4f7aa6')
  for (let i = 0; i < 6; i++) R(cx - 14 + i * 1.5, podB + 27 + i, 28 - i * 3, 1, '#ece6d6')
  R(cx - 3, RF, 6, RF - podB - 32, '#ece6d6') // turret
  R(cx - 3, RF, 6, 1, '#ffffff')
  R(cx - 1, RF + 12, 3, 12, '#e8e8e8') // antenna
  R(cx, RF + 50, 1, 38, '#e8e8e8')
  for (const y of [RF + 22, RF + 32]) R(cx - 1, y, 3, 1, '#c8c8c8')
  return A
}

// ---- 3: Exchange 106 ----
function buildEx(W) {
  const RF = ROOF[3]
  const A = art(W, RF + 60)
  const { R, P } = A
  const r = rng(44)
  const cx = W >> 1
  const BW = 36
  const x0 = cx - 18
  const crown = RF - 30
  R(0, 0, W, 1, '#8f8a80')
  road(A, W)
  R(x0, crown, BW, crown, '#1f3b57')
  for (let y = 1; y <= crown; y++) {
    for (let k = 0; k < 4; k++) { // two families of diagonals make the big glass diamonds
      P(x0 + ((y / 2 + k * 9) % BW), y, '#2f5a80')
      P(x0 + BW - 1 - ((y / 2 + k * 9) % BW), y, '#2f5a80')
    }
    if (y % 3 === 0) for (let i = 3; i < BW - 2; i += 2) if (r() < 0.18) { P(x0 + i, y, '#9cc7ee'); if (r() < 0.06) A.win.push([x0 + i, y]) }
  }
  R(x0, crown, 2, crown, '#3d6488')
  for (let y = crown + 1; y <= RF; y++) { // crown: right side folds away
    const w = BW - Math.round((y - crown) * 0.45)
    R(x0, y, w, 1, '#2c5a86')
    for (let i = 2; i < w; i += 3) P(x0 + i, y, '#5d8fc0')
    P(x0, y, '#9cc7ee')
  }
  R(x0, RF, BW - 14, 1, '#bfe0ff')
  R(x0 + 4, RF + 18, 1, 18, '#cfd8e0')
  return A
}

// ---- 4: Petronas Twin Towers ----
function buildPet(W) {
  const RF = ROOF[4]
  const A = art(W, RF + 70)
  const { R } = A
  const r = rng(55)
  const cx = W >> 1
  R(0, 0, W, 1, '#8f8a80')
  road(A, W)
  const tower = (xc, base, rib, hi, near) => {
    const steps = [[0, RF - 55, 22], [RF - 55, RF - 42, 20], [RF - 42, RF - 30, 17], [RF - 30, RF - 20, 14], [RF - 20, RF - 8, 11], [RF - 8, RF, 8]]
    for (const [y0, y1, w] of steps) {
      const ox = Math.round(xc - w / 2)
      R(ox, y1, w, y1 - y0, base)
      for (let sx = 1; sx < w; sx += 2) R(ox + sx, y1, 1, y1 - y0, rib)
      R(ox, y1, 1, y1 - y0, hi)
      for (let wy = y0 + 4; wy < y1 - 1; wy += 4) R(ox, wy, w, 1, rib)
      if (near) for (let wy = Math.max(y0, RF - 260) + 5; wy < y1 - 2; wy += 7) A.win.push([ox + 2 + Math.floor(r() * (w - 3)), wy])
    }
    R(xc - 3, RF + 6, 6, 6, base)
    R(xc - 2, RF + 16, 4, 2, hi)
    R(xc - 2, RF + 26, 4, 2, hi)
    R(xc - 1, RF + 40, 2, 34, hi)
    R(xc, RF + 58, 1, 18, hi)
  }
  tower(cx + 30, '#8f99a6', '#6f7a88', '#b3bcc8', false) // the twin, a step behind
  tower(cx, '#c4ccd6', '#8f9bab', '#e9eef4', true)
  return A
}

// ---- 5: Merdeka 118 ----
function buildMer(W) {
  const RF = ROOF[5]
  const A = art(W, RF + 90)
  const { R, P } = A
  const r = rng(66)
  const cx = W >> 1
  const crownB = RF - 60
  R(0, 0, W, 1, '#8f8a80')
  road(A, W)
  const halfAt = (y) => (y < crownB ? 18 - 5 * Math.pow(y / crownB, 1.6) : 13 - 10 * ((y - crownB) / 60))
  const tri = (v) => Math.abs((((v % 2) + 2) % 2) - 1)
  for (let y = 1; y <= RF; y++) {
    const half = halfAt(y)
    const x0 = Math.round(cx - half)
    const x1 = Math.round(cx + half)
    const seamA = cx - half * 0.15 + (tri(y / 40) - 0.5) * half * 0.9
    const seamB = cx + half * 0.55 + (tri(y / 40 + 0.5) - 0.5) * half * 0.5
    for (let px = x0; px < x1; px++) {
      let col = px < seamA ? '#6f9ad0' : px < seamB ? '#3f669c' : '#264673'
      if (Math.abs(px - seamA) < 0.6 || Math.abs(px - seamB) < 0.6) col = '#9cc0ea'
      P(px, y, col)
    }
    P(x0, y, '#b9d4f2')
    if (y < crownB && y > RF - 300 && y % 6 === 0 && r() < 0.5) A.win.push([x0 + 2 + Math.floor(r() * Math.max(1, x1 - x0 - 3)), y])
  }
  R(cx - 1, RF + 40, 2, 40, '#e6edf3')
  R(cx, RF + 80, 1, 40, '#e6edf3')
  return A
}

function buildHills(W) {
  const c = document.createElement('canvas')
  c.width = W
  c.height = 50
  const g = c.getContext('2d')
  for (let x = 0; x < W; x++) {
    const h = 18 + Math.round(10 * Math.sin((x / W) * Math.PI * 2) + 6 * Math.sin((x / W) * Math.PI * 6 + 1))
    g.fillStyle = '#3a3556'
    g.fillRect(x, 50 - h, 1, h)
    g.fillStyle = '#4a4570'
    g.fillRect(x, 50 - h, 1, 1)
  }
  return c
}

function buildCity(W) {
  const c = document.createElement('canvas')
  c.width = W
  c.height = 70
  const g = c.getContext('2d')
  const r = rng(77)
  for (let x = 0; x < W; ) {
    const w = 6 + Math.floor(r() * 9)
    const h = 10 + Math.floor(r() * (r() < 0.2 ? 50 : 26))
    g.fillStyle = ['#2b2f4a', '#33375a', '#282b40', '#3a3556'][Math.floor(r() * 4)]
    g.fillRect(x, 70 - h, Math.min(w, W - x), h)
    g.fillStyle = '#ffd27a'
    for (let wy = 70 - h + 3; wy < 68; wy += 3) for (let wx = 1; wx < w - 1; wx += 2) if (r() < 0.22 && x + wx < W) g.fillRect(x + wx, wy, 1, 1)
    x += w + Math.floor(r() * 2)
  }
  return c
}

// The climber, seen from behind while climbing. H hair, S skin, C shirt, P trousers, K shoes, E eyes.
const SPRITES = {
  climbA: ['S....', 'CHHH.', 'CHHH.', '.CCCC', '.CCCS', '.PPP.', '.P.P.', '.P...'],
  climbB: ['....S', '.HHHC', '.HHHC', 'CCCC.', 'SCCC.', '.PPP.', '.P.P.', '...P.'],
  hang: ['S...S', 'CHHHC', 'CHHHC', '.CCC.', '.CCC.', '.PPP.', '.P.P.', '.P.P.'],
  jump: ['S...S', 'CHHHC', '.HHH.', '.CCC.', '.CCC.', '.PPP.', 'P...P', '.....'],
  stand: ['.HHH.', '.ESE.', '.SSS.', 'CCCCC', 'SCCCS', '.PPP.', '.P.P.', '.K.K.'],
  cheer: ['SHHHS', 'CESEC', '.SSS.', '.CCC.', '.CCC.', '.PPP.', '.P.P.', '.K.K.'],
}
const PAL = { H: '#1b1b1b', S: '#c68642', C: '#ffc20e', P: '#1f2a44', K: '#111111', E: '#1b1b1b' }

export function makeClimb(W, H) {
  const cx = W >> 1
  const stages = [buildMamak, buildFlat, buildKL, buildEx, buildPet, buildMer].map((f) => f(W))
  const hills = buildHills(W)
  const city = buildCity(W)
  const r = rng(5)
  const stars = Array.from({ length: Math.round(W * 2.4) }, () => ({ x: Math.floor(r() * W), y: 150 + r() * 900, b: r() }))
  const clouds = Array.from({ length: 10 }, (_, i) => ({ x: r() * W, y: 260 + i * 85 + r() * 40, w: 10 + Math.floor(r() * 14), v: 1 + r() * 2 }))
  const front = Array.from({ length: 5 }, (_, i) => ({ x: r() * W, y: 760 + i * 150, w: 18 + Math.floor(r() * 16), v: 4 + r() * 3 }))
  const sparks = []
  const skyCache = new Map()
  let ride = null
  let cam = null
  let shake = null
  let cheerUntil = 0

  const SKY = [[-200, '#f7a24b'], [40, '#ef8350'], [130, '#d8655e'], [260, '#a94f6f'], [420, '#74427a'], [620, '#4b3672'], [820, '#2e2b63'], [1000, '#1c2150'], [1200, '#121838'], [1500, '#0b0f26']]
  const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))
  function sky(y) {
    const q = Math.round(y / 4) * 4 // banded, pixel-art style
    let col = skyCache.get(q)
    if (col) return col
    let i = 0
    while (i < SKY.length - 2 && q > SKY[i + 1][0]) i++
    const [y0, c0] = SKY[i]
    const [y1, c1] = SKY[i + 1]
    const f = Math.min(1, Math.max(0, (q - y0) / (y1 - y0)))
    const a = hex(c0)
    const b = hex(c1)
    col = `rgb(${a.map((v, j) => Math.round(v + (b[j] - v) * f)).join(',')})`
    skyCache.set(q, col)
    return col
  }

  function kick(t, amp, dur, sideways = false) { shake = { t0: t, amp, dur, sideways } }

  function setRide(rd) {
    ride = rd ? { ...rd, plan: ridePlan(rd.from, rd.to), t0: null, arrived: false } : null
  }

  function draw(ctx, t, step, alt, reduce) {
    const anchor = Math.round(H * 0.5)
    // ---- where is the climber this frame ----
    let a = alt
    let k = stageAt(alt)
    let pose = null
    let jump = null
    let slip = 0
    let moving = false
    // The ride after an answer always plays, even with reduce-motion on: many phones turn that on in
    // battery saver, and players then never saw the climb (Cho, 2026-12-11). Only the idle scene calms down.
    const rd = ride
    if (rd) {
      if (rd.t0 === null) {
        rd.t0 = t
        kick(t, rd.s ? 1.2 : 2.6, rd.s ? 0.22 : 0.45, !rd.s) // the answer lands
      }
      const e = t - rd.t0
      a = rd.from
      k = rd.plan.ph[0]?.k ?? stageAt(rd.from)
      if (!rd.s && e < 0.7 && a > 0 && a < STAGES[k].to) { // a miss: lose grip, slide, catch on
        slip = Math.sin((e / 0.7) * Math.PI) * 4
        pose = 'jump'
      }
      for (const p of rd.plan.ph) {
        if (e < p.t0) break
        const q = Math.min(1, (e - p.t0) / p.d)
        if (p.kind === 'climb') {
          a = p.a + (p.b - p.a) * ease(q)
          k = p.k
          moving = q < 1
          pose = moving ? (Math.floor(t * 9) % 2 ? 'climbA' : 'climbB') : null
        } else if (q < 1) {
          a = p.a
          k = p.k
          jump = { q: ease(q), raw: q, dk: p.dk }
          pose = 'jump'
        } else {
          a = p.a
          k = p.k + p.dk
          pose = null
          if (!p.landed) { p.landed = true; kick(t, 1.4, 0.18); cheerUntil = 0 }
        }
      }
      if (rd.plan.dur && e >= rd.plan.dur && !rd.arrived) {
        rd.arrived = true
        kick(t, SHAKE[rd.s] || 1, 0.5)
        cheerUntil = t + 1.6
        if (rd.s >= 85) burst(t, rd.s >= 100)
        if (rd.s >= 100) rd.flash = t
      }
    }
    const onRoof = a >= STAGES[k].to - 1e-6
    if (!pose) pose = a <= 0 ? 'stand' : onRoof ? (t < cheerUntil ? 'cheer' : 'stand') : 'hang'
    const fy = a * PX + 1 + (jump ? Math.sin(jump.raw * Math.PI) * 16 : 0) - slip

    // ---- camera ----
    const camT = Math.max(H * 0.25, fy + H * 0.12)
    if (cam === null || (reduce && !rd)) cam = camT
    else cam += (camT - cam) * Math.min(1, step * (rd ? 12 : 4))
    const sy = (y) => Math.round(anchor - (y - cam))

    // ---- shake ----
    let ox = 0
    let oy = 0
    if (shake && (rd || !reduce)) {
      const d = 1 - (t - shake.t0) / shake.dur
      if (d > 0) {
        ox = Math.round((Math.random() * 2 - 1) * shake.amp * d)
        oy = shake.sideways ? 0 : Math.round((Math.random() * 2 - 1) * shake.amp * d)
      } else shake = null
    }
    ctx.save()
    ctx.translate(ox, oy)

    // ---- sky ----
    let run = 0
    let runCol = sky(cam + anchor)
    for (let row = 1; row <= H; row++) {
      const col = row < H ? sky(cam + anchor - row) : null
      if (col !== runCol) { // one rect per colour band; the outer bands overhang for the shake
        ctx.fillStyle = runCol
        const y0 = run === 0 ? -6 : run
        ctx.fillRect(-6, y0, W + 12, (row === H ? H + 6 : row) - y0)
        run = row
        runCol = col
      }
    }
    for (const s of stars) {
      const y = Math.round(anchor - (s.y - cam * 0.6))
      if (y < -2 || y > H + 2) continue
      const wy = cam + anchor - y
      const al = Math.min(1, Math.max(0, (wy - 420) / 300)) * (0.45 + 0.55 * s.b) * (Math.sin(t * 2 + s.x) > 0.85 ? 0.4 : 1)
      if (al <= 0.02) continue
      ctx.globalAlpha = al
      ctx.fillStyle = s.b > 0.85 ? '#ffffff' : '#b8c2ee'
      ctx.fillRect(s.x, y, 1, 1)
    }
    ctx.globalAlpha = 1

    // ---- distant layers (parallax; they sink away as you climb) ----
    const cam0 = H * 0.25
    const pan = k + (jump ? jump.q * jump.dk : 0) // background drifts sideways a little per building
    const layer = (img, f, fx) => {
      const base = Math.round(anchor + cam0 + (cam - cam0) * f)
      if (base - img.height > H) return
      const x = -Math.round((pan * W * fx) % W)
      ctx.drawImage(img, x, base - img.height)
      ctx.drawImage(img, x + W, base - img.height)
    }
    layer(hills, 0.12, 0.08)
    layer(city, 0.3, 0.2)
    for (const c of clouds) {
      const y = Math.round(anchor - (c.y - cam * 0.7))
      if (y < -4 || y > H + 4) continue
      const x = ((((c.x + t * c.v - pan * W * 0.4) % (W + 40)) + W + 40) % (W + 40)) - 20
      ctx.fillStyle = 'rgba(255,214,190,0.45)'
      ctx.fillRect(Math.round(x), y, c.w, 2)
      ctx.fillStyle = 'rgba(255,230,210,0.5)'
      ctx.fillRect(Math.round(x) + 2, y - 1, c.w - 5, 1)
    }

    // ---- the building(s) ----
    const D = Math.round(W * 0.62) // both buildings stay partly in view mid-leap
    // up: the next building slides in from the right; down (Turun): the shorter one from the left
    const shown = jump ? [[k, -jump.dk * Math.round(jump.q * D)], [k + jump.dk, jump.dk * Math.round((1 - jump.q) * D)]] : [[k, 0]]
    const tick = Math.floor(t * 1.5)
    const blink = Math.floor(t * 1.2) % 2 === 0
    const RR = (x, y, w, h, col) => { ctx.fillStyle = col; ctx.fillRect(Math.round(x), sy(y), w, h) }
    for (const [i, dx] of shown) {
      const S = stages[i]
      ctx.drawImage(S.c, dx, sy(S.top))
      S.win.forEach(([x, y], j) => {
        const v = sy(y)
        if (v < 0 || v > H) return
        if (((j * 7919 + tick * 104729) % 11) === 0) RR(x + dx, y, 1, 1, '#3a3556')
        else if (((j * 31 + tick * 17) % 13) === 0) RR(x + dx, y, 1, 1, '#fff6c8')
      })
      animate(i, dx, t, RR, blink, reduce)
    }

    // ---- climber ----
    const spr = SPRITES[pose]
    const px = cx - 2
    const top = sy(fy) - spr.length + 1
    ctx.fillStyle = 'rgba(8,10,20,0.85)' // outline so they read on any facade
    spr.forEach((line, j) => [...line].forEach((ch, i) => {
      if (ch !== '.') { ctx.fillRect(px + i - 1, top + j, 3, 1); ctx.fillRect(px + i, top + j - 1, 1, 3) }
    }))
    spr.forEach((line, j) => [...line].forEach((ch, i) => {
      if (ch !== '.') { ctx.fillStyle = PAL[ch]; ctx.fillRect(px + i, top + j, 1, 1) }
    }))
    if (moving && rd) { // tier-coloured trail while climbing
      const col = TIER_COL[rd.s] || '#ffffff'
      for (let j = 0; j < 4; j++) {
        ctx.globalAlpha = 0.55 - j * 0.12
        ctx.fillStyle = col
        ctx.fillRect(px + (j % 2 ? -2 : 6), top + 9 + j * 4 + Math.floor((t * 40) % 4), 1, 3)
      }
      ctx.globalAlpha = 1
    }
    if (a >= STAGES[LAST].to - 1e-6 && !jump) { // the summit: Jalur Gemilang beside them
      const fx = px + 6
      const ft = top - 6
      ctx.fillStyle = '#d9d9d9'
      ctx.fillRect(fx, ft, 1, 14)
      const wave = reduce ? 0 : Math.floor(t * 4) % 2
      for (let j = 0; j < 5; j++) {
        ctx.fillStyle = j % 2 ? '#ffffff' : '#cc0001'
        ctx.fillRect(fx + 1, ft + j, 8 + (j === 2 ? wave : 0), 1)
      }
      ctx.fillStyle = '#010066'
      ctx.fillRect(fx + 1, ft, 4, 3)
      ctx.fillStyle = '#ffcc00'
      ctx.fillRect(fx + 2, ft + 1, 1, 1)
    }

    // ---- clouds passing in front, high up ----
    for (const c of front) {
      const y = Math.round(anchor - (c.y - cam * 1.25))
      if (y < -4 || y > H + 4) continue
      const x = ((((c.x - t * c.v) % (W + 60)) + W + 60) % (W + 60)) - 30
      ctx.fillStyle = 'rgba(255,240,235,0.35)'
      ctx.fillRect(Math.round(x), y, c.w, 3)
      ctx.fillRect(Math.round(x) + 3, y - 1, c.w - 7, 1)
    }

    // ---- fireworks ----
    for (let i = sparks.length - 1; i >= 0; i--) {
      const sp = sparks[i]
      const age = t - sp.born
      if (age < 0) continue
      if (age > sp.life) { sparks.splice(i, 1); continue }
      const x = sp.x + sp.vx * age
      const y = sp.y + sp.vy * age - 6 * age * age
      ctx.globalAlpha = 1 - (age / sp.life) ** 2
      const s = age < 0.8 ? 2 : 1
      ctx.fillStyle = age < 0.15 ? '#ffffff' : sp.col
      ctx.fillRect(Math.round(x), Math.round(anchor - (y - cam)), s, s)
    }
    ctx.globalAlpha = 1
    ctx.restore()

    if (rd?.flash) {
      const f = 1 - (t - rd.flash) / 0.6
      if (f > 0) {
        ctx.globalAlpha = f * 0.8
        ctx.fillStyle = '#fff8dc'
        ctx.fillRect(0, 0, W, H)
        ctx.globalAlpha = 1
      }
    }

    function burst(t0, big) {
      const shots = big ? 4 : 2
      for (let b = 0; b < shots; b++) {
        const x = cx + (b - (shots - 1) / 2) * W * 0.24
        const y = cam + H * (0.2 + 0.07 * (b % 2))
        const col = SPARKS[(b + Math.floor(t0)) % SPARKS.length]
        const n = big ? 34 : 22
        for (let j = 0; j < n; j++) {
          const ang = (j / n) * Math.PI * 2
          const v = (big ? 26 : 18) * (0.6 + (0.4 * ((j * 7) % 5)) / 4)
          sparks.push({ x, y, vx: Math.cos(ang) * v, vy: Math.sin(ang) * v, born: t0 + b * 0.35, life: 2.4, col })
        }
      }
    }
  }

  // Small moving bits per building.
  function animate(i, dx, t, RR, blink, reduce) {
    const RF = ROOF[i]
    if (i === 0) {
      // TV in the mamak (football, obviously), the teh tarik pull, regulars at the tables
      RR(cx - 9 + dx, 14, 5, 3, Math.floor(t * 3) % 5 ? '#2fbf4a' : '#9bf0a8')
      const pull = reduce ? 5 : 3 + Math.round((Math.sin(t * 3) + 1) * 3)
      const tx = cx + 6 + dx
      RR(tx, 10, 2, 9, '#ffffff') // baju
      RR(tx, 12, 2, 2, '#c68642')
      RR(tx + 2, 8 + pull, 2, 2, '#e8e8e8') // high cup
      RR(tx + 3, 6 + pull, 1, pull - 1, '#c8874a') // the stream
      RR(tx + 2, 6, 2, 2, '#e8e8e8') // low cup
      const folk = [[cx - 28, '#457b9d'], [cx - 20, '#e76f51'], [cx - 11, '#2a9d8f'], [cx + 8, '#8338ec'], [cx + 16, '#f1faee'], [cx + 26, '#ffb703']]
      folk.forEach(([x, shirt], j) => {
        const bob = reduce ? 0 : Math.floor(t * 2 + j * 1.7) % 5 === 0 ? 1 : 0
        RR(x + dx, 9 + bob, 2, 2, '#1b1b1b')
        RR(x + dx, 7 + bob, 2, 3, shirt)
        RR(x + dx, 4, 1, 2, '#1f2a44')
      })
      if (!reduce) { // traffic
        const lane = (v, off, w) => ((t * v + off) % (W + w + 20)) - w - 10
        const bx = lane(10, 0, 14)
        RR(bx, -9, 14, 5, '#e11d48'); RR(bx + 2, -10, 10, 1, '#bfe3ff')
        const tx2 = W - lane(16, 40, 7)
        RR(tx2, -26, 7, 3, '#dc2626'); RR(tx2 + 2, -25, 3, 1, '#f8fafc')
        const mx = lane(24, 70, 3)
        RR(mx, -14, 3, 2, '#111827')
      }
    } else if (i === 2) {
      if (blink) RR(cx + dx, RF + 50, 1, 1, '#ff3b3b')
      RR(cx - 14 + dx + (Math.floor(t * 8) % 28), RF - 38 + 18, 1, 1, '#ffe08a') // light round the deck
    } else if (i === 3) {
      if (blink) RR(cx - 14 + dx, RF + 18, 1, 1, '#ff3b3b')
    } else if (i === 4) {
      if (blink) { RR(cx + dx, RF + 58, 1, 1, '#ff3b3b'); RR(cx + 30 + dx, RF + 58, 1, 1, '#ff3b3b') }
    } else if (i === 5) {
      if (blink) RR(cx + dx, RF + 80, 1, 1, '#ff3b3b')
    }
  }

  return { setRide, draw }
}
