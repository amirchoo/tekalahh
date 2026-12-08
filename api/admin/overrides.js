// Live admin: read and save scripts/overrides.json.
//   GET   the file from GitHub; its version (blob sha) comes back in the x-version header
//   POST  the whole overrides object, with x-version = the version it was based on.
//         It is committed to main, which makes Vercel rebuild: the build runs
//         scripts/overrides.py, so the fix is live once that deploy finishes (~1-2 min).
import { MAX_BODY, serialize, tidy, valid } from '../../scripts/adminRules.js'
import { guard, readOverrides, writeOverrides } from '../_admin.js'

const SHA = /^[0-9a-f]{40}$/

// Commit message from the page: URI-encoded in a header, so decode, strip control chars, cap it.
function message(raw) {
  let s = ''
  try {
    s = decodeURIComponent(String(raw || ''))
  } catch {
    s = ''
  }
  // eslint-disable-next-line no-control-regex -- stripping control chars is the point
  s = s.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 120)
  return `Admin: ${s || 'fix'}`
}

export default async function handler(req, res) {
  if (!guard(req, res)) return
  try {
    if (req.method === 'GET') {
      const { text, sha } = await readOverrides()
      res.setHeader('x-version', sha)
      res.setHeader('Content-Type', 'application/json')
      return res.status(200).send(text)
    }
    if (req.method !== 'POST') return res.status(405).send('method')

    let ov
    try {
      ov = req.body
    } catch {
      return res.status(400).send('bad json')
    }
    const text = ov && valid(ov) ? serialize(tidy(ov)) : null
    if (!text) return res.status(400).send('bad overrides')
    if (text.length > MAX_BODY) return res.status(413).send('too big')
    const base = req.headers['x-version']
    if (typeof base !== 'string' || !SHA.test(base)) return res.status(400).send('Tiada versi. Reload page.')

    const out = await writeOverrides(text, base, message(req.headers['x-admin-msg']))
    if (out.conflict) return res.status(409).send('Fix dah berubah sejak page dibuka (mungkin dari Mac atau phone lain). Reload dulu.')
    res.setHeader('x-version', out.sha)
    return res.status(200).json({ ok: true, live: false, commit: out.commit })
  } catch (e) {
    return res.status(e.status || 502).send(e.message)
  }
}
