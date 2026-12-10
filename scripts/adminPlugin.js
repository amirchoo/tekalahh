// Dev-server endpoint for the /admin page (apply: 'serve', never in a production build).
// Questions and answers go straight to Supabase from the page (src/lib/adminDb.js); this is
// only the AI review proxy. The live site uses api/admin/review.js instead.
//   /__admin/review     pass list/decide/run to the review-guesses edge function, adding
//                       REVIEW_SECRET from .env.local here so the browser never sees it
import { loadEnv } from 'vite'
import { reviewBody } from './adminRules.js'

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
    },
  }
}
