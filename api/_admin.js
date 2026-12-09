// Shared by the live admin functions (api/admin/*). Files starting with _ are not routes.
//
// Env (Vercel project settings, never in git):
//   ADMIN_PASSWORD   what the /admin page asks for; 20+ characters or every call is refused
//   GITHUB_TOKEN     fine-grained token for this repo only, Contents: read and write
//   REVIEW_SECRET    same value as the review-guesses edge function's secret
import { createHash, timingSafeEqual } from 'node:crypto'

const REPO = process.env.GITHUB_REPO || 'amirchoo/tekalahh'
const BRANCH = process.env.GITHUB_BRANCH || 'main'
const FILE = 'scripts/overrides.json'

const digest = (s) => createHash('sha256').update(String(s)).digest()

// True when the request carries the admin password. Otherwise answers and returns false.
// Comparing fixed-length digests keeps the check constant-time whatever was sent.
export function guard(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  const want = process.env.ADMIN_PASSWORD
  if (!want || want.length < 20) {
    res.status(503).send('ADMIN_PASSWORD belum diset (20+ aksara) di Vercel')
    return false
  }
  const got = req.headers['x-admin-key']
  if (typeof got !== 'string' || !got || !timingSafeEqual(digest(got), digest(want))) {
    res.status(401).send('Kata laluan salah')
    return false
  }
  return true
}

async function github(path, opts = {}) {
  if (!process.env.GITHUB_TOKEN) throw Object.assign(new Error('GITHUB_TOKEN belum diset di Vercel'), { status: 503 })
  return fetch(`https://api.github.com/repos/${REPO}${path}`, {
    ...opts,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'tekalahh-admin',
      ...opts.headers,
    },
    signal: AbortSignal.timeout(20000),
  })
}

// GitHub's own reason (e.g. "Resource not accessible by personal access token") so the page
// says why, not only the status.
async function fail(r) {
  let why = ''
  try {
    why = (await r.json()).message || ''
  } catch {
    why = ''
  }
  const err = new Error(`GitHub ${r.status}${why ? `: ${why}` : ''}`)
  // 401/403 is a token problem on our side, not a bad gateway
  if (r.status === 401 || r.status === 403) err.status = 503
  return err
}

// The overrides file as it is on GitHub now, with its blob sha (the version a save must name).
export async function readOverrides() {
  const r = await github(`/contents/${FILE}?ref=${BRANCH}`)
  if (!r.ok) throw await fail(r)
  const meta = await r.json()
  let b64 = meta.encoding === 'base64' ? meta.content : ''
  if (!b64) {
    // the contents API leaves files over 1 MB empty; fetch the blob instead
    const blob = await github(`/git/blobs/${meta.sha}`)
    if (!blob.ok) throw await fail(blob)
    b64 = (await blob.json()).content
  }
  return { text: Buffer.from(b64, 'base64').toString('utf8'), sha: meta.sha }
}

// Commit a new version. sha must be the version the page read: if someone (or another device)
// saved in between, GitHub refuses with 409 and nothing is overwritten.
export async function writeOverrides(text, sha, message) {
  const r = await github(`/contents/${FILE}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message, content: Buffer.from(text, 'utf8').toString('base64'), sha, branch: BRANCH }),
  })
  if (r.status === 409 || r.status === 422) return { conflict: true }
  if (!r.ok) throw await fail(r)
  const out = await r.json()
  return { sha: out.content.sha, commit: out.commit.sha }
}
