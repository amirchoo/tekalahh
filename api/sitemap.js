// /sitemap.xml: the game, the text pages and every past day in the archive. A new day is added
// by itself after midnight Malaysia time (cached an hour).
import { SITE, slugOf, todayNumber } from './_html.js'

export default function handler(req, res) {
  const today = todayNumber()
  const urls = [
    ['/', 'daily'],
    ['/arkib', 'daily'],
    ['/tentang', 'monthly'],
    ['/privasi', 'monthly'],
  ]
  for (let d = today - 1; d >= 1; d--) urls.push([`/arkib/${slugOf(d)}`, 'weekly'])
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(([p, f]) => `  <url><loc>${SITE}${p}</loc><changefreq>${f}</changefreq></url>`).join('\n')}
</urlset>
`
  res.statusCode = 200
  res.setHeader('Content-Type', 'application/xml; charset=utf-8')
  res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=3600, stale-while-revalidate=86400')
  res.end(xml)
}
