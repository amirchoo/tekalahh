import { MAX_PER_CAT, MIX_FROM } from './categories.js'

export const PER_DAY = 7
export const SECONDS = 25
export const MAX = PER_DAY * 100
const LAUNCH_UTC = Date.UTC(2026, 11, 8) // Day 1 = 8 Dec 2026, Malaysia time
const MYT_OFFSET = 8 * 3600 * 1000

// Answers carry a rarity tier t (10 = most obvious ... 100 = rarest).
// Naik scores rarity as-is; Turun flips it so the most common answer wins.
const FLIP = { 0: 0, 10: 100, 30: 85, 60: 60, 85: 30, 100: 10 }

export const MODES = {
  naik: {
    id: 'naik',
    dir: 'up',
    name: 'Naik',
    tagline: 'Satu dalam Sejuta',
    goal: 'Berikan jawapan yang tidak terfikir oleh orang lain. Semakin jarang jawapan Anda, semakin tinggi Anda naik.',
    score: (t) => t,
    // keyed by score
    tiers: {
      0: { name: 'Terlepas', sq: '⬛', cls: 'miss', where: 'B2 · tidak naik langsung' },
      10: { name: 'Lazim', sq: '⬜', cls: 'basi', where: 'Tkt 3 · Rumah Kedai' },
      30: { name: 'Biasa', sq: '🟩', cls: 'biasa', where: 'Menara KL' },
      60: { name: 'Agak Jarang', sq: '🟥', cls: 'boleh', where: 'Exchange 106' },
      85: { name: 'Jarang', sq: '🟪', cls: 'jarang', where: 'Tkt 88 · Petronas' },
      100: { name: 'Satu dalam Sejuta', sq: '🟨', cls: 'sejuta', where: 'Tkt 118 · Puncak Merdeka 118' },
    },
    band(total) {
      if (total >= 450) return 'Otak Sejuta'
      if (total >= 300) return 'Hebat'
      if (total >= 150) return 'Sederhana'
      return 'Cuba Lagi'
    },
    reach: (total) => `Sampai: ${placeAt(total)}`,
  },
  turun: {
    id: 'turun',
    dir: 'down',
    name: 'Turun',
    tagline: 'Ikut Ramai',
    goal: 'Berikan jawapan yang paling ramai orang berikan. Semakin lazim jawapan Anda, semakin dalam Anda turun ke stesen MRT.',
    score: (t) => FLIP[t] ?? 0,
    tiers: {
      0: { name: 'Terlepas', sq: '⬛', cls: 'miss', where: 'Kaki lima · tidak turun langsung' },
      10: { name: 'Sangat Luar Biasa', sq: '⬜', cls: 'basi', where: 'Tangga masuk' },
      30: { name: 'Lain Macam', sq: '🟩', cls: 'biasa', where: 'B1 Parking' },
      60: { name: 'Sederhana', sq: '🟥', cls: 'boleh', where: 'B3 Parking' },
      85: { name: 'Waktu Puncak', sq: '🟪', cls: 'jarang', where: 'Concourse MRT' },
      100: { name: 'Sardin MRT', sq: '🟨', cls: 'sejuta', where: 'Platform MRT, 6 petang' },
    },
    band(total) {
      if (total >= 450) return 'Otak Sardin'
      if (total >= 300) return 'Ikut Arus'
      if (total >= 150) return 'Separuh Jalan'
      return 'Berbeza Sendiri'
    },
    reach: (total) => `Turun ${Math.round((total / MAX) * 40)}m bawah tanah`,
  },
}

// Naik climb ladder (Cho, 2026-12-09): the day's running total climbs one building at a time,
// from the mamak at 0 to the top of Merdeka 118 at a perfect 700. One building on screen at a time;
// passing a roof jumps to the next, taller one. fl = floor (or metre) range shown while on it.
export const STAGES = [
  { key: 'mamak', name: 'Rumah Kedai', to: 40, fl: [1, 3], top: 'Bumbung rumah kedai' },
  { key: 'flat', name: 'Pangsapuri', to: 120, fl: [4, 21], top: 'Bumbung pangsapuri' },
  { key: 'kl', name: 'Menara KL', to: 250, fl: [90, 421], unit: 'm', top: 'Puncak Menara KL' },
  { key: 'ex', name: 'Exchange 106', to: 420, fl: [70, 106], top: 'Puncak Exchange 106' },
  { key: 'pet', name: 'Petronas', to: 600, fl: [60, 88], top: 'Puncak Menara Petronas' },
  { key: 'mer', name: 'Merdeka 118', to: 700, fl: [80, 118], top: 'Puncak Merdeka 118' },
]
STAGES.forEach((s, i) => { s.from = i ? STAGES[i - 1].to : 0 })
// a total exactly on a roof stays on that building (standing on top); the next point jumps across
export function stageAt(a) {
  const i = STAGES.findIndex((s) => a <= s.to)
  return i === -1 ? STAGES.length - 1 : i
}
export function placeAt(a) {
  if (a <= 0) return 'Mamak bawah rumah kedai'
  const s = STAGES[stageAt(a)]
  if (a >= s.to) return s.top
  const f = Math.round(s.fl[0] + ((s.fl[1] - s.fl[0]) * (a - s.from)) / (s.to - s.from))
  return s.unit ? `${s.name} · ${f}${s.unit}` : `${s.name} · Tkt ${f}`
}

// The same place split for the play HUD: [building, level].
export function placeParts(a) {
  if (a <= 0) return ['Mamak', 'Bawah']
  const s = STAGES[stageAt(a)]
  if (a >= s.to) return [s.name, 'Puncak']
  const f = Math.round(s.fl[0] + ((s.fl[1] - s.fl[0]) * (a - s.from)) / (s.to - s.from))
  return [s.name, s.unit ? `${f}${s.unit}` : `Tkt ${f}`]
}

// Day number in Malaysia time (1-based).
export function todayNumber(now = Date.now()) {
  return Math.floor((now + MYT_OFFSET - LAUNCH_UTC) / 86400000) + 1
}

export function msToNextDay(now = Date.now()) {
  return 86400000 - ((now + MYT_OFFSET) % 86400000)
}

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

function shuffled(arr, seed) {
  const a = [...arr]
  const r = rng(seed)
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

// Turun ("most common answer wins") is built but not released yet. Flip this to launch it;
// the schedule then gives each mode its own 7 prompts a day so the reveal can't spoil the other.
export const TURUN_ENABLED = false
export const ACTIVE_MODES = TURUN_ENABLED ? ['naik', 'turun'] : ['naik']

// Walk the schedule forward from day 1 so it's the same for everyone: every prompt is used once
// before any repeats (shuffled per cycle), and a day never has two prompts from one topic family
// ("daerah" and "daerah-johor" share answers). With Turun on, each mode gets its own 7.
// "manual-" is only where a question was made (scripts/manual), not a topic: each is its own family
const familyOf = (id) => (id.startsWith('manual-') ? id : id.split('-')[0])
const scheduleCache = new Map()
const SPARE_SINCE_FROM = 5 // see promptsForDay

// What the daily schedule needs from index.json. pool = every prompt the walk below runs over,
// including ones too small to play or deleted, so adding or removing one only touches the days
// it was on. playable = what can actually be served. pins = admin's slots: day -> [id | null].
export function planOf(index) {
  const all = ['prompts', 'hidden', 'deleted'].flatMap((k) => index?.[k] || [])
  const playable = (index?.prompts || []).map((p) => p.id)
  const catOf = Object.fromEntries(all.filter((p) => p.cat).map((p) => [p.id, p.cat]))
  const sinceOf = Object.fromEntries(all.filter((p) => p.since > 1).map((p) => [p.id, p.since]))
  return { pool: all.map((p) => p.id), playable, pins: index?.schedule || {}, catOf, sinceOf }
}

// The day's prompts for a mode: the auto walk, then the admin's pins (Naik slots), then any
// prompt that can't be played swapped for one that can, the same for everyone.
export function promptsForDay(plan, day, mode) {
  const out = walk(plan.pool, day, mode, plan.catOf || {}, plan.sinceOf || {})
  const pins = mode === 'naik' ? plan.pins[day] || [] : []
  pins.forEach((id, i) => {
    if (!id || i >= out.length) return
    const j = out.indexOf(id)
    if (j !== -1) out[j] = out[i] // pinned prompt was already elsewhere today: swap
    out[i] = id
  })
  const ok = new Set(plan.playable)
  // A prompt joining later (since > day) can't be a sub before it joins, so adding one never
  // reshuffles past days' subs. Prompts with since < SPARE_SINCE_FROM were already subs before
  // this rule existed (2026-12-10) and stay in, so days 1-4 keep exactly what players saw.
  const since = (id) => (plan.sinceOf || {})[id] || 1
  const live = plan.playable.filter((id) => since(id) < SPARE_SINCE_FROM || since(id) <= day)
  const spare = shuffled(live.sort(), 4409 + day)
  for (let i = 0; i < out.length; i++) {
    if (ok.has(out[i])) continue
    const free = (id) => !out.includes(id)
    const sub = spare.find((id) => free(id) && !out.some((t) => familyOf(t) === familyOf(id))) || spare.find(free)
    out[i] = sub
  }
  return out.filter(Boolean)
}

// sinceOf: a prompt added later joins from its "since" day (scripts/since.json), at the next
// cycle shuffle, so adding one never changes days that were already scheduled.
function walk(ids, day, mode, catOf, sinceOf) {
  const all = [...ids].sort()
  const key = all.join() + JSON.stringify(all.map((id) => [catOf[id] || '', sinceOf[id] || 1]))
  if (!scheduleCache.has(key)) scheduleCache.set(key, [])
  const days = scheduleCache.get(key)
  const live = (d) => all.filter((id) => (sinceOf[id] || 1) <= d)
  let cycle = days.cycle || 0
  let queue = days.queue || shuffled(live(1), 9173 + cycle)
  while (days.length < day) {
    const today = []
    const sorted = live(days.length + 1)
    const n = sorted.length
    const perDay = Math.min(PER_DAY, n) * ACTIVE_MODES.length
    let tries = 0
    while (today.length < perDay && tries++ < n * 4) {
      if (!queue.length) queue = shuffled(sorted, 9173 + ++cycle)
      const yesterday = days[days.length - 1] || []
      // from MIX_FROM: no more than MAX_PER_CAT of one category a day (e.g. not 3 food questions)
      const mixed = (id) => days.length + 1 < MIX_FROM || !catOf[id] ||
        today.filter((t) => catOf[t] === catOf[id]).length < MAX_PER_CAT
      const ok = (id) => !today.includes(id) && !today.some((t) => familyOf(t) === familyOf(id)) && mixed(id)
      let take = queue.findIndex((id) => ok(id) && !yesterday.includes(id))
      if (take === -1 && queue.length < n) {
        // end of a cycle: pull the next cycle in rather than break the rules
        queue = queue.concat(shuffled(sorted, 9173 + ++cycle))
        continue
      }
      if (take === -1) take = queue.findIndex(ok)
      if (take === -1) take = queue.findIndex((id) => !today.includes(id))
      if (take === -1) { queue = []; continue }
      today.push(queue.splice(take, 1)[0])
    }
    days.push(today)
  }
  days.cycle = cycle
  days.queue = queue
  const today = days[day - 1]
  const at = ACTIVE_MODES.indexOf(mode)
  return at === -1 ? [] : today.slice(at * PER_DAY, (at + 1) * PER_DAY)
}

// ---- practice sets ----
// Questions this device has already seen (daily or practice). A practice set draws only from the
// rest, so nothing repeats until every question has come up once; then the pool starts over.
const SEEN_KEY = 'tekalahh:seen'
function loadSeen() {
  try {
    return new Set(JSON.parse(localStorage.getItem(SEEN_KEY)) || [])
  } catch {
    return new Set()
  }
}
export function markSeen(ids) {
  const seen = loadSeen()
  ids.forEach((id) => seen.add(id))
  try { localStorage.setItem(SEEN_KEY, JSON.stringify([...seen])) } catch { /* private mode */ }
}

// A random practice set: unseen questions first, never today's daily set (exclude), and the same
// mix rules as the daily schedule (one question per topic family, at most MAX_PER_CAT a category).
export function practicePrompts(plan, exclude = []) {
  const skip = new Set(exclude)
  const seen = loadSeen()
  const rnd = () => Math.floor(Math.random() * 1e9)
  const unseen = shuffled(plan.playable.filter((id) => !skip.has(id) && !seen.has(id)), rnd())
  let rest = []
  if (unseen.length < PER_DAY) {
    // the round is ending: use up what's left, fill from a fresh round, and count those as seen
    try { localStorage.setItem(SEEN_KEY, '[]') } catch { /* ignore */ }
    rest = shuffled(plan.playable.filter((id) => !skip.has(id) && !unseen.includes(id)), rnd())
  }
  const catOf = plan.catOf || {}
  const out = []
  const fits = (id, strict) =>
    !out.includes(id) &&
    (!strict || (!out.some((t) => familyOf(t) === familyOf(id)) &&
      (!catOf[id] || out.filter((t) => catOf[t] === catOf[id]).length < MAX_PER_CAT)))
  // Unplayed first, then the fresh round. Each pick takes from the category with the most
  // unplayed questions left, so no category is left clumped at the end of a round. The mix rules
  // only bend if nothing else fits.
  const deck = [...unseen, ...rest]
  const left = (id) => unseen.filter((u) => !out.includes(u) && catOf[u] === catOf[id]).length
  for (const strict of [true, false]) {
    while (out.length < PER_DAY) {
      const ok = deck.filter((id) => fits(id, strict))
      if (!ok.length) break
      const fresh = ok.filter((id) => unseen.includes(id))
      const from = fresh.length ? fresh : ok
      out.push(from.reduce((best, id) => (left(id) > left(best) ? id : best)))
    }
  }
  return out
}

export const total = (rs) => rs.reduce((a, r) => a + (r?.s || 0), 0)

export function shareText(mode, day, results) {
  const m = MODES[mode]
  const sum = total(results)
  // Square grid like other daily games: the one place colour blocks stay, because it's plain text in WhatsApp.
  const grid = results.map((r) => m.tiers[r?.s || 0].sq).join('')
  const label = ACTIVE_MODES.length > 1 ? m.name : 'Main' // one mode live: it's just "Main"
  return `Tekalahh #${day} · ${label} · ${sum}/${MAX}\n${m.reach(sum)}\n${grid}\n${location.origin}`
}

// ---- storage ----
const dayKey = (mode, day) => `tekalahh:${mode}:day:${day}`
const statsKey = (mode) => `tekalahh:${mode}:stats`
const EMPTY_STATS = { played: 0, streak: 0, best: 0, lastDay: 0 }

export function loadDay(mode, day) {
  try {
    const s = JSON.parse(localStorage.getItem(dayKey(mode, day)))
    if (!s) return null
    // A prompt left mid-timer (refresh/close) counts as a miss.
    s.results = s.results.map((r) => (r && r.pending ? { t: 0, s: 0, input: '', n: null } : r))
    return s
  } catch {
    return null
  }
}

export function saveDay(mode, day, state) {
  localStorage.setItem(dayKey(mode, day), JSON.stringify(state))
}

export function loadStats(mode) {
  try {
    return JSON.parse(localStorage.getItem(statsKey(mode))) || EMPTY_STATS
  } catch {
    return EMPTY_STATS
  }
}

export function recordFinish(mode, day, sum) {
  const s = loadStats(mode)
  if (s.lastDay === day) return s
  const next = {
    played: s.played + 1,
    streak: s.lastDay === day - 1 ? s.streak + 1 : 1,
    best: Math.max(s.best, sum),
    lastDay: day,
  }
  localStorage.setItem(statsKey(mode), JSON.stringify(next))
  return next
}

export function isDone(saved) {
  return !!saved && saved.results.length === PER_DAY && saved.results.every((r) => r && !r.pending)
}
