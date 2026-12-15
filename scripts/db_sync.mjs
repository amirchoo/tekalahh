#!/usr/bin/env node
// Questions and answers in Supabase, from your laptop. Uses the service key, so it only ever
// runs here, never in the browser or on Vercel.
//
// Env (.env.local, never committed):
//   VITE_SUPABASE_URL           the project URL
//   SUPABASE_SERVICE_ROLE_KEY   Project Settings -> API -> secret (service_role) key
//
//   node scripts/db_sync.mjs --import        one time: load what the game serves now
//                                             (public/data + overrides.json + since.json) into
//                                             empty tables
//   node scripts/db_sync.mjs --base <id...>  after a builder rewrote scripts/base/<id>.json:
//        node scripts/db_sync.mjs --base --all  add its new answers, refresh untouched ones.
//                                             Anything edited, added or removed in the admin is
//                                             left alone; a new prompt is added whole.
//   node scripts/db_sync.mjs --add <file>    bulk additions, JSON: {"<id>": {"add": [{"n", "a": [..],
//                                             "f"}], "alias": {"<answer name>": [..]}, "decoy": [{"n",
//                                             "a": [..], "f"}]}}. Skips any spelling another answer
//                                             already has. Decoys: see the decoys migration.
//   node scripts/db_sync.mjs --check         build every file from the database and compare
//                                             with public/data (what changed since the import)
//   node scripts/db_sync.mjs --publish       build every file from the database and upload it to
//                                             the "data" bucket (what the admin's "Terbit semua"
//                                             does). Run after --import, --base or --add.
//   node scripts/db_sync.mjs --snapshot      write those files into public/data: the copy the
//                                             game falls back to if Storage can't be reached.
//                                             Commit it now and then.
//   node scripts/db_sync.mjs --admin         create (or update) the shared /admin login: user
//                                             ADMIN_EMAIL (default admin@tekalahh.app) with
//                                             password ADMIN_PASSWORD from .env.local (20+ chars),
//                                             listed in public.admins as "Admin". Run again after
//                                             changing the password.
//   add --dry to any of them to see what would change without writing.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { keyify } from '../src/lib/match.js'
import { freezeSchedule, indexFile, promptFile } from '../src/lib/publish.js'

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const DATA = path.join(ROOT, 'public', 'data')
const BASE = path.join(ROOT, 'scripts', 'base')
const args = process.argv.slice(2)
const DRY = args.includes('--dry')

function env() {
  const out = { ...process.env }
  for (const f of ['.env.local', '.env']) {
    const p = path.join(ROOT, f)
    if (!fs.existsSync(p)) continue
    for (const line of fs.readFileSync(p, 'utf8').split('\n')) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/)
      if (m && out[m[1]] === undefined) out[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2')
    }
  }
  return out
}
const E = env()
const URL_ = (E.SUPABASE_URL || E.VITE_SUPABASE_URL || '').replace(/\/$/, '')
const KEY = E.SUPABASE_SERVICE_ROLE_KEY || ''
if (!URL_ || !KEY) {
  console.error('Need VITE_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.local')
  process.exit(1)
}
// New-style secret keys (sb_secret_...) go in apikey only; legacy service_role JWTs in both.
const HEAD = { apikey: KEY, ...(KEY.startsWith('eyJ') ? { Authorization: `Bearer ${KEY}` } : {}) }

async function rest(method, p, body, extra = {}) {
  const r = await fetch(`${URL_}/rest/v1/${p}`, {
    method,
    headers: { ...HEAD, 'Content-Type': 'application/json', ...extra },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const txt = await r.text()
  if (!r.ok) throw new Error(`${method} ${p.split('?')[0]}: ${r.status} ${txt.slice(0, 300)}`)
  return txt ? JSON.parse(txt) : null
}

async function readAll(table, query = '') {
  const out = []
  for (let from = 0; ; from += 1000) {
    const page = await rest('GET', `${table}?select=*${query}&order=${table === 'schedule' ? 'day' : 'id'}&limit=1000&offset=${from}`)
    out.push(...page)
    if (page.length < 1000) return out
  }
}

async function insert(table, rows) {
  for (let i = 0; i < rows.length; i += 500) {
    if (!DRY) await rest('POST', table, rows.slice(i, i + 500), { Prefer: 'return=minimal' })
  }
}

const readJSON = (p, fallback) => (fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : fallback)
const sq = (k) => k.replace(/ /g, '')

/* ---------- --import ---------- */

async function importAll() {
  const have = await rest('GET', 'prompts?select=id&limit=1')
  if (have.length) throw new Error('prompts already has rows: --import is for empty tables only (use --base or --add)')
  const ov = readJSON(path.join(ROOT, 'scripts', 'overrides.json'), {})
  const since = readJSON(path.join(ROOT, 'scripts', 'since.json'), {})
  const files = fs.readdirSync(path.join(DATA, 'p')).filter((f) => f.endsWith('.json')).sort()
  const prompts = []
  const answers = []
  for (const f of files) {
    const d = readJSON(path.join(DATA, 'p', f))
    const o = ov[d.id] || {}
    // names whose tier was set by hand (edit keyed by base name, possibly renamed; or added)
    const pinned = new Set([
      ...Object.entries(o.edit || {}).filter(([, e]) => e.t).map(([k, e]) => e.n || k),
      ...(o.add || []).filter((a) => a.t).map((a) => a.n.trim()),
    ])
    const added = new Set((o.add || []).map((a) => a.n.trim()))
    const edited = new Set(Object.entries(o.edit || {}).map(([k, e]) => e.n || k))
    prompts.push({
      id: d.id, q: d.q, strip: d.strip || [], cat: o.cat || d.cat || null, since: since[d.id] || 1,
      hidden: !!o.hide, source: 'script',
    })
    d.answers.forEach((a, i) => {
      answers.push({
        // one live answer (lagu-siti, Zheng Fu) has an empty key: dropped
        prompt_id: d.id, name: a.n, keys: a.k.filter((k) => k.trim()), tier: a.t, pinned: pinned.has(a.n), fact: a.f || null,
        example: a.e || null, pos: i, source: added.has(a.n) ? 'manual' : 'script',
        edited: added.has(a.n) || edited.has(a.n),
      })
    })
  }
  const schedule = Object.entries(ov._schedule || {}).map(([day, slots]) => ({ day: Number(day), slots }))
  console.log(`import: ${prompts.length} prompts, ${answers.length} answers, ${schedule.length} pinned days${DRY ? ' (dry)' : ''}`)
  await insert('prompts', prompts)
  await insert('answers', answers)
  await insert('schedule', schedule)
}

/* ---------- --base ---------- */

async function syncBase(ids) {
  const all = ids.includes('--all') || !ids.length
  const want = all ? fs.readdirSync(BASE).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)) : ids
  const prompts = Object.fromEntries((await readAll('prompts')).map((p) => [p.id, p]))
  for (const id of want) {
    const base = readJSON(path.join(BASE, `${id}.json`))
    if (!base) {
      console.log(`${id}: no scripts/base/${id}.json`)
      continue
    }
    if (!prompts[id]) {
      // new prompt: whole, joins the schedule in two days (the default)
      console.log(`${id}: new prompt, ${base.answers.length} answers`)
      if (DRY) continue
      await rest('POST', 'prompts', { id, q: base.q, strip: base.strip || [], source: 'script', cat: base.cat || null }, { Prefer: 'return=minimal' })
      await insert('answers', base.answers.map((a, i) => ({
        prompt_id: id, name: a.n, keys: a.k.filter((k) => k.trim()), tier: a.t, fact: a.f || null, example: a.e || null, pos: i, source: 'script',
      })))
      continue
    }
    const rows = await readAll('answers', `&prompt_id=eq.${encodeURIComponent(id)}`)
    const byName = new Map(rows.map((r) => [r.name.toLowerCase(), r]))
    let pos = Math.max(0, ...rows.map((r) => r.pos)) + 1
    const adds = []
    let updated = 0
    for (const a of base.answers) {
      const cur = byName.get(a.n.toLowerCase())
      // keys any other live answer has
      const owned = new Set(rows.filter((r) => !r.deleted && r !== cur).flatMap((r) => r.keys.map(sq)))
      const keys = a.k.filter((k) => k.trim() && !owned.has(sq(k)))
      if (!cur) {
        if (keys.length) adds.push({ prompt_id: id, name: a.n, keys, tier: a.t, fact: a.f || null, example: a.e || null, pos: pos++, source: 'script' })
        continue
      }
      if (cur.edited || cur.deleted || cur.source !== 'script') continue // hands off
      const next = { keys: keys.length ? keys : cur.keys, fact: a.f || null, example: a.e || null }
      if (JSON.stringify(next) === JSON.stringify({ keys: cur.keys, fact: cur.fact, example: cur.example })) continue
      updated++
      if (!DRY) await rest('PATCH', `answers?id=eq.${cur.id}`, next, { Prefer: 'return=minimal' })
    }
    console.log(`${id}: ${adds.length} new, ${updated} refreshed${DRY ? ' (dry)' : ''}`)
    await insert('answers', adds)
  }
}

/* ---------- --add ---------- */

async function addFile(file) {
  const spec = readJSON(path.resolve(file))
  if (!spec) throw new Error(`can't read ${file}`)
  const prompts = Object.fromEntries((await readAll('prompts')).map((p) => [p.id, p]))
  for (const [id, s] of Object.entries(spec)) {
    const p = prompts[id]
    if (!p) {
      console.log(`${id}: no such prompt`)
      continue
    }
    const strip = new Set(p.strip)
    const key = (x) => keyify(x, strip)
    const rows = (await readAll('answers', `&prompt_id=eq.${encodeURIComponent(id)}`)).filter((r) => !r.deleted)
    const owner = new Map(rows.flatMap((r) => r.keys.map((k) => [sq(k), r])))
    let pos = Math.max(0, ...rows.map((r) => r.pos)) + 1
    const log = []
    for (const [name, aliases] of Object.entries(s.alias || {})) {
      const r = rows.find((x) => x.name === name)
      if (!r) { log.push(`  ? alias target ${name}: not found`); continue }
      const fresh = [...new Set(aliases.map(key))].filter((k) => k.length >= 2 && !owner.has(sq(k)))
      if (!fresh.length) continue
      fresh.forEach((k) => owner.set(sq(k), r))
      log.push(`  + alias ${name}: ${fresh.join(', ')}`)
      if (!DRY) await rest('PATCH', `answers?id=eq.${r.id}`, { keys: [...r.keys, ...fresh] }, { Prefer: 'return=minimal' })
    }
    const adds = []
    for (const a of s.add || []) {
      const keys = [...new Set([a.n, ...(a.a || [])].map(key))].filter((k) => k.length >= 2 && !owner.has(sq(k)))
      if (!keys.includes(key(a.n))) { log.push(`  - ${a.n}: already ${owner.get(sq(key(a.n)))?.name}`); continue }
      const row = { prompt_id: id, name: a.n.trim(), keys, tier: a.t || 85, pinned: !!a.t, fact: a.f || null, pos: pos++, source: 'manual' }
      keys.forEach((k) => owner.set(sq(k), row))
      adds.push(row)
      log.push(`  + ${a.n}`)
    }
    // decoys: [{n, a, f}] wrong-but-common guesses with a fact (public.decoys). Skips a name that
    // is already a decoy, and any spelling a real answer or another decoy already has.
    const xs = (await readAll('decoys', `&prompt_id=eq.${encodeURIComponent(id)}`)).filter((r) => !r.deleted)
    const xOwner = new Map(xs.flatMap((r) => r.keys.map((k) => [sq(k), r.name])))
    const xAdds = []
    for (const d of s.decoy || []) {
      if (!d.f) { log.push(`  ? decoy ${d.n}: no fact`); continue }
      const keys = [...new Set([d.n, ...(d.a || [])].map(key))].filter((k) => k.length >= 2 && !owner.has(sq(k)) && !xOwner.has(sq(k)))
      if (owner.has(sq(key(d.n)))) { log.push(`  - decoy ${d.n}: is a real answer (${owner.get(sq(key(d.n))).name})`); continue }
      if (!keys.includes(key(d.n))) { log.push(`  - decoy ${d.n}: already a decoy`); continue }
      keys.forEach((k) => xOwner.set(sq(k), d.n))
      xAdds.push({ prompt_id: id, name: d.n.trim(), keys, fact: d.f.trim() })
      log.push(`  x ${d.n}`)
    }
    console.log(`${id}: ${adds.length} added, ${xAdds.length} decoys${DRY ? ' (dry)' : ''}\n${log.join('\n')}`)
    await insert('answers', adds)
    await insert('decoys', xAdds)
  }
}

/* ---------- --check / --snapshot ---------- */

async function build() {
  const [prompts, answers, schedule, decoys] = await Promise.all([readAll('prompts'), readAll('answers', '&deleted=is.false'), readAll('schedule'), readAll('decoys', '&deleted=is.false')])
  const by = new Map(prompts.map((p) => [p.id, []]))
  for (const a of answers) by.get(a.prompt_id)?.push(a)
  const xs = new Map(prompts.map((p) => [p.id, []]))
  for (const d of decoys) xs.get(d.prompt_id)?.push(d)
  const files = Object.fromEntries(prompts.map((p) => [p.id, promptFile(p, by.get(p.id), xs.get(p.id))]))
  const index = indexFile(prompts, Object.fromEntries(Object.values(files).map((f) => [f.id, f.answers.length])), schedule)
  return { files, index, prompts }
}

async function check() {
  const { files, index } = await build()
  let diff = 0
  for (const [id, f] of Object.entries(files)) {
    const cur = readJSON(path.join(DATA, 'p', `${id}.json`))
    if (!cur) { console.log(`${id}: not in public/data`); diff++; continue }
    const a = new Map(cur.answers.map((x) => [x.n, x]))
    const b = new Map(f.answers.map((x) => [x.n, x]))
    const lines = []
    if (cur.q !== f.q) lines.push(`  q: ${cur.q} -> ${f.q}`)
    if ((cur.cat || null) !== (f.cat || null)) lines.push(`  cat: ${cur.cat} -> ${f.cat}`)
    for (const n of a.keys()) if (!b.has(n)) lines.push(`  - ${n}`)
    for (const [n, x] of b) {
      const y = a.get(n)
      if (!y) { lines.push(`  + ${n} (${x.t})`); continue }
      if (y.t !== x.t) lines.push(`  ${n}: tier ${y.t} -> ${x.t}`)
      if ([...y.k].sort().join('|') !== [...x.k].sort().join('|')) lines.push(`  ${n}: keys changed`)
      if ((y.f || '') !== (x.f || '') || (y.e || '') !== (x.e || '')) lines.push(`  ${n}: fact changed`)
    }
    if (lines.length) { diff++; console.log(`${id}:\n${lines.join('\n')}`) }
  }
  const cur = readJSON(path.join(DATA, 'index.json'), {})
  const ids = (i, k) => (i[k] || []).map((p) => `${p.id}:${p.count}:${p.since || 1}:${p.cat || ''}`).join(',')
  for (const k of ['prompts', 'hidden', 'deleted']) if (ids(cur, k) !== ids(index, k)) { diff++; console.log(`index.${k} differs`) }
  if (JSON.stringify(cur.schedule || {}) !== JSON.stringify(index.schedule)) { diff++; console.log('index.schedule differs') }
  console.log(diff ? `${diff} differences` : 'database builds exactly what public/data has')
}

// The index.json players have now (not the CDN copy). Stops if it can't be read: publishing
// without it could move days people have already played. Missing = first publish ever.
async function liveIndex() {
  const r = await fetch(`${URL_}/storage/v1/object/data/index.json`, { headers: HEAD, cache: 'no-store' })
  if (r.status === 404 || r.status === 400) return null
  if (!r.ok) throw new Error(`read live index.json: ${r.status} ${(await r.text()).slice(0, 200)}`)
  return r.json()
}

// Upload every file, then mark each prompt published as of the version that was built, so a
// change made while this runs still shows as not published.
async function publish() {
  // fix the days already played (and tomorrow) before index.json changes: see freezeSchedule
  const frozen = freezeSchedule(await liveIndex(), await readAll('schedule'))
  if (frozen.rows.length) console.log(`fixing days ${frozen.rows.map((r) => r.day).join(', ')} in schedule${DRY ? ' (dry)' : ''}`)
  if (frozen.rows.length && !DRY) {
    await rest('POST', 'schedule?on_conflict=day', frozen.rows.map((r) => ({ day: r.day, slots: r.slots })), { Prefer: 'resolution=merge-duplicates,return=minimal' })
  }
  const { files, index, prompts } = await build()
  if (DRY) return console.log(`would upload ${Object.keys(files).length} prompt files + index.json`)
  const up = async (name, body) => {
    const r = await fetch(`${URL_}/storage/v1/object/data/${name}`, {
      method: 'POST',
      headers: { ...HEAD, 'Content-Type': 'application/json', 'x-upsert': 'true', 'cache-control': 'max-age=60' },
      body: JSON.stringify(body),
    })
    if (!r.ok) throw new Error(`upload ${name}: ${r.status} ${(await r.text()).slice(0, 200)}`)
  }
  const ids = Object.keys(files)
  for (let i = 0; i < ids.length; i += 8) await Promise.all(ids.slice(i, i + 8).map((id) => up(`p/${id}.json`, files[id])))
  await up('index.json', index)
  for (const p of prompts) {
    await rest('PATCH', `prompts?id=eq.${encodeURIComponent(p.id)}`, { published_at: p.updated_at }, { Prefer: 'return=minimal' })
  }
  console.log(`published ${ids.length} prompts + index.json (${index.prompts.length} in play)`)
}

/* ---------- --admin ---------- */

async function admin() {
  const email = (E.ADMIN_EMAIL || 'admin@tekalahh.app').trim().toLowerCase()
  const password = (E.ADMIN_PASSWORD || '').trim()
  if (password.length < 20) throw new Error('ADMIN_PASSWORD in .env.local must be 20+ characters')
  const auth = async (method, p, body) => {
    const r = await fetch(`${URL_}/auth/v1/admin/${p}`, {
      method, headers: { ...HEAD, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body),
    })
    const txt = await r.text()
    if (!r.ok) throw new Error(`auth ${method} ${p}: ${r.status} ${txt.slice(0, 200)}`)
    return JSON.parse(txt)
  }
  const { users } = await auth('GET', 'users?per_page=1000')
  let user = users.find((u) => u.email === email)
  if (DRY) return console.log(`${user ? 'would update' : 'would create'} ${email}`)
  if (user) await auth('PUT', `users/${user.id}`, { password, email_confirm: true })
  else user = await auth('POST', 'users', { email, password, email_confirm: true })
  await rest('POST', 'admins?on_conflict=user_id', { user_id: user.id, name: 'Admin' }, { Prefer: 'resolution=merge-duplicates,return=minimal' })
  console.log(`${email}: password set from ADMIN_PASSWORD, listed as admin`)
}

async function snapshot() {
  const { files, index } = await build()
  if (DRY) return console.log(`would write ${Object.keys(files).length} prompt files + index.json`)
  const dir = path.join(DATA, 'p')
  for (const f of fs.readdirSync(dir)) if (f.endsWith('.json') && !files[f.slice(0, -5)]) fs.rmSync(path.join(dir, f))
  for (const [id, f] of Object.entries(files)) fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify(f))
  fs.writeFileSync(path.join(DATA, 'index.json'), JSON.stringify(index, null, 1))
  console.log(`public/data: ${Object.keys(files).length} prompts, ${index.prompts.length} in play`)
}

const rest_ = args.filter((a) => a !== '--dry')
const cmd = rest_[0]
const run = { '--import': importAll, '--base': () => syncBase(rest_.slice(1)), '--add': () => addFile(rest_[1]), '--check': check, '--publish': publish, '--snapshot': snapshot, '--admin': admin }[cmd]
if (!run) {
  console.error('usage: node scripts/db_sync.mjs --import | --base <id...>|--all | --add <file.json> | --check | --publish | --snapshot | --admin  [--dry]')
  process.exit(1)
}
run().catch((e) => {
  console.error(e.message)
  process.exit(1)
})
