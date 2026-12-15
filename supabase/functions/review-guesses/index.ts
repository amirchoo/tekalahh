// Tekalahh AI review of wrong guesses (Gemini, free tier). pg_cron calls "run" every 2 hours;
// each run reviews new guesses, then auto-accepts the safe ones (auto.ts).
//
// POST with header x-review-secret: <REVIEW_SECRET> and a JSON body:
//   {"action":"run"}                              review new wrong guesses + auto-accept (pg_cron, every 2 h)
//   {"action":"list"}                             pending suggestions + recent AI rejections
//   {"action":"decide","id":1,"status":"approved"} mark one suggestion approved/rejected
//
// Deployed with --no-verify-jwt: the shared secret is the only way in. Callers are pg_cron and
// the local admin's dev server (scripts/adminPlugin.js); browsers never hold the secret.
//
// Secrets (dashboard → Edge Functions → Secrets): GEMINI_API_KEY, REVIEW_SECRET.
// Optional: REVIEW_MODELS (comma list, tried in order when one is busy),
//           REVIEW_MAX_GUESSES (default 150, the per-run cap), SITE_URL.
import {
  BATCH, SCHEMA, SYSTEM, checkVerdicts, chunk, groupQueue, userMessage,
  type Prompt, type QueueRow, type Suggestion,
} from './review.ts'
import { autoApply } from './auto.ts'

const env = (k: string) => Deno.env.get(k) ?? ''
const REST = `${env('SUPABASE_URL')}/rest/v1`
const KEY = (() => {
  try {
    return JSON.parse(env('SUPABASE_SECRET_KEYS')).default as string
  } catch {
    return ''
  }
})() || env('SUPABASE_SERVICE_ROLE_KEY')
const SECRET = env('REVIEW_SECRET')
const SITE = env('SITE_URL') || 'https://tekalahh.vercel.app'
const GEMINI_KEY = env('GEMINI_API_KEY')
// Free-tier Flash models often answer 503 "high demand"; try the next one instead of giving up.
// All four are free tier (Google pricing page, checked 2026-12-13); each has its own quota.
// gemini-2.5-flash-lite was dropped: 404 for this key (2.5 is limited to earlier users).
const MODELS = (env('REVIEW_MODELS') || 'gemini-3.8-flash,gemini-3.6-flash,gemini-3.5-flash-lite,gemini-3.1-flash-lite')
  .split(',').map((m) => m.trim()).filter((m) => /^[a-z0-9.-]{1,60}$/.test(m))
const MAX = Math.min(Number(env('REVIEW_MAX_GUESSES')) || 150, 500)
const TIME_BUDGET = 90_000 // stop starting new model calls after this (edge wall clock is 150 s; auto-accept needs the rest)
const WORKERS = 3
const ID = /^[a-z0-9-]{1,48}$/

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

async function sha(s: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('')
}
// Compare digests, not the raw strings, so timing says nothing about the secret.
async function authorised(given: string | null) {
  if (SECRET.length < 32 || !given) return false
  return (await sha(given)) === (await sha(SECRET))
}

async function db(path: string, init: RequestInit = {}) {
  const headers: Record<string, string> = {
    apikey: KEY,
    'Content-Type': 'application/json',
    ...(KEY.startsWith('eyJ') ? { Authorization: `Bearer ${KEY}` } : {}), // legacy JWT key
    ...(init.headers as Record<string, string>),
  }
  const r = await fetch(REST + path, { ...init, headers })
  const text = await r.text()
  if (!r.ok) throw new Error(`db ${path.split('?')[0]} ${r.status}: ${text.slice(0, 200)}`)
  return text ? JSON.parse(text) : null
}

function saveRows(rows: Suggestion[]) {
  if (!rows.length) return Promise.resolve(null)
  return db('/answer_suggestion?on_conflict=prompt_id,guess', {
    method: 'POST',
    headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
    body: JSON.stringify(rows),
  })
}

// Upload one game file to the public "data" bucket, like upload() in src/lib/adminDb.js.
async function upload(name: string, body: unknown) {
  const r = await fetch(`${env('SUPABASE_URL')}/storage/v1/object/data/${name}`, {
    method: 'POST',
    headers: {
      apikey: KEY,
      ...(KEY.startsWith('eyJ') ? { Authorization: `Bearer ${KEY}` } : {}),
      'Content-Type': 'application/json',
      'x-upsert': 'true',
      'cache-control': 'max-age=60',
    },
    body: JSON.stringify(body),
  })
  if (!r.ok) throw new Error(`upload ${name} ${r.status}: ${(await r.text()).slice(0, 200)}`)
}

// The game file players have now (not the CDN copy), for auto-accept's publish. Throws if it
// can't be read, so nothing is published that could move days people have already played.
async function download(name: string) {
  const r = await fetch(`${env('SUPABASE_URL')}/storage/v1/object/data/${name}`, {
    headers: { apikey: KEY, ...(KEY.startsWith('eyJ') ? { Authorization: `Bearer ${KEY}` } : {}) },
  })
  if (!r.ok) throw new Error(`download ${name} ${r.status}: ${(await r.text()).slice(0, 200)}`)
  return r.json()
}

type Usage = { input: number; output: number }

const CALL_TIMEOUT = 30_000
// Models that failed in a way that won't fix itself within a run (404 gone, 429 quota, timeout)
// are skipped for the rest of the run, so later batches don't wait on them again. 503 "busy"
// is per request: the model stays in and the batch just moves to the next one.
const benched = new Set<string>()

// One batch to Gemini with a JSON schema on the reply. Falls through MODELS on busy/errors.
async function askModel(p: Prompt, batch: QueueRow[]) {
  const body = JSON.stringify({
    systemInstruction: { parts: [{ text: SYSTEM }] },
    contents: [{ role: 'user', parts: [{ text: userMessage(p, batch.map((r) => r.guess)) }] }],
    generationConfig: { responseMimeType: 'application/json', responseJsonSchema: SCHEMA },
  })
  const usage: Usage = { input: 0, output: 0 }
  const tried: string[] = []
  for (const model of MODELS) {
    if (benched.has(model)) continue
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': GEMINI_KEY },
      body,
      signal: AbortSignal.timeout(CALL_TIMEOUT),
    }).catch((e) => ({ ok: false, status: 0, json: async () => ({ error: { message: String(e) } }) }) as unknown as Response)
    const d = await r.json().catch(() => ({}))
    if (!r.ok) {
      tried.push(`${model} ${r.status || 'timeout'}`)
      if ([0, 404, 429].includes(r.status)) benched.add(model)
      continue
    }
    const m = d.usageMetadata || {}
    usage.input += m.promptTokenCount || 0
    usage.output += (m.candidatesTokenCount || 0) + (m.thoughtsTokenCount || 0)
    const c = d.candidates?.[0]
    if (!c || c.finishReason !== 'STOP') {
      // blocked, cut off (MAX_TOKENS) or empty: leave these guesses for the next run
      return { rows: [] as Suggestion[], usage, note: `${p.id}: ${model} finish ${c?.finishReason || d.promptFeedback?.blockReason || 'none'}` }
    }
    const text = (c.content?.parts || []).filter((x: { text?: string; thought?: boolean }) => x.text && !x.thought).map((x: { text: string }) => x.text).join('')
    try {
      return { rows: checkVerdicts(JSON.parse(text), p, batch, model), usage, note: tried.length ? `${p.id}: skipped ${tried.join(', ')}` : '' }
    } catch {
      return { rows: [] as Suggestion[], usage, note: `${p.id}: ${model} reply was not JSON` }
    }
  }
  return { rows: [] as Suggestion[], usage, note: `${p.id}: all models failed (${tried.join(', ')})` }
}

// The live answer list: the published file in the "data" bucket (what players get), or the
// deployed site's bundled copy if Storage has no file for it. null if the prompt is gone.
async function loadPrompt(id: string): Promise<Prompt | null> {
  for (const url of [`${env('SUPABASE_URL')}/storage/v1/object/public/data/p/${id}.json`, `${SITE}/data/p/${id}.json`]) {
    const p = await fetchPrompt(url, id)
    if (p) return p
  }
  return null
}

async function fetchPrompt(url: string, id: string): Promise<Prompt | null> {
  try {
    const r = await fetch(url)
    if (!r.ok) return null
    const p = await r.json()
    return p && p.id === id && Array.isArray(p.answers) ? (p as Prompt) : null
  } catch {
    return null
  }
}

async function run() {
  const start = Date.now()
  benched.clear() // a warm worker can be reused: start each run with every model
  const queue: QueueRow[] = (await db('/rpc/review_queue', { method: 'POST', body: JSON.stringify({ p_limit: MAX }) })) || []
  const jobs: { p: Prompt; batch: QueueRow[] }[] = []
  const notes: string[] = []
  let gone: Suggestion[] = []

  for (const [id, rows] of groupQueue(queue)) {
    const p = ID.test(id) ? await loadPrompt(id) : null
    if (!p) {
      // prompt no longer in the game: close its guesses without paying for a review
      gone = gone.concat(rows.map((row) => ({
        prompt_id: id, guess: row.guess, players: Number(row.players) || 1, verdict: 'invalid' as const,
        name: null, alias_of: null, tier: null, fact: null, confidence: 'high' as const,
        reason: 'prompt is not in the live game', model: 'none', status: 'rejected' as const,
      })))
      continue
    }
    for (const batch of chunk(rows, BATCH)) jobs.push({ p, batch })
  }
  await saveRows(gone)

  let next = 0
  const totals = { calls: 0, input: 0, output: 0, saved: gone.length, new: 0, alias: 0, invalid: 0 }
  const worker = async () => {
    while (next < jobs.length && Date.now() - start < TIME_BUDGET) {
      const { p, batch } = jobs[next++]
      try {
        const { rows, usage, note } = await askModel(p, batch)
        totals.calls++
        totals.input += usage.input
        totals.output += usage.output
        if (note) notes.push(note)
        await saveRows(rows)
        totals.saved += rows.length
        for (const r of rows) totals[r.verdict]++
      } catch (e) {
        notes.push(`${p.id}: ${(e as Error).message.slice(0, 200)}`)
      }
    }
  }
  await Promise.all(Array.from({ length: WORKERS }, worker))

  let auto = { applied: [] as string[], already: 0, waiting: 0, notes: [] as string[] }
  try {
    auto = await autoApply(db, upload, download)
    notes.push(...auto.notes)
  } catch (e) {
    notes.push(`auto: ${(e as Error).message.slice(0, 200)}`)
  }

  const summary = {
    models: MODELS,
    benched: [...benched],
    queued: queue.length,
    skippedForTime: jobs.length - next,
    ...totals,
    auto: auto.applied.length,
    autoApplied: auto.applied,
    autoAlready: auto.already,
    seconds: Math.round((Date.now() - start) / 1000),
    notes,
  }
  console.log(JSON.stringify(summary))
  return summary
}

async function list() {
  const cols = 'id,created_at,prompt_id,guess,players,verdict,name,alias_of,tier,fact,confidence,reason,model,status'
  const [pending, aiRejected, aiApproved] = await Promise.all([
    db(`/answer_suggestion?select=${cols}&status=eq.pending&order=players.desc,created_at.asc&limit=300`),
    db(`/answer_suggestion?select=${cols}&status=eq.rejected&decided_at=is.null&order=created_at.desc&limit=100`),
    // approved with no decided_at = auto-accepted by the AI
    db(`/answer_suggestion?select=${cols}&status=eq.approved&decided_at=is.null&order=id.desc&limit=100`),
  ])
  return { pending, aiRejected, aiApproved }
}

async function decide(id: unknown, status: unknown) {
  if (!Number.isSafeInteger(id) || (id as number) < 1) throw new Error('bad id')
  if (status !== 'approved' && status !== 'rejected') throw new Error('bad status')
  await db(`/answer_suggestion?id=eq.${id}&status=eq.pending`, {
    method: 'PATCH',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({ status, decided_at: new Date().toISOString() }),
  })
  return { ok: true }
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method' }, 405)
  if (!(await authorised(req.headers.get('x-review-secret')))) return json({ error: 'forbidden' }, 403)
  let body: { action?: string; id?: unknown; status?: unknown }
  try {
    body = await req.json()
  } catch {
    return json({ error: 'bad json' }, 400)
  }
  try {
    if (body.action === 'run') return json(await run())
    if (body.action === 'list') return json(await list())
    if (body.action === 'decide') return json(await decide(body.id, body.status))
    return json({ error: 'bad action' }, 400)
  } catch (e) {
    console.error(e)
    return json({ error: (e as Error).message.slice(0, 300) }, 500)
  }
})
