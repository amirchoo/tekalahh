// Shared by the live admin functions (api/admin/*). Files starting with _ are not routes.
//
// Who may call: someone signed in to the /admin page whose Supabase user is listed in
// public.admins. The page sends its Supabase access token; we ask Supabase who that is
// (/auth/v1/user) and whether they are an admin (is_admin(), run as that user), so no
// password or service key lives here.
//
// Env (Vercel project settings, never in git):
//   VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY   same as the game's
//   REVIEW_SECRET                               same value as the review-guesses edge function's secret
const SUPABASE = (process.env.VITE_SUPABASE_URL || '').replace(/\/$/, '')
const ANON = process.env.VITE_SUPABASE_ANON_KEY || ''

// True when the request carries a signed-in admin's token. Otherwise answers and returns false.
export async function guard(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  if (!SUPABASE || !ANON) {
    res.status(503).send('VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY belum diset di Vercel')
    return false
  }
  const m = /^Bearer ([A-Za-z0-9._-]{20,4096})$/.exec(req.headers.authorization || '')
  if (!m) {
    res.status(401).send('Sila log masuk')
    return false
  }
  const headers = { apikey: ANON, Authorization: `Bearer ${m[1]}` }
  try {
    const who = await fetch(`${SUPABASE}/auth/v1/user`, { headers, signal: AbortSignal.timeout(10000) })
    if (!who.ok) {
      res.status(401).send('Sesi tamat, log masuk semula')
      return false
    }
    const admin = await fetch(`${SUPABASE}/rest/v1/rpc/is_admin`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: '{}',
      signal: AbortSignal.timeout(10000),
    })
    if (!admin.ok || (await admin.json()) !== true) {
      res.status(403).send('Bukan admin')
      return false
    }
    return true
  } catch (e) {
    res.status(502).send(`Supabase unreachable: ${e.message}`)
    return false
  }
}
