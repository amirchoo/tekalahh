// Live admin: pass list/decide/run to the review-guesses edge function, adding REVIEW_SECRET
// here so the browser never sees it. Same job as /__admin/review on the dev server.
import { reviewBody } from '../../scripts/adminRules.js'
import { guard } from '../_admin.js'

const FN = process.env.REVIEW_FUNCTION_URL ||
  `${process.env.VITE_SUPABASE_URL || 'https://imdvfnbfuwptluvwwvfo.supabase.co'}/functions/v1/review-guesses`

export default async function handler(req, res) {
  if (!(await guard(req, res))) return
  if (req.method !== 'POST') return res.status(405).send('method')
  if (!process.env.REVIEW_SECRET) return res.status(503).send('REVIEW_SECRET belum diset di Vercel')
  let body = null
  try {
    body = reviewBody(req.body)
  } catch {
    body = null
  }
  if (!body) return res.status(400).send('bad request')
  try {
    const r = await fetch(FN, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-review-secret': process.env.REVIEW_SECRET },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(170000),
    })
    res.setHeader('Content-Type', 'application/json')
    return res.status(r.status).send(await r.text())
  } catch (e) {
    return res.status(502).send(`function unreachable: ${e.message}`)
  }
}
