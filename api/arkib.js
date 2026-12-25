// /arkib (list of past days) and /arkib/<YYYY-MM-DD> (one past day: its questions, every accepted
// answer by tier, with facts). Rendered from the published files, so admin edits show within an
// hour and a new day appears by itself after midnight Malaysia time.
//
// Spoiler rule: only days before today. A question that is on today's set or any of the next
// HIDE_AHEAD days (Turun questions from 13-24 Dec come back as Naik in January) keeps its answers
// hidden until that day has passed.
import { ACTIVE_MODES, MODES, planOf, promptsForDay } from '../src/lib/game.js'
import { CAT_LABEL } from '../src/lib/categories.js'
import { dateOf, dayOfSlug, esc, page, published, send, slugOf, todayNumber } from './_html.js'

const HIDE_AHEAD = 14
const TIER_ORDER = [10, 30, 60, 85, 100]
const tierName = (t) => (MODES.naik.tiers[t]?.name || String(t)).replace(/!$/, '')

// A day's questions per mode, only ones still playable. Same list for both modes from day 13.
function dayLineup(plan, day) {
  const ok = new Set(plan.playable)
  const sets = ACTIVE_MODES.map((m) => [m, [...new Set(promptsForDay(plan, day, m))].filter((id) => ok.has(id))])
  const same = sets.every(([, ids]) => ids.join() === sets[0][1].join())
  return same ? [[null, sets[0][1]]] : sets
}

function upcoming(plan, today) {
  const ids = new Set()
  for (let d = today; d <= today + HIDE_AHEAD; d++) for (const m of ACTIVE_MODES) promptsForDay(plan, d, m).forEach((id) => ids.add(id))
  return ids
}

function questionBlock(file, entry, hidden) {
  const anchor = `s-${entry.id}`
  const cat = entry.cat && CAT_LABEL[entry.cat] ? ` · ${esc(CAT_LABEL[entry.cat])}` : ''
  let out = `<h2 id="${anchor}">${esc(entry.q)}</h2>\n<p class="meta">${file ? file.answers.length : entry.count} jawapan diterima${cat}</p>\n`
  if (hidden || !file) {
    out += `<p class="hidden">Jawapan untuk soalan ini disembunyikan buat masa ini kerana ia akan keluar semula dalam permainan tidak lama lagi. Datang semula selepas itu.</p>\n`
    return out
  }
  for (const t of TIER_ORDER) {
    const group = file.answers.filter((a) => a.t === t)
    if (!group.length) continue
    out += `<h3>${esc(tierName(t))} · ${group.length}</h3>\n<ul class="ans">\n`
    for (const a of group) out += `<li><b>${esc(a.n)}</b>${a.f ? ` <span class="f">: ${esc(a.f)}</span>` : ''}</li>\n`
    out += '</ul>\n'
  }
  return out
}

async function dayPage(res, day, today) {
  const index = await published('index.json')
  const plan = planOf(index)
  const byId = Object.fromEntries(['prompts', 'hidden', 'deleted'].flatMap((k) => index[k] || []).map((p) => [p.id, p]))
  const sets = dayLineup(plan, day)
  const ids = [...new Set(sets.flatMap(([, list]) => list))]
  const soon = upcoming(plan, today)
  const files = Object.fromEntries(await Promise.all(ids.map(async (id) =>
    [id, soon.has(id) ? null : await published(`p/${id}.json`).catch(() => null)])))
  const date = dateOf(day)
  const total = ids.reduce((n, id) => n + (files[id]?.answers.length || 0), 0)

  let body = `<h1>Soalan Tekalahh, ${esc(date)}</h1>
<p class="lead">${ids.length} soalan trivia Malaysia yang dimainkan pada ${esc(date)}, bersama ${total.toLocaleString('en-MY')} jawapan yang diterima. Setiap jawapan disusun mengikut tahap jarang: dari <b>Awam</b> (paling ramai terfikir) hingga <b>Satu dalam Sejuta</b> (paling jarang). Dalam mod Naik, jawapan yang jarang dapat markah tinggi; dalam mod Turun, jawapan yang awam pula menang.</p>
<p><a class="cta" href="/">Main soalan hari ini</a></p>
`
  for (const [mode, list] of sets) {
    if (mode) body += `<h2>Soalan ${esc(MODES[mode].name)}</h2>\n`
    body += `<ol class="toc">${list.map((id) => `<li><a href="#s-${esc(id)}">${esc(byId[id]?.q || id)}</a></li>`).join('')}</ol>\n`
  }
  const shown = new Set()
  for (const [, list] of sets) for (const id of list) {
    if (shown.has(id) || !byId[id]) continue
    shown.add(id)
    body += questionBlock(files[id], byId[id], soon.has(id))
  }
  const prev = day > 1 ? `<a href="/arkib/${slugOf(day - 1)}">‹ ${esc(dateOf(day - 1))}</a>` : ''
  const next = day + 1 < today ? `<a href="/arkib/${slugOf(day + 1)}">${esc(dateOf(day + 1))} ›</a>` : ''
  body += `<h2>Hari lain</h2>\n<p>${[prev, '<a href="/arkib">Semua hari</a>', next].filter(Boolean).join(' · ')}</p>\n`

  const qs = ids.slice(0, 3).map((id) => byId[id]?.q).filter(Boolean).join('; ')
  send(res, 200, page({
    title: `Soalan & jawapan Tekalahh ${date} · Trivia harian Malaysia`,
    description: `Jawapan trivia Tekalahh ${date}: ${qs}. Semua jawapan diterima, disusun dari Awam hingga Satu dalam Sejuta.`,
    path: `/arkib/${slugOf(day)}`,
    body,
  }))
}

async function listPage(res, today) {
  const index = await published('index.json')
  const plan = planOf(index)
  const byId = Object.fromEntries(['prompts', 'hidden', 'deleted'].flatMap((k) => index[k] || []).map((p) => [p.id, p]))
  let items = ''
  for (let d = today - 1; d >= 1; d--) {
    const ids = [...new Set(dayLineup(plan, d).flatMap(([, list]) => list))]
    items += `<li><a href="/arkib/${slugOf(d)}">${esc(dateOf(d))}</a> · ${ids.length} soalan<div class="qs">${ids.map((id) => esc(byId[id]?.q || id)).join(' · ')}</div></li>\n`
  }
  const body = `<h1>Arkib soalan Tekalahh</h1>
<p class="lead">Tekalahh ialah trivia harian tentang Malaysia: makanan, tempat, lagu, kartun, sejarah dan banyak lagi. Setiap hari ada soalan baharu, dan setiap soalan ada ratusan jawapan yang diterima. Di sini anda boleh baca semula soalan hari-hari lepas bersama semua jawapannya dan fakta ringkas tentang setiap satu.</p>
<p><a class="cta" href="/">Main soalan hari ini</a></p>
<ul class="days">
${items || '<li>Belum ada hari lepas.</li>'}
</ul>`
  send(res, 200, page({
    title: 'Arkib soalan & jawapan Tekalahh · Trivia harian Malaysia',
    description: 'Semua soalan Tekalahh hari-hari lepas, bersama setiap jawapan yang diterima dan fakta ringkasnya. Trivia harian tentang Malaysia.',
    path: '/arkib',
    body,
  }))
}

export default async function handler(req, res) {
  const today = todayNumber()
  const slug = new URL(req.url, 'https://x').searchParams.get('day')
  try {
    if (!slug) return await listPage(res, today)
    const day = dayOfSlug(slug)
    if (!day || day < 1 || day >= today) {
      return send(res, 404, page({ title: 'Tiada di arkib · Tekalahh', description: 'Hari ini tiada di arkib.', path: '/arkib',
        body: '<h1>Tiada di arkib</h1><p>Hari ini belum ada di arkib. Soalan hari ini masuk arkib selepas 12 tengah malam waktu Malaysia.</p><p><a href="/arkib">Lihat semua hari</a></p>' }), 300)
    }
    return await dayPage(res, day, today)
  } catch (e) {
    console.error(e)
    return send(res, 503, page({ title: 'Cuba sebentar lagi · Tekalahh', description: 'Arkib tidak dapat dimuatkan.', path: '/arkib',
      body: '<h1>Cuba sebentar lagi</h1><p>Arkib tidak dapat dimuatkan sekarang.</p>' }), 60)
  }
}
