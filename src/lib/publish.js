// Database rows -> the JSON files the game reads (index.json and p/<id>.json in the public
// "data" Storage bucket). Pure functions, shared by the admin page (preview and publish) and
// scripts/db_sync.mjs. This replaces scripts/overrides.py: same tier shape, same file format.

import { freezeRows, todayNumber } from './game.js'

export const TIERS = [10, 30, 60, 85, 100]
// Prompts with fewer answers than this stay out of the daily list: with ~8 answers, "rare"
// just means "knows the list". Their files are still written (players mid-round keep working)
// and they come back on their own once they have enough. Cho's call: 30 on 2026-12-09.
export const MIN_ANSWERS = 30
export const SOURCE = 'Wikipedia (CC BY-SA 4.0)'

// Python's round(): halves go to the even number. Kept so tiers match what overrides.py made.
function rnd(x) {
  const f = Math.floor(x)
  const d = x - f
  return d > 0.5 ? f + 1 : d < 0.5 ? f : f % 2 === 0 ? f : f + 1
}

// Tier shape for every prompt (Cho, 2026-12-10): exactly one 100 (the rarest answer), the most
// common ~5% at 10 (at least 1, at most 5), the rest 15% at 30, 45% at 60, 40% at 85.
// n answers, most common first.
export function shape(n) {
  if (!n) return []
  const top = Math.min(Math.max(1, Math.min(5, rnd(n * 0.05))), Math.max(n - 1, 0))
  const mid = n > top ? n - top - 1 : 0
  const c30 = rnd(mid * 0.15)
  const c60 = rnd(mid * 0.45)
  const t = [...Array(top).fill(10), ...Array(c30).fill(30), ...Array(c60).fill(60), ...Array(mid - c30 - c60).fill(85), 100]
  return n < t.length ? t.slice(-n) : t
}

// Rank: a pinned 10 first, a pinned 100 last, everything else by its tier (a rank hint) then
// list position. Pinned tiers are kept exactly and use up one slot of that tier (or the
// nearest), so the shape still holds; the rest fill the remaining slots in rank order.
export function retier(rows) {
  const live = rows.filter((a) => !a.deleted && a.keys?.length)
  const group = (a) => (a.pinned && a.tier === 10 ? 0 : a.pinned && a.tier === 100 ? 2 : 1)
  const ranked = [...live].sort((a, b) =>
    group(a) - group(b) || TIERS.indexOf(a.tier) - TIERS.indexOf(b.tier) || a.pos - b.pos || (a.id ?? 0) - (b.id ?? 0))
  const pool = shape(ranked.length)
  for (const a of ranked) {
    if (!a.pinned || !pool.length) continue
    const i = pool.includes(a.tier)
      ? (a.tier === 10 ? pool.indexOf(10) : pool.lastIndexOf(a.tier))
      : pool.reduce((best, t, j) => (Math.abs(t - a.tier) < Math.abs(pool[best] - a.tier) ? j : best), 0)
    pool.splice(i, 1)
  }
  let next = 0
  return ranked.map((a) => ({ ...a, t: a.pinned ? a.tier : pool[next++] ?? a.tier }))
}

// One prompt's file. answers = its rows from public.answers (deleted ones are skipped).
// decoys = its rows from public.decoys: published as x, minus any key a real answer has.
export function promptFile(prompt, answers, decoys = []) {
  const out = {
    id: prompt.id,
    q: prompt.q.trim(),
    strip: prompt.strip || [],
    answers: retier(answers).map((a) => ({
      n: a.name,
      k: a.keys,
      t: a.t,
      ...(a.fact ? { f: a.fact } : {}),
      ...(a.example ? { e: a.example } : {}),
    })),
  }
  const taken = new Set(out.answers.flatMap((a) => a.k))
  const x = decoys
    .filter((d) => !d.deleted)
    .map((d) => ({ n: d.name, k: d.keys.filter((k) => !taken.has(k)), f: d.fact }))
    .filter((d) => d.k.length)
  if (x.length) out.x = x
  if (prompt.cat) out.cat = prompt.cat
  return out
}

// index.json. counts = id -> number of answers in its file. schedule = rows of public.schedule.
// The game plays "prompts" only; hidden (< MIN_ANSWERS) and deleted still count for the
// schedule walk, so adding or removing one doesn't reshuffle other days.
export function indexFile(prompts, counts, schedule) {
  const index = { source: SOURCE, prompts: [], hidden: [], deleted: [], schedule: {} }
  for (const p of [...prompts].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
    const entry = { id: p.id, q: p.q.trim(), count: counts[p.id] || 0, ...(p.cat ? { cat: p.cat } : {}), ...(p.since > 1 ? { since: p.since } : {}) }
    if (p.hidden) index.deleted.push(entry)
    else (entry.count >= MIN_ANSWERS ? index.prompts : index.hidden).push(entry)
  }
  for (const s of [...schedule].sort((a, b) => a.day - b.day)) {
    const slots = [...s.slots]
    while (slots.length && slots[slots.length - 1] === null) slots.pop()
    if (slots.length) index.schedule[s.day] = slots
  }
  return index
}

// Every publish calls this before it uploads a new index.json: the days players have already had
// (and today, and tomorrow) are worked out from the index.json they have now (live) and saved as
// full rows of public.schedule, so new or edited questions only ever change days nobody has
// played. Returns the rows to save and the schedule to build the new index.json from.
export function freezeSchedule(live, schedule, today = todayNumber()) {
  const rows = freezeRows(live, schedule, today)
  const byDay = new Map(schedule.map((r) => [r.day, r]))
  for (const r of rows) byDay.set(r.day, r)
  return { rows, schedule: [...byDay.values()] }
}
