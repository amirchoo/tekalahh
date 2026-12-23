// Arkib: past days, play only (Cho, 2026-12-23). Nothing is saved, logged or counted.
//
// Every past day comes from promptsForDay: days 1-12 are kept exactly as played in LEGACY
// (src/lib/game.js, from answer_log), and from day 13 each day is fixed in public.schedule before
// any publish could change it, so the archive shows what players actually got.
import { ACTIVE_MODES, promptsForDay, todayNumber } from './game'

// Past days, newest first. Today is never in the archive.
export function archiveDays(today = todayNumber()) {
  const out = []
  for (let d = today - 1; d >= 1; d--) out.push(d)
  return out
}

// A past day's questions for a mode; anything no longer playable is left out.
export function archiveLineup(plan, day, mode) {
  if (!ACTIVE_MODES.includes(mode)) return []
  const ok = new Set(plan.playable)
  return promptsForDay(plan, day, mode).filter((id) => ok.has(id))
}
