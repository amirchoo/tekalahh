// Topic categories. Shared by the game (tag on each question, daily mix), the admin and the
// save validation (scripts/adminRules.js). Order here = order in the admin sidebar.
export const CATEGORIES = [
  ['makanan', 'Makanan'],
  ['geografi', 'Geografi'],
  ['alam', 'Alam & Haiwan'],
  ['tempat', 'Tempat'],
  ['pengangkutan', 'Jalan & Pengangkutan'],
  ['hiburan', 'Hiburan'],
  ['budaya', 'Bahasa & Budaya'],
  ['syarikat', 'Syarikat & Jenama'],
  ['sukan', 'Sukan'],
  ['kerajaan', 'Kerajaan & Agensi'],
  ['politik', 'Politik'],
  ['sejarah', 'Sejarah'],
]
export const CAT_LABEL = Object.fromEntries(CATEGORIES)

// A day's set has at most this many questions from one category, from MIX_FROM on. Earlier days
// are left exactly as they were so nobody's past or current set changes.
export const MAX_PER_CAT = 2
export const MIX_FROM = 1 // not public yet (2026-12-09): applies from day 1. After launch, set to a future day before changing the rule

// Questions whose answers overlap (Cho, 2026-12-16). Two from one group are never on the same day
// and come at least RELATED_GAP days apart. Questions with the same id start ("lagu-raya",
// "lagu-siti"; "stesen", "stesen-ktm"; "agensi-*", "kartun-*") are already grouped as a family, so
// they don't need listing here. Edit freely: it only changes days that aren't fixed yet.
export const RELATED_GAP = 3
export const RELATED = [
  ['kuih', 'manis', 'manual-kuihraya'],
  ['artis', 'penyanyi'],
  ['politik', 'menteri', 'menteribesar', 'parlimen', 'parti', 'kawasan-parlimen'],
  ['kementerian', 'agensi-kerajaan', 'agensi-penguatkuasa'],
  ['filem', 'seram', 'pramlee'],
  ['brand', 'kecantikan', 'kicap-sos', 'restoran', 'pasaraya'],
  ['sambal', 'kicap-sos'],
  ['buah', 'ulam'],
  ['lauk', 'manual-kenduri'],
  ['nasi', 'manual-mamak'],
  ['mee', 'manual-mamak'],
  ['olimpik', 'badminton'],
  ['etnik', 'bahasa'],
  ['pakaian', 'kain'],
  ['mrsm', 'manual-sbp'],
  ['kawasan-kl', 'jalan-kl'],
  ['lebuhraya', 'rnr'],
  ['pantai', 'pulau'],
  ['penulis', 'novel'],
  ['seram', 'hantu'],
]
// id -> its group names
export const RELATED_OF = {}
RELATED.forEach((ids, i) => ids.forEach((id) => (RELATED_OF[id] ||= []).push(`r:${i}`)))
