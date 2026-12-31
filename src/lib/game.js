import { MAX_PER_CAT, MIX_FROM, RELATED_GAP, RELATED_OF } from './categories.js'

export const PER_DAY = 7
export const SECONDS = 25 // answer time (Cho, 2026-12-23: 20 -> 25), counted from when the answer box appears
export const READ_SECONDS = 5 // the question shows alone first, not counted in SECONDS (Cho, 2026-12-11: 3; 2027-01-01: 5)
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

// One set of 7 questions a day, played in both modes (Cho, 2026-12-16). Days 1-12 (13-24 Dec) ran on
// the old picker with their own 7 for each mode: LEGACY keeps them exactly as served (the lineup most
// players got in answer_log, in the order played; day 12 read on 24 Dec 02:15 MYT, mid-day), Naik
// then Turun, so nobody's past or current set changes, Arkib shows what was played, and the history
// below is the real one.
export const TURUN_ENABLED = true
export const ACTIVE_MODES = TURUN_ENABLED ? ['naik', 'turun'] : ['naik']
const LEGACY = {
  1: ['pakaian', 'manual-kenduri', 'snek', 'manual-sbp', 'mall-kuala-lumpur', 'penyanyi', 'tarian',
    'realiti', 'menteri', 'kecantikan', 'muzium', 'stesen-ktm', 'skuasy', 'badminton'],
  2: ['kawasan-kl', 'manual-mamak', 'lagu-siti', 'mee', 'senjata', 'zoo', 'drama',
    'olimpik', 'menteribesar', 'perayaan', 'agensi-penguatkuasa', 'gelaran', 'ikan', 'bunga'],
  3: ['sambal', 'manual-kuihraya', 'seram', 'jalan-kl', 'pramlee', 'agensi-kerajaan', 'tasik',
    'biasiswa', 'permainan', 'kicap-sos', 'peristiwa', 'stesen', 'akhbar', 'kain'],
  4: ['kuih', 'bantuan', 'manis', 'pantai', 'hospital', 'zoo', 'etnik',
    'app', 'artis', 'kartun-ejenali', 'pasukan', 'bas', 'pulau', 'kerajaan-lama'],
  5: ['politik', 'lagu-ajl', 'haiwan', 'sungai', 'buah', 'airport', 'kereta',
    'parti', 'kumpulan', 'airport', 'masjid', 'pasaraya', 'parlimen', 'brand'],
  6: ['brand', 'filem', 'manual-slang', 'gunung', 'lauk', 'glc', 'pelancongan',
    'kelabbola', 'pantai', 'politik', 'stesen-ktm', 'bank', 'daerah', 'gelaran'],
  7: ['kartun', 'bola', 'daerah', 'nasi', 'hantu', 'tokoh', 'kementerian',
    'alatmuzik', 'haiwan', 'tokoh', 'bola', 'rnr', 'kota', 'ulam'],
  8: ['parlimen', 'lagu-raya', 'kumpulan', 'ulam', 'airterjun', 'panggilan', 'lebuhraya',
    'kementerian', 'stesen-ktm', 'bas', 'rempah', 'politik', 'kawasan-parlimen', 'pulau'],
  9: ['saluran-tv', 'pasaraya', 'gua', 'makanan-borneo', 'kota', 'uni', 'masjid',
    'ulam', 'makanan-borneo', 'tasik', 'lauk', 'motosikal', 'bantuan', 'lebuhraya'],
  10: ['kartun-boboiboy', 'pengarah-filem', 'kelabbola', 'taman-negara', 'rempah', 'alatmuzik', 'mrsm',
    'agensi-penguatkuasa', 'menteri', 'bahasa', 'parti', 'airterjun', 'kementerian', 'olimpik'],
  11: ['parti', 'lagu-rakyat', 'radio', 'pramlee-lagu', 'bahasa', 'motosikal', 'stadium',
    'daerah', 'pasaraya', 'pantai', 'restoran', 'ikan', 'pelancongan', 'muzium'],
  // Day 12 (24 Dec): replaced twice mid-day (Cho, 2026-12-24 MYT) and now holds 7 questions that
  // had never been asked since day 1, the same 7 for both modes. Players who had already started a
  // mode keep the set from their saved game (ALSO_PLAYED below).
  12: ['komik-gempakstarz', 'pelawak', 'penulis', 'spm-subjek', 'telco', 'bola-import', 'minuman'],
}

// Sets some players got on a day that its lineup no longer shows. They count as used that day, so
// the picker doesn't bring them back as if they had never been asked.
const ALSO_PLAYED = {
  12: ['manual-mamak', 'lagu-ajl', 'alatmuzik', 'panggilan', 'mall-kuala-lumpur', 'kecantikan', 'app',
    'zoo', 'bola', 'sungai', 'kota', 'menteribesar', 'manual-kenduri', 'taman-negara',
    'kuih', 'penyanyi', 'hospital', 'kereta', 'airport', 'glc', 'filem'],
}

// Questions in one family ("daerah", "daerah-johor") or one RELATED group share answers: never on
// the same day, and at least RELATED_GAP days apart. "manual-" is only where a question was made
// (scripts/manual), not a topic: each is its own family.
const familyOf = (id) => (id.startsWith('manual-') ? id : id.split('-')[0])
const groupsOf = (id) => [`f:${familyOf(id)}`, ...(RELATED_OF[id] || [])]
const shareGroup = (a, b) => groupsOf(a).some((g) => groupsOf(b).includes(g))

// What the daily schedule needs from index.json. playable = what can be served. pins = admin slots
// and frozen days from public.schedule: day -> [id | null].
export function planOf(index) {
  const all = ['prompts', 'hidden', 'deleted'].flatMap((k) => index?.[k] || [])
  const playable = (index?.prompts || []).map((p) => p.id)
  const catOf = Object.fromEntries(all.filter((p) => p.cat).map((p) => [p.id, p.cat]))
  const sinceOf = Object.fromEntries(all.filter((p) => p.since > 1).map((p) => [p.id, p.since]))
  return { pool: all.map((p) => p.id), playable, pins: index?.schedule || {}, catOf, sinceOf }
}

// The day's 7 questions. Same for both modes, except on the LEGACY days.
export function promptsForDay(plan, day, mode) {
  if (day < 1) return []
  const ids = lineups(plan, day)[day]
  if (ids.length <= PER_DAY) return [...ids]
  return mode === 'turun' ? ids.slice(PER_DAY) : ids.slice(0, PER_DAY)
}

// Lineups of days 1..day, built forward once per plan. Each day: its pinned slots (frozen days are
// fully pinned), the rest filled by the question used longest ago (never used = first), so nothing
// repeats until everything else has had a turn.
const lineupCache = new WeakMap()
function lineups(plan, day) {
  let st = lineupCache.get(plan)
  if (!st) lineupCache.set(plan, (st = { days: [null], last: {}, groupLast: {} }))
  while (st.days.length <= day) {
    const d = st.days.length
    const ids = LEGACY[d] ? [...LEGACY[d]] : buildDay(plan, d, st)
    st.days.push(ids)
    for (const id of [...ids, ...(ALSO_PLAYED[d] || [])]) {
      st.last[id] = d
      for (const g of groupsOf(id)) st.groupLast[g] = d
    }
  }
  return st.days
}

function buildDay(plan, d, st) {
  const since = (id) => plan.sinceOf?.[id] || 1
  const live = plan.playable.filter((id) => since(id) <= d)
  const ok = new Set(live)
  const pins = plan.pins?.[d] || []
  // Pinned slots stay where they are; a pin that can't be played (hidden, deleted, not joined
  // yet) or is listed twice is filled like an empty slot.
  const out = Array.from({ length: PER_DAY }, (_, i) => (ok.has(pins[i]) ? pins[i] : null))
  out.forEach((id, i) => { if (id && out.indexOf(id) !== i) out[i] = null })
  const catOf = plan.catOf || {}
  const tie = Object.fromEntries(live.map((id) => [id, hash(`${id}:${d}`)]))
  const order = [...live].sort((a, b) => (st.last[a] || 0) - (st.last[b] || 0) || tie[a] - tie[b] || (a < b ? -1 : 1))
  const recent = (id) => groupsOf(id).some((g) => (st.groupLast[g] || -RELATED_GAP) > d - RELATED_GAP)
  const sameDay = (id) => out.some((t) => t && shareGroup(t, id))
  const catFull = (id) => d >= MIX_FROM && catOf[id] && out.filter((t) => t && catOf[t] === catOf[id]).length >= MAX_PER_CAT
  // Strictest first, loosened only when nothing fits: the gap, then the category mix, then groups.
  const levels = [
    (id) => !recent(id) && !sameDay(id) && !catFull(id),
    (id) => !sameDay(id) && !catFull(id),
    (id) => !sameDay(id),
    () => true,
  ]
  for (let i = 0; i < PER_DAY; i++) {
    if (out[i]) continue
    const free = order.filter((id) => !out.includes(id))
    let pick = null
    for (const fits of levels) if ((pick = free.find(fits))) break
    out[i] = pick
  }
  return out.filter(Boolean)
}

// FNV-1a: a fixed, evenly spread tie-break, the same on every device.
function hash(s) {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193)
  return h >>> 0
}

// Days that must never change again: every day up to today, plus tomorrow (device clocks drift,
// and a late Terbit shouldn't move tomorrow). Every publish writes these to public.schedule,
// worked out from the index.json players have now (live), before uploading a new one. Days already
// fully pinned are kept as they are. rows = public.schedule rows.
export const FREEZE_AHEAD = 1
export function freezeRows(live, rows, today, ahead = FREEZE_AHEAD) {
  if (!live?.prompts?.length) return []
  const have = Object.fromEntries(rows.map((r) => [r.day, r.slots || []]))
  const full = (s) => s?.length === PER_DAY && s.every(Boolean)
  const plan = planOf({ ...live, schedule: { ...(live.schedule || {}), ...have } })
  const out = []
  for (let d = 1; d <= today + ahead; d++) {
    if (LEGACY[d] || full(have[d])) continue
    out.push({ day: d, slots: promptsForDay(plan, d, 'naik') })
  }
  return out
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
// mix rules as the daily schedule (no two from one family or RELATED group, at most MAX_PER_CAT a category).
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
    (!strict || (!out.some((t) => shareGroup(t, id)) &&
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

// The text a player shares (WhatsApp, share sheet, copy). Built to pull a friend in: score and rank,
// the colour grid, a brag line for Satu dalam Sejuta finds, the other mode if it's done today too,
// and a challenge with the link. No answer names: they would hand the friend free points today.
// channel tags the link (?k=wa / ?k=sh) so visits from shared links can be counted (lib/log.js).
export function shareText(mode, day, results, { rank = null, other = null, channel = 'sh' } = {}) {
  const one = ACTIVE_MODES.length === 1
  const block = (m, rs, rk) => {
    const M = MODES[m]
    const sum = total(rs)
    const grid = rs.map((r) => M.tiers[r?.s || 0].sq).join('')
    const lines = [`${one ? 'Main' : M.name} ${sum}/${MAX}`]
    if (rk) lines.push(`#${rk.rank} daripada ${rk.n} pemain hari ini`)
    lines.push(grid)
    // Naik's yellow is a Satu dalam Sejuta answer, worth a brag. Turun's yellow is "Awam": nothing to boast.
    const sejuta = m === 'naik' ? rs.filter((r) => r?.s === 100).length : 0
    if (sejuta) lines.push(`${sejuta} jawapan Satu dalam Sejuta!`)
    return lines.join('\n')
  }
  const parts = [`Tekalahh #${day} · ${dateOf(day)}`, block(mode, results, rank)]
  if (other) parts.push('', block(other.mode, other.results, null))
  parts.push('', `Boleh lawan? ${location.origin}/?k=${channel}`)
  return parts.join('\n')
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
