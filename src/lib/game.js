import { MAX_PER_CAT, MIX_FROM } from './categories.js'

export const PER_DAY = 7
export const SECONDS = 25 // answer time (Cho, 2026-12-23: 20 -> 25), counted from when the answer box appears
export const READ_SECONDS = 3 // the question shows alone first (Cho, 2026-12-11)
export const MAX = PER_DAY * 100
// Day 1 = 13 Dec 2026, Malaysia time. Reset from 8 Dec on 2026-12-13 (Cho): the schedule starts over
// clean, with every question in from day 1. Keep in step with game_day() in Supabase.
export const EPOCH = '2026-12-13'
const LAUNCH_UTC = Date.UTC(2026, 11, 13)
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
      0: { name: 'Tak Sempat', sq: '⬛', cls: 'miss' },
      10: { name: 'Awam', sq: '⬜', cls: 'basi' },
      30: { name: 'Biasa', sq: '🟩', cls: 'biasa' },
      60: { name: 'Bijak!', sq: '🟥', cls: 'boleh' },
      85: { name: 'Genius!', sq: '🟪', cls: 'jarang' },
      100: { name: 'Satu dalam Sejuta!', sq: '🟨', cls: 'sejuta' },
    },
    band(total) {
      if (total >= 450) return 'Otak Genius'
      if (total >= 300) return 'Hebat'
      if (total >= 150) return 'Sederhana'
      return 'Cuba Lagi'
    },
    reach: (total) => `Tahniah! anda berjaya ke tingkat ${placeAt(total)}`,
  },
  turun: {
    id: 'turun',
    dir: 'down',
    name: 'Turun',
    tagline: 'Awam',
    goal: 'Berikan jawapan yang paling awam. Mula di puncak Merdeka 118: semakin awam jawapan Anda, semakin jauh Anda turun.',
    score: (t) => FLIP[t] ?? 0,
    tiers: {
      0: { name: 'Tak Sempat', sq: '⬛', cls: 'miss' },
      // keyed by score, named by the answer's rarity like Naik (Cho, 2026-12-10): Awam scores 100 here.
      // Colours follow the score, so the best result in either mode is the yellow one.
      10: { name: 'Satu dalam Sejuta!', sq: '⬜', cls: 'basi' },
      30: { name: 'Genius!', sq: '🟩', cls: 'biasa' },
      60: { name: 'Bijak!', sq: '🟥', cls: 'boleh' },
      85: { name: 'Biasa', sq: '🟪', cls: 'jarang' },
      100: { name: 'Awam', sq: '🟨', cls: 'sejuta' },
    },
    band(total) {
      if (total >= 450) return 'Terpaling Awam'
      if (total >= 300) return 'FOMO'
      if (total >= 150) return 'Cerdik'
      return 'Lain dari yang Lain'
    },
    reach: (total) => `Tahniah! anda berjaya ke tingkat ${placeAt(MAX - total)}`,
  },
}

// Where the climber is for a running total. Naik climbs from the mamak (0) to the Merdeka 118 summit
// (700); Turun (Cho, 2026-12-10) starts on that summit and climbs down the same towers to the mamak.
export const altOf = (mode, total) => (MODES[mode].dir === 'up' ? total : MAX - total)

// Naik climb ladder (Cho, 2026-12-09): the day's running total climbs one building at a time,
// from the mamak at 0 to the top of Merdeka 118 at a perfect 700. One building on screen at a time;
// passing a roof jumps to the next, taller one. fl = floor (or metre) range shown while on it.
export const STAGES = [
  { key: 'mamak', name: 'Flat', to: 40, fl: [1, 3], top: 'Bumbung Flat' },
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
  if (a <= 0) return 'Mamak'
  const s = STAGES[stageAt(a)]
  if (a >= s.to) return s.top
  const f = Math.round(s.fl[0] + ((s.fl[1] - s.fl[0]) * (a - s.from)) / (s.to - s.from))
  return s.unit ? `${s.name} · ${f}${s.unit}` : `${s.name} · Tingkat ${f}`
}

// The same place split for the play HUD: [building, level].
export function placeParts(a) {
  if (a <= 0) return ['Mamak', 'Tingkat 2']
  const s = STAGES[stageAt(a)]
  if (a >= s.to) return [s.name, 'Puncak']
  const f = Math.round(s.fl[0] + ((s.fl[1] - s.fl[0]) * (a - s.from)) / (s.to - s.from))
  return [s.name, s.unit ? `${f}${s.unit}` : `Tingkat ${f}`]
}

// Day number in Malaysia time (1-based).
// The date a day number falls on, Malaysia time, e.g. "10 Dis 2026" (Cho: date instead of "Hari 3").
const BULAN = ['Jan', 'Feb', 'Mac', 'Apr', 'Mei', 'Jun', 'Jul', 'Ogo', 'Sep', 'Okt', 'Nov', 'Dis']
export function dateOf(day) {
  const d = new Date(LAUNCH_UTC + (day - 1) * 86400000)
  return `${d.getUTCDate()} ${BULAN[d.getUTCMonth()]} ${d.getUTCFullYear()}`
}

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

// Each mode gets its own 7 prompts a day so the Turun reveal can't spoil Naik (or the other way).
export const TURUN_ENABLED = true
export const ACTIVE_MODES = TURUN_ENABLED ? ['naik', 'turun'] : ['naik']
const modesOn = () => ACTIVE_MODES.length

// Walk the schedule forward from day 1 so it's the same for everyone: every prompt is used once
// before any repeats (shuffled per cycle), and a day never has two prompts from one topic family
// ("daerah" and "daerah-johor" share answers). With Turun on, each mode gets its own 7.
// "manual-" is only where a question was made (scripts/manual), not a topic: each is its own family
const familyOf = (id) => (id.startsWith('manual-') ? id : id.split('-')[0])
const scheduleCache = new Map()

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
  // reshuffles past days' subs.
  const since = (id) => (plan.sinceOf || {})[id] || 1
  const live = plan.playable.filter((id) => since(id) <= day)
  const spare = shuffled(live.sort(), 4409 + day)
  // A sub never borrows (or shares a family with) the other mode's prompts that day, and avoids
  // yesterday's and tomorrow's too: the reveal would spoil it.
  const raw = (d, m) => walk(plan.pool, d, m, plan.catOf || {}, plan.sinceOf || {})
  const other = mode === 'turun' ? promptsForDay(plan, day, 'naik') : ACTIVE_MODES.includes('turun') ? raw(day, 'turun') : []
  const near1 = (d) => (d < 1 ? [] : ACTIVE_MODES.flatMap((m) => raw(d, m)))
  const before = [...near1(day - 1), ...near1(day + 1)]
  for (let i = 0; i < out.length; i++) {
    if (ok.has(out[i])) continue
    const free = (id) => !out.includes(id) && !other.includes(id)
    const fresh = (id) => free(id) && !before.includes(id)
    const near = (id) => out.some((t) => familyOf(t) === familyOf(id)) || other.some((t) => familyOf(t) === familyOf(id))
    const sub = spare.find((id) => fresh(id) && !near(id)) || spare.find((id) => free(id) && !near(id)) || spare.find(free)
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
    const perDay = Math.min(PER_DAY, n) * modesOn()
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
  return at === -1 || at >= modesOn() ? [] : today.slice(at * PER_DAY, (at + 1) * PER_DAY)
}

// The daily prompts (both modes) of the next `ahead` days. Random sets skip these so a player who
// plays extra sets today doesn't meet the same questions as their daily set over the next few days
// (Cho, 2026-12-12). Admin pins or new questions can still change a future day; that's fine.
export const SKIP_AHEAD = 3
export function upcomingDaily(plan, day, ahead = SKIP_AHEAD) {
  const out = []
  for (let d = day + 1; d <= day + ahead; d++) ACTIVE_MODES.forEach((m) => out.push(...promptsForDay(plan, d, m)))
  return [...new Set(out)]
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
export function practicePrompts(plan, exclude = [], day = todayNumber()) {
  // A question joining later (since > today) stays out of random sets too, not only the daily
  // schedule: index.json lists it as soon as it's in the database (leak found 2026-12-14).
  const notYet = Object.entries(plan.sinceOf || {}).filter(([, s]) => s > day).map(([id]) => id)
  const skip = new Set([...exclude, ...notYet])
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

// ---- daily play limit (Cho, 2026-12-11) ----
// Per mode, a device gets the daily set plus EXTRA_PER_DAY random sets a day (3 plays in all; 2 on 2026-12-12, back to 3 on 2026-12-13).
// A set counts once it starts, like the daily one. Kept in localStorage only, so clearing it resets.
// Every question shown today (daily sets of both modes + extra sets) is logged, so no extra set repeats one.
export const EXTRA_PER_DAY = 2
const extraKey = (mode, day) => `tekalahh:${mode}:extra:${day}`
const usedKey = (day) => `tekalahh:used:${day}`
export function extrasLeft(mode, day) {
  const n = Number(localStorage.getItem(extraKey(mode, day))) || 0
  return Math.max(0, EXTRA_PER_DAY - n)
}
export function countExtra(mode, day) {
  try { localStorage.setItem(extraKey(mode, day), String(EXTRA_PER_DAY - extrasLeft(mode, day) + 1)) } catch { /* ignore */ }
}
export function usedToday(day) {
  try { return JSON.parse(localStorage.getItem(usedKey(day))) || [] } catch { return [] }
}
export function markUsedToday(day, ids) {
  const all = [...new Set([...usedToday(day), ...ids])]
  try { localStorage.setItem(usedKey(day), JSON.stringify(all)) } catch { /* ignore */ }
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
// The day reset (EPOCH) reuses day numbers 1, 2, ... so anything saved under the old numbering
// would show as already played. Once per device, drop the day-keyed saves and stats. Kept: the
// player id, sound settings, the how-to flag.
const EPOCH_KEY = 'tekalahh:epoch'
export function resetForEpoch() {
  try {
    if (localStorage.getItem(EPOCH_KEY) === EPOCH) return
    const old = []
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (/^tekalahh:(([a-z]+:(day|extra):\d+)|used:\d+|[a-z]+:stats|seen)$/.test(k)) old.push(k)
    }
    old.forEach((k) => localStorage.removeItem(k))
    localStorage.setItem(EPOCH_KEY, EPOCH)
  } catch { /* private mode */ }
}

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
