// Auto-accept (Cho, 2026-12-13): after each review run, apply the suggestions that are safe enough
// without a person. All must hold, the rest stay in Cadangan AI for a human:
//   - the AI said yakin (confidence 'high')
//   - AUTO_MIN_PLAYERS different players typed that guess (counted live: a guess reviewed with one
//     player is applied when a second one types it)
//   - the question is not in AUTO_SKIP_CATS (politik: living people)
//   - a new answer goes in with tier Auto and no fact (the AI's tier and fact are dropped)
// Writes go through ai_save_answer (recorded as "AI" in Sejarah, Undo works), then the touched
// prompts and index.json are rebuilt with the same code the admin uses and uploaded.
import { buildIndex, findAnswer, keyify } from '../../../src/lib/match.js'
import { freezeSchedule, indexFile, promptFile } from '../../../src/lib/publish.js'

export const AUTO_MIN_PLAYERS = 2
export const AUTO_SKIP_CATS = new Set(['politik'])
const AUTO_HINT = 60 // same as Admin.jsx: an "Auto" answer ranks at the end of the 60s
const AUTO_MAX = 30 // per run, so one bad run can't touch much

type Db = (path: string, init?: RequestInit) => Promise<any>
type Upload = (name: string, body: unknown) => Promise<void>
type Download = (name: string) => Promise<unknown>
type Candidate = { id: number; prompt_id: string; guess: string; verdict: 'new' | 'alias'; name: string | null; alias_of: string | null; players: number; cat: string | null }
type Row = { id: number; name: string; keys: string[]; tier: number; pinned: boolean; fact: string | null; example: string | null; pos: number; deleted: boolean }

const keysFor = (strip: Set<string>, ...texts: string[]) =>
  [...new Set(texts.map((x) => keyify(x, strip)).filter((k: string) => /^[a-z0-9]+( [a-z0-9]+)*$/.test(k)))] as string[]

// Which candidates pass the guards (pure, so it's easy to check).
export function eligible(c: Candidate) {
  return Number(c.players) >= AUTO_MIN_PLAYERS && !AUTO_SKIP_CATS.has(c.cat || '')
}

export async function autoApply(db: Db, upload: Upload, download: Download) {
  const all: Candidate[] = (await db('/rpc/auto_candidates', { method: 'POST', body: JSON.stringify({ p_limit: 200 }) })) || []
  const ok = all.filter(eligible)
  const out = { applied: [] as string[], already: 0, waiting: all.length - ok.length, notes: [] as string[] }
  const touched = new Set<string>()
  const mark = (id: number) =>
    db(`/answer_suggestion?id=eq.${id}&status=eq.pending`, {
      method: 'PATCH',
      headers: { Prefer: 'return=minimal' },
      // decided_at stays null: approved + null = accepted by the AI (the admin lists these)
      body: JSON.stringify({ status: 'approved' }),
    })

  const byPrompt = new Map<string, Candidate[]>()
  for (const c of ok) byPrompt.set(c.prompt_id, [...(byPrompt.get(c.prompt_id) || []), c])

  for (const [id, rows] of byPrompt) {
    if (out.applied.length >= AUTO_MAX) break
    const [prompt] = (await db(`/prompts?select=*&id=eq.${id}`)) || []
    if (!prompt) continue
    const strip = new Set<string>(prompt.strip || [])
    let answers = await loadAnswers(db, id)
    const decoys = await loadDecoys(db, id)
    for (const s of rows) {
      if (out.applied.length >= AUTO_MAX) break
      try {
        const hit = findAnswer(s.guess, buildIndex(promptFile(prompt, answers, decoys)))
        // a decoy (a known wrong answer, public.decoys): never add it, leave it for a human
        if (hit?.x) {
          out.notes.push(`${id}: skip ${s.guess} (decoy ${hit.n})`)
          continue
        }
        // already scores (someone added it since the review): just close it
        if (hit) {
          await mark(s.id)
          out.already++
          continue
        }
        let args
        if (s.verdict === 'alias') {
          const a = answers.find((x) => x.name === s.alias_of)
          const add = keysFor(strip, s.guess)
          if (!a || !add.length) { out.notes.push(`${id}: skip ${s.guess} (alias target gone or no key)`); continue }
          args = { p_id: a.id, p_name: a.name, p_keys: [...new Set([...a.keys, ...add])], p_tier: a.tier, p_pinned: a.pinned }
        } else {
          const name = (s.name || '').trim()
          const keys = keysFor(strip, name, s.guess)
          if (!name || !keys.length || answers.some((x) => x.name.toLowerCase() === name.toLowerCase())) {
            out.notes.push(`${id}: skip ${s.guess} (no name, no key or name taken)`)
            continue
          }
          // ai_save_answer takes these keys off other answers (and deletes one left with none),
          // so an AI-picked name like "Proton Saga." could quietly remove a real answer. Leave
          // any overlap for a human.
          if (answers.some((x) => x.keys.some((k) => keys.includes(k)))) {
            out.notes.push(`${id}: skip ${s.guess} (key already belongs to another answer)`)
            continue
          }
          args = { p_id: null, p_name: name, p_keys: keys, p_tier: AUTO_HINT, p_pinned: false }
        }
        await db('/rpc/ai_save_answer', { method: 'POST', body: JSON.stringify({ p_prompt: id, ...args }) })
        await mark(s.id)
        out.applied.push(`${id}: ${s.guess} → ${s.verdict === 'alias' ? `alias ${s.alias_of}` : `baru ${args.p_name}`}`)
        touched.add(id)
        answers = await loadAnswers(db, id)
      } catch (e) {
        out.notes.push(`${id}: ${s.guess}: ${(e as Error).message.slice(0, 160)}`)
      }
    }
  }

  if (touched.size) await publish(db, upload, download, [...touched])
  return out
}

const ANSWER_COLS = 'id,name,keys,tier,pinned,fact,example,pos,deleted'
const loadDecoys = async (db: Db, id: string): Promise<{ id: number; name: string; keys: string[]; fact: string; deleted: boolean }[]> =>
  (await db(`/decoys?select=id,name,keys,fact,deleted&prompt_id=eq.${id}&deleted=is.false&order=id&limit=1000`)) || []
const loadAnswers = async (db: Db, id: string): Promise<Row[]> =>
  (await db(`/answers?select=${ANSWER_COLS}&prompt_id=eq.${id}&deleted=is.false&order=id&limit=5000`)) || []

// Same as publish() in src/lib/adminDb.js, with the service key.
async function publish(db: Db, upload: Upload, download: Download, ids: string[]) {
  const stamped: { id: string; at: string }[] = []
  for (const id of ids) {
    const [prompt] = await db(`/prompts?select=*&id=eq.${id}`)
    await upload(`p/${id}.json`, promptFile(prompt, await loadAnswers(db, id), await loadDecoys(db, id)))
    stamped.push({ id, at: prompt.updated_at })
  }
  const [prompts, counts, schedule, live] = await Promise.all([
    db('/prompts?select=id,q,cat,since,hidden&order=id&limit=5000'),
    db('/rpc/answer_counts', { method: 'POST', body: '{}' }),
    db('/schedule?select=day,slots'),
    download('index.json'),
  ])
  // fix the days already played (and tomorrow) before index.json changes: see freezeSchedule
  const frozen = freezeSchedule(live, schedule)
  if (frozen.rows.length) {
    await db('/schedule?on_conflict=day', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify(frozen.rows),
    })
  }
  await upload('index.json', indexFile(prompts, Object.fromEntries((counts as { prompt_id: string; n: number }[]).map((c) => [c.prompt_id, Number(c.n)])), frozen.schedule))
  for (const s of stamped) {
    await db(`/prompts?id=eq.${s.id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ published_at: s.at }) })
  }
}
