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
