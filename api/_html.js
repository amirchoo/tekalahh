// Plain-HTML pages for search engines and readers without JavaScript: /arkib, /arkib/<tarikh>,
// /tentang, /privasi, /sitemap.xml (Cho, 2026-12-25, so AdSense sees real text). No ads and no
// scripts on these pages. Files starting with _ are not deployed as functions.
import { EPOCH, dateOf, todayNumber } from '../src/lib/game.js'

export const SITE = 'https://tekalahh.com'
const STORAGE = `${process.env.VITE_SUPABASE_URL || 'https://imdvfnbfuwptluvwwvfo.supabase.co'}/storage/v1/object/public/data`

// Published files (same ones the game reads), kept a few minutes per warm instance.
const memo = new Map()
export async function published(file) {
  const hit = memo.get(file)
  if (hit && Date.now() - hit.at < 5 * 60 * 1000) return hit.data
  const r = await fetch(`${STORAGE}/${file}`)
  if (!r.ok) throw new Error(`${file}: HTTP ${r.status}`)
  const data = await r.json()
  memo.set(file, { at: Date.now(), data })
  return data
}

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

// Day number <-> "2026-12-20" (Malaysia date).
const LAUNCH = Date.parse(`${EPOCH}T00:00:00Z`)
export const slugOf = (day) => new Date(LAUNCH + (day - 1) * 86400000).toISOString().slice(0, 10)
export function dayOfSlug(slug) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(slug || '')) return null
  const t = Date.parse(`${slug}T00:00:00Z`)
  if (Number.isNaN(t)) return null
  return Math.round((t - LAUNCH) / 86400000) + 1
}
export { dateOf, todayNumber }

// Cached at Vercel's edge: an hour fresh, then served stale for a day while it refreshes.
export function send(res, status, html, maxAge = 3600) {
  res.statusCode = status
  res.setHeader('Content-Type', 'text/html; charset=utf-8')
  res.setHeader('Cache-Control', `public, max-age=0, s-maxage=${maxAge}, stale-while-revalidate=86400`)
  res.end(html)
}

const CSS = `
:root{--ink:#0e1511;--paper:#f4f6f2;--sign:#00693e;--sign-deep:#005632;--muted:#5b6761;--line:#d5ddd8;--yellow:#ffc20e}
*{box-sizing:border-box}
body{margin:0;background:var(--paper);color:var(--ink);font:16px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
a{color:var(--sign-deep);font-weight:700}
header{background:var(--sign);color:#fff;border-bottom:4px solid var(--yellow)}
.bar{max-width:760px;margin:0 auto;padding:12px 16px;display:flex;align-items:center;gap:14px;flex-wrap:wrap}
.logo{color:#fff;text-decoration:none;font-weight:900;font-size:22px;letter-spacing:.02em}
nav{display:flex;gap:14px;flex-wrap:wrap;margin-left:auto;font-size:15px}
nav a{color:#fff}
main{max-width:760px;margin:0 auto;padding:20px 16px 40px}
h1{font-size:26px;line-height:1.2;margin:4px 0 10px}
h2{font-size:21px;line-height:1.25;margin:34px 0 6px;padding-top:14px;border-top:2px solid var(--line)}
h3{font-size:14px;text-transform:uppercase;letter-spacing:.06em;color:var(--sign-deep);margin:18px 0 6px}
.lead{font-size:17px}
.meta{color:var(--muted);font-size:14px;margin:0 0 6px}
.cta{display:inline-block;background:var(--sign);color:#fff;text-decoration:none;padding:10px 16px;border-radius:10px;margin:8px 0}
ul.ans{margin:0;padding-left:20px}
ul.ans li{margin:3px 0}
ul.ans .f{color:var(--muted)}
.days{list-style:none;padding:0;margin:0}
.days li{padding:12px 0;border-bottom:1px solid var(--line)}
.days .qs{color:var(--muted);font-size:14.5px}
.toc{padding-left:20px}
.hidden{background:#fff;border:2px dashed var(--line);border-radius:10px;padding:10px 14px}
footer{max-width:760px;margin:0 auto;padding:18px 16px 30px;color:var(--muted);font-size:13.5px;border-top:2px solid var(--line)}
`

// The shared page frame. path = canonical path, e.g. "/arkib/2026-12-20".
export function page({ title, description, path, body }) {
  return `<!doctype html>
<html lang="ms">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${SITE}${path}">
<link rel="icon" type="image/svg+xml" href="/favicon.svg">
<meta name="theme-color" content="#00693e">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Tekalahh">
<meta property="og:locale" content="ms_MY">
<meta property="og:url" content="${SITE}${path}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:image" content="${SITE}/og.png">
<style>${CSS}</style>
</head>
<body>
<header><div class="bar"><a class="logo" href="/">Tekalahh</a>
<nav><a href="/">Main hari ini</a><a href="/arkib">Arkib soalan</a><a href="/tentang">Tentang</a><a href="/privasi">Privasi</a></nav></div></header>
<main>
${body}
</main>
<footer>Senarai jawapan dibina daripada Wikipedia (<a href="https://creativecommons.org/licenses/by-sa/4.0/deed.ms">CC BY-SA 4.0</a>) dan sumber lain yang dipercayai, kemudian disemak secara manual. Tekalahh ialah projek bebas, bukan milik mana-mana syarikat atau agensi kerajaan.</footer>
</body>
</html>`
}
