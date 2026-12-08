// Dev-server endpoints for the /admin page (apply: 'serve', never in a production build).
// The live site uses api/admin/* instead, which commit to GitHub rather than writing files.
//   /__admin/overrides  read and write scripts/overrides.json, then rebuild public/data
//                       with scripts/overrides.py
//   /__admin/review     pass list/decide/run to the review-guesses edge function, adding
//                       REVIEW_SECRET from .env.local here so the browser never sees it
import { execFile } from 'node:child_process'
import fs from 'node:fs/promises'
import path from 'node:path'
import { loadEnv } from 'vite'
import { MAX_BODY, reviewBody, serialize, tidy, valid } from './adminRules.js'

const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]'])

function bad(res, code, msg) {
  res.statusCode = code
  res.setHeader('Content-Type', 'text/plain')
  res.end(msg)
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
          await fs.writeFile(file, serialize(tidy(ov)))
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
