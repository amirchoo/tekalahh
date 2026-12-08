// Dev-server-only endpoints for the /admin page. Never part of a production build
// (apply: 'serve'), and the page that calls them is stripped from prod bundles too.
//   /__admin/overrides  read and write scripts/overrides.json, then rebuild public/data
//                       with scripts/overrides.py
//   /__admin/review     pass list/decide/run to the review-guesses edge function, adding
//                       REVIEW_SECRET from .env.local here so the browser never sees it
import { execFile } from 'node:child_process'
import fs from 'node:fs/promises'
import path from 'node:path'
import { loadEnv } from 'vite'

const ID = /^[a-z0-9-]{1,48}$/
const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]'])
const MAX_BODY = 2 * 1024 * 1024

function bad(res, code, msg) {
  res.statusCode = code
  res.setHeader('Content-Type', 'text/plain')
  res.end(msg)
}

// Shape check only; overrides.py does the content checks (tiers etc.) when it applies them.
function valid(ov) {
  if (!ov || typeof ov !== 'object' || Array.isArray(ov)) return false
  const str = (s, max) => typeof s === 'string' && s.length <= max
  for (const [id, p] of Object.entries(ov)) {
    if (!ID.test(id) || !p || typeof p !== 'object' || Array.isArray(p)) return false
    for (const k of Object.keys(p)) if (!['q', 'edit', 'remove', 'add'].includes(k)) return false
    if (p.q !== undefined && !str(p.q, 200)) return false
    if (p.remove !== undefined && !(Array.isArray(p.remove) && p.remove.every((n) => str(n, 120)))) return false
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

// Only this machine, and only our page: the custom header makes any cross-site request need
// a CORS preflight, which these handlers refuse. The Host check stops DNS-rebinding pages
// from reaching them under another name.
function allowed(req) {
  const host = (req.headers.host || '').replace(/:\d+$/, '')
  return LOCAL.has(host) && req.headers['x-tekalahh-admin'] === '1'
}

function readBody(req, max, done) {
  let size = 0
  const chunks = []
  req.on('data', (c) => {
    size += c.length
    if (size > max) req.destroy()
    else chunks.push(c)
  })
  req.on('end', () => done(Buffer.concat(chunks).toString('utf8')))
}

// Only these three shapes are forwarded.
function reviewBody(b) {
  if (!b || typeof b !== 'object') return null
  if (b.action === 'list' || b.action === 'run') return { action: b.action }
  if (b.action === 'decide' && Number.isSafeInteger(b.id) && b.id > 0 && ['approved', 'rejected'].includes(b.status)) {
    return { action: 'decide', id: b.id, status: b.status }
  }
  return null
}

export default function adminPlugin() {
  return {
    name: 'tekalahh-admin',
    apply: 'serve',
    configureServer(server) {
      const root = server.config.root
      const file = path.join(root, 'scripts', 'overrides.json')

      const env = loadEnv(server.config.mode, root, '')
      const fnUrl = env.REVIEW_FUNCTION_URL || (env.VITE_SUPABASE_URL ? `${env.VITE_SUPABASE_URL}/functions/v1/review-guesses` : '')

      server.middlewares.use('/__admin/review', (req, res) => {
        if (!allowed(req)) return bad(res, 403, 'forbidden')
        if (req.method !== 'POST') return bad(res, 405, 'method')
        if (!fnUrl || !env.REVIEW_SECRET) return bad(res, 503, 'REVIEW_SECRET or VITE_SUPABASE_URL missing from .env.local')
        readBody(req, 1024, async (txt) => {
          let body
          try {
            body = reviewBody(JSON.parse(txt))
          } catch {
            body = null
          }
          if (!body) return bad(res, 400, 'bad request')
          try {
            const r = await fetch(fnUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'x-review-secret': env.REVIEW_SECRET },
              body: JSON.stringify(body),
              signal: AbortSignal.timeout(160000),
            })
            res.statusCode = r.status
            res.setHeader('Content-Type', 'application/json')
            res.end(await r.text())
          } catch (e) {
            bad(res, 502, `function unreachable: ${e.message}`)
          }
        })
      })

      server.middlewares.use('/__admin/overrides', (req, res) => {
        if (!allowed(req)) return bad(res, 403, 'forbidden')

        if (req.method === 'GET') {
          fs.readFile(file, 'utf8')
            .catch(() => '{}')
            .then((txt) => {
              res.setHeader('Content-Type', 'application/json')
              res.end(txt)
            })
          return
        }
        if (req.method !== 'POST') return bad(res, 405, 'method')

        readBody(req, MAX_BODY, async (txt) => {
          let ov
          try {
            ov = JSON.parse(txt)
          } catch {
            return bad(res, 400, 'bad json')
          }
          if (!valid(ov)) return bad(res, 400, 'bad overrides')
          // drop empty prompt entries so the file stays readable
          for (const [id, p] of Object.entries(ov)) {
            if (p.edit && !Object.keys(p.edit).length) delete p.edit
            if (p.remove && !p.remove.length) delete p.remove
            if (p.add && !p.add.length) delete p.add
            if (!p.q) delete p.q
            if (!Object.keys(p).length) delete ov[id]
          }
          const sorted = Object.fromEntries(Object.entries(ov).sort(([a], [b]) => a.localeCompare(b)))
          await fs.writeFile(file, JSON.stringify(sorted, null, 2) + '\n')
          execFile('python3', [path.join(root, 'scripts', 'overrides.py')], { cwd: root, timeout: 30000 }, (err, _out, log) => {
            res.setHeader('Content-Type', 'application/json')
            res.statusCode = err ? 500 : 200
            res.end(JSON.stringify({ ok: !err, log: String(log || err?.message || '').trim() }))
          })
        })
      })
    },
  }
}
