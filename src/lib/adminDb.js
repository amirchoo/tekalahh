// The admin page's only way to the data: Supabase, signed in as one of the admins (RLS lets
// only users listed in public.admins read or write). Publishing builds the game's files with
// src/lib/publish.js and uploads them to the public "data" bucket. Admin chunk only.
import { createClient } from '@supabase/supabase-js'
import { freezeSchedule, indexFile, promptFile } from './publish.js'

const URL_ = import.meta.env.VITE_SUPABASE_URL
const ANON = import.meta.env.VITE_SUPABASE_ANON_KEY
export const configured = !!(URL_ && ANON)
export const sb = configured ? createClient(URL_, ANON, { auth: { persistSession: true, storageKey: 'tekalahh-admin-auth' } }) : null

const ok = ({ data, error }) => {
  if (error) throw Object.assign(new Error(error.message), { code: error.code })
  return data
}

async function pages(table, cols, filter = (q) => q) {
  const out = []
  for (let from = 0; ; from += 1000) {
    const page = ok(await filter(sb.from(table).select(cols)).order('id').range(from, from + 999))
    out.push(...page)
    if (page.length < 1000) return out
  }
}

/* ---------- auth ---------- */

export const signIn = async (email, password) => ok(await sb.auth.signInWithPassword({ email, password }))
export const signOut = () => sb.auth.signOut()
export async function me() {
  const { data } = await sb.auth.getSession()
  if (!data.session) return null
  const admin = ok(await sb.rpc('is_admin'))
  return { email: data.session.user.email, id: data.session.user.id, admin }
}
export async function token() {
  const { data } = await sb.auth.getSession()
  return data.session?.access_token || ''
}

/* ---------- read ---------- */

const ANSWER_COLS = 'id,prompt_id,name,keys,tier,pinned,fact,example,pos,source,edited,updated_at,updated_by'
const DECOY_COLS = 'id,prompt_id,name,keys,fact,updated_at,updated_by'

export async function loadAll() {
  const [prompts, answers, schedule, admins, decoys] = await Promise.all([
    pages('prompts', '*'),
    pages('answers', ANSWER_COLS, (q) => q.eq('deleted', false)),
    ok(await sb.from('schedule').select('*').order('day')),
    ok(await sb.from('admins').select('user_id,name')),
    pages('decoys', DECOY_COLS, (q) => q.eq('deleted', false)),
  ])
  return { prompts, answers, schedule, admins, decoys }
}

export async function loadPrompt(id) {
  const [prompt, answers, decoys] = await Promise.all([
    ok(await sb.from('prompts').select('*').eq('id', id).single()),
    pages('answers', ANSWER_COLS, (q) => q.eq('prompt_id', id).eq('deleted', false)),
    pages('decoys', DECOY_COLS, (q) => q.eq('prompt_id', id).eq('deleted', false)),
  ])
  return { prompt, answers, decoys }
}

export async function history(promptId) {
  // answers a script loaded (the import, db_sync --base) are left out: thousands of them, no news
  return ok(await sb.from('revisions').select('*').eq('prompt_id', promptId).or('by.not.is.null,action.neq.INSERT')
    .order('id', { ascending: false }).limit(60))
}

/* ---------- write ---------- */

export const createPrompt = async (row) => ok(await sb.from('prompts').insert(row).select().single())
export const updatePrompt = async (id, patch) => ok(await sb.from('prompts').update(patch).eq('id', id).select().single())

// a = {id?, name, keys, tier, pinned, fact, pos?}. Its keys are taken off the prompt's other answers.
export const saveAnswer = async (promptId, a) =>
  ok(await sb.rpc('save_answer', {
    p_prompt: promptId, p_id: a.id ?? null, p_name: a.name, p_keys: a.keys, p_tier: a.tier,
    p_pinned: !!a.pinned, p_fact: a.fact ?? null, p_pos: a.pos ?? null,
  }))

// Decoys (public.decoys): d = {id?, name, keys, fact}. Keys a real answer has are dropped when
// the file is published, so a decoy can never hide an answer.
export async function saveDecoy(promptId, d) {
  const row = { name: d.name.trim(), keys: d.keys, fact: d.fact.trim() }
  if (d.id) return ok(await sb.from('decoys').update({ ...row, deleted: false }).eq('id', d.id).eq('prompt_id', promptId))
  return ok(await sb.from('decoys').insert({ prompt_id: promptId, ...row }))
}
export const removeDecoy = async (id) => ok(await sb.from('decoys').update({ deleted: true }).eq('id', id))

export const removeAnswer = async (id) => ok(await sb.from('answers').update({ deleted: true }).eq('id', id))
export const setTiers = async (ids, tier) => ok(await sb.from('answers').update({ tier, pinned: true }).in('id', ids))

// rows: the pasted list, most common first: {id} for an existing answer or {name, keys} for a new one
export const pasteOrder = async (promptId, rows, tiers) =>
  ok(await sb.rpc('paste_order', {
    p_prompt: promptId,
    p_ids: rows.filter((r) => r.id).map((r) => r.id),
    p_new: rows.filter((r) => !r.id).map((r) => r.name),
    p_new_keys: rows.filter((r) => !r.id).map((r) => r.keys.join('|')),
    p_new_at: rows.flatMap((r, i) => (r.id ? [] : [i])),
    p_tiers: tiers,
  }))

// Undo one history entry: put the row back the way it was before that change.
export async function undo(rev) {
  if (rev.tbl === 'answers') {
    if (rev.action === 'INSERT') return ok(await sb.from('answers').update({ deleted: true }).eq('id', rev.new.id))
    const o = rev.old
    return ok(await sb.from('answers').update({
      name: o.name, keys: o.keys, tier: o.tier, pinned: o.pinned, fact: o.fact, pos: o.pos, deleted: o.deleted,
    }).eq('id', o.id))
  }
  if (rev.tbl === 'decoys') {
    if (rev.action === 'INSERT') return ok(await sb.from('decoys').update({ deleted: true }).eq('id', rev.new.id))
    const o = rev.old
    return ok(await sb.from('decoys').update({ name: o.name, keys: o.keys, fact: o.fact, deleted: o.deleted }).eq('id', o.id))
  }
  if (rev.tbl === 'prompts' && rev.action === 'UPDATE') {
    const o = rev.old
    return ok(await sb.from('prompts').update({ q: o.q, cat: o.cat, hidden: o.hidden, strip: o.strip }).eq('id', o.id))
  }
  throw new Error('Perubahan ini tak boleh di-undo dari sini')
}

export async function pinSlot(day, slots) {
  const clean = [...slots]
  while (clean.length && clean[clean.length - 1] === null) clean.pop()
  if (!clean.length) return ok(await sb.from('schedule').delete().eq('day', day))
  return ok(await sb.from('schedule').upsert({ day, slots: clean }))
}

/* ---------- publish ---------- */

async function upload(name, body) {
  ok(await sb.storage.from('data').upload(name, new Blob([JSON.stringify(body)], { type: 'application/json' }), {
    upsert: true, contentType: 'application/json', cacheControl: '60',
  }))
}

// Build the given prompts' files fresh from the database (so a friend's edits are included) and
// upload them, then index.json. Each prompt is stamped published as of the version that was
// built. Returns the fresh {prompt, answers} per id, for the page to show.
export async function publish(ids) {
  const fresh = {}
  for (const id of ids) {
    const { prompt, answers, decoys } = await loadPrompt(id)
    await upload(`p/${id}.json`, promptFile(prompt, answers, decoys))
    fresh[id] = { prompt, answers, decoys }
  }
  await publishIndex()
  for (const id of ids) {
    const p = fresh[id].prompt
    ok(await sb.from('prompts').update({ published_at: p.updated_at }).eq('id', id))
    p.published_at = p.updated_at
  }
  return fresh
}

export async function publishIndex() {
  const [prompts, counts, schedule, live] = await Promise.all([
    pages('prompts', 'id,q,cat,since,hidden'),
    ok(await sb.rpc('answer_counts')),
    ok(await sb.from('schedule').select('day,slots')),
    liveIndex(),
  ])
  // fix the days already played (and tomorrow) before index.json changes: see freezeSchedule
  const frozen = freezeSchedule(live, schedule)
  if (frozen.rows.length) ok(await sb.from('schedule').upsert(frozen.rows))
  await upload('index.json', indexFile(prompts, Object.fromEntries(counts.map((c) => [c.prompt_id, Number(c.n)])), frozen.schedule))
}

// The index.json players have now. If it can't be read, stop: publishing without it could move
// days people have already played.
async function liveIndex() {
  const { data, error } = await sb.storage.from('data').download('index.json', {}, { cache: 'no-store' })
  if (error) throw new Error(`Tak dapat baca index.json sekarang, cuba Terbit lagi (${error.message})`)
  return JSON.parse(await data.text())
}
