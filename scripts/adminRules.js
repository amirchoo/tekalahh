// Input checks shared by the two admin backends: the dev server (scripts/adminPlugin.js)
// and the live Vercel functions (api/admin/*). Keep them in one place so both accept the same.

import { CAT_LABEL } from '../src/lib/categories.js'

const ID = /^[a-z0-9-]{1,48}$/
export const MAX_BODY = 2 * 1024 * 1024
// Not a prompt: the admin's pinned daily slots. day number -> 7 slots (prompt id or null = auto).
export const SCHEDULE = '_schedule'
const SLOTS = 7 // PER_DAY in src/lib/game.js

function validSchedule(s) {
  if (!s || typeof s !== 'object' || Array.isArray(s)) return false
  return Object.entries(s).every(([day, slots]) =>
    /^[1-9][0-9]{0,4}$/.test(day) && Array.isArray(slots) && slots.length <= SLOTS &&
    slots.every((x) => x === null || (typeof x === 'string' && ID.test(x))))
}

// Shape check only; overrides.py does the content checks (tiers etc.) when it applies them.
export function valid(ov) {
  if (!ov || typeof ov !== 'object' || Array.isArray(ov)) return false
  const str = (s, max) => typeof s === 'string' && s.length <= max
  for (const [id, p] of Object.entries(ov)) {
    if (id === SCHEDULE) {
      if (!validSchedule(p)) return false
      continue
    }
    if (!ID.test(id) || !p || typeof p !== 'object' || Array.isArray(p)) return false
    for (const k of Object.keys(p)) if (!['q', 'edit', 'remove', 'add', 'order', 'hide', 'cat'].includes(k)) return false
    if (p.cat !== undefined && !Object.hasOwn(CAT_LABEL, p.cat)) return false
    if (p.hide !== undefined && typeof p.hide !== 'boolean') return false
    if (p.q !== undefined && !str(p.q, 200)) return false
    if (p.remove !== undefined && !(Array.isArray(p.remove) && p.remove.every((n) => str(n, 120)))) return false
    if (p.order !== undefined && !(Array.isArray(p.order) && p.order.length <= 3000 && p.order.every((n) => str(n, 120)))) return false
    const entry = (e) =>
      e && typeof e === 'object' &&
      (e.n === undefined || str(e.n, 120)) &&
      (e.t === undefined || Number.isInteger(e.t)) &&
      (e.f === undefined || str(e.f, 400)) &&
      (e.a === undefined || (Array.isArray(e.a) && e.a.length <= 20 && e.a.every((x) => str(x, 120))))
    if (p.edit !== undefined && !(typeof p.edit === 'object' && Object.entries(p.edit).every(([n, e]) => str(n, 120) && entry(e)))) return false
    if (p.add !== undefined && !(Array.isArray(p.add) && p.add.every(entry))) return false
  }
  return true
}

// Drop empty parts and sort by prompt id so the file stays readable and diffs stay small.
export function tidy(ov) {
  for (const [id, p] of Object.entries(ov)) {
    if (id === SCHEDULE) {
      for (const [day, slots] of Object.entries(p)) {
        while (slots.length && slots[slots.length - 1] === null) slots.pop()
        if (!slots.length) delete p[day]
      }
      if (!Object.keys(p).length) delete ov[id]
      else ov[id] = Object.fromEntries(Object.entries(p).sort(([a], [b]) => a - b))
      continue
    }
    if (!p.hide) delete p.hide
    if (p.edit && !Object.keys(p.edit).length) delete p.edit
    if (p.remove && !p.remove.length) delete p.remove
    if (p.add && !p.add.length) delete p.add
    if (p.order && !p.order.length) delete p.order
    if (!p.q) delete p.q
    if (!Object.keys(p).length) delete ov[id]
  }
  return Object.fromEntries(Object.entries(ov).sort(([a], [b]) => a.localeCompare(b)))
}

export const serialize = (ov) => JSON.stringify(ov, null, 2) + '\n'

// Only these three shapes are forwarded to the review-guesses edge function.
export function reviewBody(b) {
  if (!b || typeof b !== 'object') return null
  if (b.action === 'list' || b.action === 'run') return { action: b.action }
  if (b.action === 'decide' && Number.isSafeInteger(b.id) && b.id > 0 && ['approved', 'rejected'].includes(b.status)) {
    return { action: 'decide', id: b.id, status: b.status }
  }
  return null
}
