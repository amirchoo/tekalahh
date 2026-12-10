// Review page at /admin. Same page, two backends:
//   npm run dev  scripts/adminPlugin.js writes scripts/overrides.json and rebuilds public/data
//                at once; push with git to put fixes live.
//   live site    api/admin/* asks for the admin password and commits overrides.json to GitHub;
//                Vercel rebuilds and the fix is live in ~1-2 min. git pull before editing locally.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { buildIndex, findAnswer, keyify, norm } from './lib/match.js'
import { MODES, PER_DAY, promptsForDay, todayNumber } from './lib/game.js'
import { SCHEDULE } from '../scripts/adminRules.js'
import { CATEGORIES, CAT_LABEL } from './lib/categories.js'
import './admin.css'

const TIERS = [10, 30, 60, 85, 100]
const DEV = import.meta.env.DEV
const API = DEV ? '/__admin' : '/api/admin'
const KEY = 'tekalahh-admin-key'
const apiHeaders = (extra) => ({ 'x-tekalahh-admin': '1', ...(DEV ? {} : { 'x-admin-key': localStorage.getItem(KEY) || '' }), ...extra })
// Live only: the GitHub version of overrides.json this page last read or wrote. A save names it,
// so a page that is out of date (another device saved since) gets a 409 instead of overwriting.
let version = ''
const SMALL = 30 // same as MIN_ANSWERS in scripts/overrides.py: fewer = hidden from the daily list
const PAGE = 80
const tierName = (t) => MODES.naik.tiers[t]?.name || t
const LAUNCH = Date.UTC(2026, 11, 8)
const dateOf = (day) =>
  new Date(LAUNCH + (day - 1) * 86400000).toLocaleDateString('ms-MY', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })

async function fetchJSON(url, opts) {
  const r = await fetch(url, { cache: 'no-store', ...opts })
  if (!r.ok) throw Object.assign(new Error(`${r.status} ${await r.text()}`), { status: r.status })
  const v = r.headers.get('x-version')
  if (v) version = v
  return r.json()
}

const getOverrides = () => fetchJSON(`${API}/overrides`, { headers: apiHeaders() })
const putOverrides = (next, msg) =>
  fetchJSON(`${API}/overrides`, {
    method: 'POST',
    headers: apiHeaders({ 'Content-Type': 'application/json', 'x-version': version, 'x-admin-msg': encodeURIComponent(msg) }),
    body: JSON.stringify(next),
  })

const clone = (x) => JSON.parse(JSON.stringify(x))
const splitAliases = (s) => s.split(',').map((x) => x.trim()).filter(Boolean)
const hasFact = (a) => !!(a.f || a.e)
const fixCountOf = (p) =>
  p ? (p.q ? 1 : 0) + (p.hide ? 1 : 0) + (p.order ? 1 : 0) + Object.keys(p.edit || {}).length + (p.remove || []).length + (p.add || []).length : 0

// where a displayed answer lives in the overrides: an added entry, or an edit keyed by its base name
function locate(fixes, name) {
  const ai = (fixes.add || []).findIndex((a) => a.n === name)
  if (ai !== -1) return { kind: 'add', at: ai }
  const key = Object.keys(fixes.edit || {}).find((k) => (fixes.edit[k].n || k) === name)
  return { kind: 'edit', key: key || name }
}

function stats(d) {
  const dist = TIERS.map((t) => d.answers.filter((a) => a.t === t).length)
  const factless = d.answers.filter((a) => !hasFact(a)).length
  return { n: d.answers.length, dist, factless }
}

export default function Admin() {
  const [unlocked, setUnlocked] = useState(() => DEV || !!localStorage.getItem(KEY))
  const [why, setWhy] = useState('')
  const lock = useCallback((msg) => {
    localStorage.removeItem(KEY)
    setWhy(msg)
    setUnlocked(false)
  }, [])
  if (!unlocked) return <Login why={why} onDone={() => setUnlocked(true)} />
  return <AdminApp onLocked={lock} />
}

function Login({ why, onDone }) {
  const [pw, setPw] = useState('')
  return (
    <div className="adm">
      <form
        className="adm-login"
        onSubmit={(e) => {
          e.preventDefault()
          if (!pw) return
          localStorage.setItem(KEY, pw)
          onDone()
        }}
      >
        <strong>Tekalahh Admin</strong>
        {why && <p className="adm-login-err">{why}</p>}
        <input type="password" autoComplete="current-password" autoFocus placeholder="Kata laluan" value={pw} onChange={(e) => setPw(e.target.value)} />
        <button type="submit">Masuk</button>
      </form>
    </div>
  )
}

function AdminApp({ onLocked }) {
  const [all, setAll] = useState(null) // id -> prompt data (local, ~1 MB)
  const [order, setOrder] = useState([]) // every prompt id, hidden ones included
  const [visible, setVisible] = useState([]) // ids in the daily list
  const [sinceOf, setSinceOf] = useState({}) // id -> day it joins the schedule (from index.json)
  const [ov, setOv] = useState({})
  const [sel, setSel] = useState(null)
  const [tab, setTab] = useState('ringkasan')
  const [busy, setBusy] = useState(false)
  const [toast, setToast] = useState(null) // {msg, err}
  const toastTimer = useRef(0)
  const pending = useRef(new Map()) // live only: prompt id -> {before, saves, left} waiting for a deploy
  const [waiting, setWaiting] = useState(0)

  const say = useCallback((msg, err = false) => {
    clearTimeout(toastTimer.current)
    setToast({ msg, err })
    if (!err) toastTimer.current = setTimeout(() => setToast(null), 2500)
  }, [])

  useEffect(() => {
    ;(async () => {
      const [idx, o] = await Promise.all([fetchJSON('/data/index.json'), getOverrides()])
      const every = [...idx.prompts, ...(idx.hidden || []), ...(idx.deleted || [])].sort((a, b) => a.id.localeCompare(b.id))
      const data = await Promise.all(every.map((p) => fetchJSON(`/data/p/${p.id}.json`)))
      setOrder(every.map((p) => p.id))
      setSinceOf(Object.fromEntries(every.filter((p) => p.since > 1).map((p) => [p.id, p.since])))
      setVisible(idx.prompts.map((p) => p.id))
      setAll(Object.fromEntries(data.map((d) => [d.id, d])))
      setOv(o)
    })().catch((e) => (e.status === 401 ? onLocked('Kata laluan salah.') : say(`Tak dapat load: ${e.message}`, true)))
  }, [say, onLocked])

  // Live only: after a save, poll the changed prompts until the new deploy serves them.
  useEffect(() => {
    if (DEV) return
    const t = setInterval(async () => {
      for (const [pid, w] of pending.current) {
        if (--w.left < 0) {
          pending.current.delete(pid)
          continue
        }
        try {
          const fresh = await fetchJSON(`/data/p/${pid}.json?v=${Date.now()}`)
          if (JSON.stringify(fresh) === w.before) continue
          const idx = await fetchJSON(`/data/index.json?v=${Date.now()}`)
          setAll((a) => ({ ...a, [pid]: fresh }))
          setVisible(idx.prompts.map((p) => p.id))
          w.before = JSON.stringify(fresh)
          if (--w.saves <= 0) pending.current.delete(pid)
          say(`Live: ${fresh.q}`)
        } catch {
          // keep trying until w.left runs out
        }
      }
      setWaiting(pending.current.size)
    }, 10000)
    return () => clearInterval(t)
  }, [say])

  const open = (id) => { setSel(id); setTab('soalan') }

  // Write the whole overrides object. Dev: rebuilt at once, reload the changed prompt.
  // Live: committed to GitHub, the prompt updates when the deploy lands. Resolves true on success.
  const save = async (next, msg, pid = sel) => {
    setBusy(true)
    try {
      const r = await putOverrides(next, msg)
      if (!r.ok) throw new Error(r.log)
      if (!DEV && !pid) {
        setOv(clone(next))
        say(`✓ ${msg} · live dalam ~2 minit`)
        return true
      }
      if (!DEV) {
        setOv(clone(next))
        const w = pending.current.get(pid)
        if (w) {
          w.saves += 1
          w.left = 30
        } else {
          pending.current.set(pid, { before: JSON.stringify(all[pid]), saves: 1, left: 30 })
        }
        setWaiting(pending.current.size)
        say(`✓ ${msg} · live dalam ~2 minit`)
        return true
      }
      const [o, fresh, idx] = await Promise.all([
        getOverrides(),
        pid ? fetchJSON(`/data/p/${pid}.json`) : null,
        fetchJSON('/data/index.json'),
      ])
      setOv(o)
      setVisible(idx.prompts.map((p) => p.id))
      if (fresh) setAll((a) => ({ ...a, [pid]: fresh }))
      say(`✓ ${msg}`)
      return true
    } catch (e) {
      if (e.status === 401) onLocked('Kata laluan salah atau dah ditukar.')
      say(`Gagal simpan: ${e.message}`, true)
      return false
    } finally {
      setBusy(false)
    }
  }

  if (!all) {
    return (
      <div className="adm">
        <p className="adm-loading">{toast?.msg || 'Loading 78 soalan…'}</p>
      </div>
    )
  }

  const totalFixes = Object.entries(ov).reduce((s, [k, p]) => s + (k === SCHEDULE ? 0 : fixCountOf(p)), 0)
  const deleted = order.filter((id) => ov[id]?.hide)
  // what the game will serve once the latest save is live
  const catOf = Object.fromEntries(order.filter((id) => ov[id]?.cat).map((id) => [id, ov[id].cat]))
  const plan = { pool: order, playable: visible.filter((id) => !ov[id]?.hide), pins: ov[SCHEDULE] || {}, catOf, sinceOf }

  return (
    <div className="adm">
      <header className="adm-top">
        <div className="adm-brand">
          <strong>Tekalahh</strong>
          <span>Admin</span>
        </div>
        <nav>
          {[
            ['ringkasan', 'Ringkasan'],
            ['soalan', 'Soalan'],
            ['cadangan', 'Cadangan AI'],
            ['jadual', 'Jadual'],
          ].map(([k, label]) => (
            <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{label}</button>
          ))}
        </nav>
        <span className="adm-top-note">
          {plan.playable.length} dalam jadual · {order.length - visible.length - deleted.filter((id) => !visible.includes(id)).length} tersembunyi{deleted.length ? ` · ${deleted.length} dipadam` : ''} · {totalFixes ? `${totalFixes} fix` : 'tiada fix'} · {DEV ? 'dev' : 'live'}
          {waiting > 0 && ` · ${waiting} menunggu deploy`}
        </span>
      </header>

      {tab === 'ringkasan' && <Overview all={all} order={order} ov={ov} onOpen={open} />}
      {tab === 'jadual' && <Schedule all={all} plan={plan} ov={ov} busy={busy} save={save} onOpen={open} />}
      {tab === 'cadangan' && <Suggestions all={all} ov={ov} busy={busy} save={save} say={say} onOpen={open} />}
      {tab === 'soalan' && (
        <div className="adm-split">
          <Sidebar all={all} order={order} ov={ov} sel={sel} onSel={setSel} />
          {sel && all[sel] ? (
            <Editor key={sel} prompt={all[sel]} fixes={ov[sel] || {}} ov={ov} busy={busy} save={save} pinnedOn={pinnedDays(ov[SCHEDULE], sel)} />
          ) : (
            <section className="adm-empty">Pilih soalan di kiri, atau buka dari Ringkasan.</section>
          )}
        </div>
      )}

      {toast && (
        <div className={`adm-toast ${toast.err ? 'err' : ''}`} role="status">
          <span>{toast.msg}</span>
          {toast.err && <button onClick={() => setToast(null)}>Tutup</button>}
        </div>
      )}
    </div>
  )
}

/* ---------- overview ---------- */

const COLS = [
  ['q', 'Soalan'],
  ['n', 'Jawapan'],
  ['factless', 'Tiada fakta'],
  ['dist', 'Taburan tahap'],
  ['fixes', 'Fix'],
]

function Overview({ all, order, ov, onOpen }) {
  const [sort, setSort] = useState({ k: 'q', dir: 1 })
  const [filter, setFilter] = useState('')
  const [only, setOnly] = useState(null) // 'small' | 'factless' | 'fixed'

  const rows = order.map((id) => ({ id, q: all[id].q, fixes: fixCountOf(ov[id]), ...stats(all[id]) }))
  const sum = {
    prompts: rows.length,
    answers: rows.reduce((s, r) => s + r.n, 0),
    factless: rows.reduce((s, r) => s + r.factless, 0),
    small: rows.filter((r) => r.n < SMALL).length,
    fixed: rows.filter((r) => r.fixes).length,
  }

  const f = filter.trim().toLowerCase()
  const shown = rows
    .filter((r) => !f || r.id.includes(f) || r.q.toLowerCase().includes(f))
    .filter((r) => !only || (only === 'small' ? r.n < SMALL : only === 'factless' ? r.factless : r.fixes))
    .sort((a, b) => {
      const k = sort.k
      const va = k === 'q' ? a.id : k === 'dist' ? a.dist[4] / (a.n || 1) : a[k]
      const vb = k === 'q' ? b.id : k === 'dist' ? b.dist[4] / (b.n || 1) : b[k]
      return (va < vb ? -1 : va > vb ? 1 : 0) * sort.dir
    })

  const card = (key, value, label, hint) => (
    <button className={`adm-stat ${key && only === key ? 'on' : ''}`} onClick={() => key && setOnly(only === key ? null : key)} disabled={!key}>
      <b>{value}</b>
      <span>{label}</span>
      {hint && <small>{hint}</small>}
    </button>
  )

  return (
    <main className="adm-page">
      <div className="adm-stats">
        {card(null, sum.prompts - sum.small, 'soalan dalam jadual')}
        {card(null, sum.answers.toLocaleString(), 'jawapan')}
        {card('factless', sum.factless, 'tiada fakta', 'klik untuk tapis')}
        {card('small', sum.small, `tersembunyi (<${SMALL} jawapan)`, 'tambah jawapan untuk hidupkan')}
        {card('fixed', sum.fixed, 'soalan ada fix')}
      </div>

      <div className="adm-bar">
        <input className="adm-input" placeholder="Cari soalan…" value={filter} onChange={(e) => setFilter(e.target.value)} />
        <span className="adm-muted">{shown.length} soalan</span>
      </div>

      <div className="adm-table-wrap">
        <table className="adm-table">
          <thead>
            <tr>
              {COLS.map(([k, label]) => (
                <th key={k} className={k === 'q' ? '' : 'num'}>
                  <button onClick={() => setSort({ k, dir: sort.k === k ? -sort.dir : k === 'q' ? 1 : -1 })}>
                    {label}{sort.k === k ? (sort.dir === 1 ? ' ↑' : ' ↓') : ''}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.id} className={r.n < SMALL ? 'hidden' : ''} onClick={() => onOpen(r.id)}>
                <td>
                  <div className="adm-cell-q">{r.q}</div>
                  <div className="adm-mono">{r.id}</div>
                </td>
                <td className="num">
                  {r.n}
                  {r.n < SMALL && <span className="adm-flag warn">tersembunyi</span>}
                </td>
                <td className="num">{r.factless || <span className="adm-muted">0</span>}</td>
                <td className="num"><TierBar dist={r.dist} /></td>
                <td className="num">{r.fixes ? <span className="adm-flag fix">{r.fixes}</span> : <span className="adm-muted">–</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </main>
  )
}

function TierBar({ dist }) {
  const n = dist.reduce((a, b) => a + b, 0) || 1
  return (
    <span className="adm-tierbar" title={TIERS.map((t, i) => `${t}: ${dist[i]}`).join(' · ')}>
      {TIERS.map((t, i) => (dist[i] ? <i key={t} className={`bg${t}`} style={{ width: `${(dist[i] / n) * 100}%` }} /> : null))}
    </span>
  )
}

/* ---------- sidebar ---------- */

function Sidebar({ all, order, ov, sel, onSel }) {
  const [q, setQ] = useState('')
  const [closed, setClosed] = useState({})
  // grouped by topic category (admin-set), in the order of src/lib/categories.js
  const groups = useMemo(() => {
    const g = new Map([...CATEGORIES.map(([k]) => [k, []]), ['', []]])
    for (const id of order) g.get(CAT_LABEL[ov[id]?.cat] ? ov[id].cat : '').push(id)
    return [...g.entries()].filter(([, ids]) => ids.length)
  }, [order, ov])

  const f = q.trim().toLowerCase()
  return (
    <aside className="adm-side">
      <input className="adm-input" placeholder={`Cari ${order.length} soalan…`} value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="adm-groups">
        {groups.map(([fam, ids]) => {
          const hits = ids.filter((id) => !f || id.includes(f) || all[id].q.toLowerCase().includes(f))
          if (!hits.length) return null
          const isClosed = closed[fam] && !f
          const fixes = ids.reduce((s, id) => s + fixCountOf(ov[id]), 0)
          return (
            <section key={fam}>
              {(
                <button className="adm-group" onClick={() => setClosed({ ...closed, [fam]: !closed[fam] })}>
                  <span className="caret">{isClosed ? '▸' : '▾'}</span>
                  {CAT_LABEL[fam] || 'Tiada kategori'}
                  <span className="adm-muted"> {ids.length}</span>
                  {fixes ? <span className="adm-flag fix">{fixes}</span> : null}
                </button>
              )}
              {!isClosed &&
                hits.map((id) => {
                  const d = all[id]
                  const fx = fixCountOf(ov[id])
                  const gone = !!ov[id]?.hide
                  return (
                    <button key={id} className={`adm-item ${id === sel ? 'on' : ''} nested ${gone ? 'gone' : ''}`} onClick={() => onSel(id)}>
                      <span className="adm-item-q">{d.q.replace(/^Namakan satu /, '')}</span>
                      <span className="adm-item-meta">
                        {d.answers.length}
                        {gone && <span className="adm-flag warn">dipadam</span>}
                        {!gone && d.answers.length < SMALL && <span className="dot warn" title={`tersembunyi: kurang ${SMALL} jawapan`} />}
                        {fx ? <span className="dot fix" title={`${fx} fix`} /> : null}
                      </span>
                    </button>
                  )
                })}
            </section>
          )
        })}
      </div>
    </aside>
  )
}

/* ---------- editor ---------- */

function Editor({ prompt, fixes, ov, busy, save, pinnedOn }) {
  const id = prompt.id
  const [qText, setQText] = useState(prompt.q)
  const [find, setFind] = useState('')
  const [tierF, setTierF] = useState(null)
  const [onlyFactless, setOnlyFactless] = useState(false)
  const [openRow, setOpenRow] = useState(null)
  const [editing, setEditing] = useState(null)
  const [adding, setAdding] = useState(false)
  const [pasting, setPasting] = useState(false)
  const [picked, setPicked] = useState(() => new Set()) // answer names ticked for a bulk tier change
  const gone = !!fixes.hide
  const [tryText, setTryText] = useState('')
  const [limit, setLimit] = useState(PAGE)

  const matchIndex = useMemo(() => buildIndex(prompt), [prompt])
  const tried = tryText.trim() ? findAnswer(tryText, matchIndex) : undefined
  const { n: total, dist, factless } = stats(prompt)

  const commit = (mutate, msg) => {
    const next = clone(ov)
    next[id] = next[id] || {}
    mutate(next[id])
    save(next, msg)
  }

  const f = find.trim().toLowerCase()
  const filtered = prompt.answers.filter((a) => {
    if (tierF && a.t !== tierF) return false
    if (onlyFactless && hasFact(a)) return false
    return !f || a.n.toLowerCase().includes(f) || a.k.some((k) => k.includes(f))
  })
  const shown = filtered.slice(0, limit)
  const pick = (n) => setPicked((s) => { const x = new Set(s); if (x.has(n)) x.delete(n); else x.add(n); return x })

  // Bulk tier: each ticked answer gets an edit with this tier, which the build keeps exactly
  // (hand-set tiers stick; the rest re-spread around them).
  function setTier(t) {
    const names = [...picked]
    commit((p) => {
      p.edit = p.edit || {}
      for (const n of names) {
        const where = locate(p, n)
        const key = where.kind === 'add' ? n : where.key
        p.edit[key] = { ...(p.edit[key] || {}), t }
      }
    }, `Tahap ${t}: ${names.length} jawapan`)
    setPicked(new Set())
  }

  function toggleGone() {
    if (!gone && !confirm(`Padam soalan "${prompt.q}"? Ia keluar dari permainan dan jadual${pinnedOn.length ? ` (termasuk ${pinnedOn.length} slot yang kau pin)` : ''}. Boleh pulihkan bila-bila.`)) return
    commit((p) => { p.hide = !gone }, gone ? `Dipulihkan: ${id}` : `Dipadam: ${id}`)
  }

  return (
    <section className="adm-edit">
      <div className="adm-head">
        <div className="adm-mono adm-idrow">
          <span>
            {id}
            {gone && <span className="adm-flag warn">dipadam · tak keluar dalam permainan</span>}
            {!gone && total < SMALL && <span className="adm-flag warn">tersembunyi · perlu {SMALL - total} lagi jawapan untuk masuk jadual</span>}
          </span>
          <span className="adm-actions">
            <select
              className="adm-slot adm-cat"
              value={fixes.cat || ''}
              disabled={busy}
              onChange={(e) => commit((p) => { if (e.target.value) p.cat = e.target.value; else delete p.cat }, `Kategori: ${CAT_LABEL[e.target.value] || 'tiada'}`)}
              aria-label="Kategori"
            >
              <option value="">Tiada kategori</option>
              {CATEGORIES.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
            </select>
          <button className={gone ? 'primary' : 'danger'} disabled={busy} onClick={toggleGone}>{gone ? 'Pulihkan soalan' : 'Padam soalan'}</button>
          </span>
        </div>
        <div className="adm-qrow">
          <input className="adm-title" value={qText} onChange={(e) => setQText(e.target.value)} aria-label="Teks soalan" />
          {qText.trim() !== prompt.q && (
            <>
              <button className="primary" disabled={busy} onClick={() => commit((p) => { p.q = qText.trim() }, 'Soalan ditukar')}>Simpan</button>
              <button onClick={() => setQText(prompt.q)}>Batal</button>
            </>
          )}
        </div>
        <div className="adm-headstats">
          <span><b>{total}</b> jawapan</span>
          <span><b>{factless}</b> tiada fakta</span>
          <TierBar dist={dist} />
        </div>
      </div>

      <div className="adm-try">
        <span className="adm-label">Uji jawapan</span>
        <input className="adm-input" placeholder="Taip macam pemain, cth: tiomen" value={tryText} onChange={(e) => setTryText(e.target.value)} />
        {tried === undefined ? (
          <span className="adm-muted">Tunjuk jawapan mana yang diterima, termasuk salah eja</span>
        ) : tried ? (
          <span className={`adm-tier t${tried.t}`}>✓ {tried.n} · {tried.t} {tierName(tried.t)}</span>
        ) : (
          <span className="adm-bad">✗ Tak diterima</span>
        )}
      </div>

      <FixList fixes={fixes} busy={busy} commit={commit} />

      <div className="adm-toolbar">
        <input className="adm-input" placeholder={`Tapis ${total} jawapan…`} value={find} onChange={(e) => { setFind(e.target.value); setLimit(PAGE) }} />
        <div className="adm-chips">
          {TIERS.map((t, i) => (
            <button key={t} className={`adm-chip t${t} ${tierF === t ? 'on' : ''}`} onClick={() => { setTierF(tierF === t ? null : t); setLimit(PAGE) }} title={tierName(t)}>
              {t} <span>{dist[i]}</span>
            </button>
          ))}
          <button className={`adm-chip plain ${onlyFactless ? 'on' : ''}`} onClick={() => setOnlyFactless(!onlyFactless)}>
            Tiada fakta <span>{factless}</span>
          </button>
        </div>
        <button onClick={() => { setPasting(!pasting); setAdding(false) }}>{pasting ? 'Tutup' : 'Tampal senarai'}</button>
        <button className="primary" onClick={() => { setAdding(!adding); setPasting(false) }}>{adding ? 'Tutup' : '+ Tambah'}</button>
      </div>

      {pasting && (
        <PasteList
          prompt={prompt}
          index={matchIndex}
          busy={busy}
          onCancel={() => setPasting(false)}
          onApply={(names, fresh) => {
            commit((p) => {
              // Replace: this list is now the whole answer set, in this order. Tiers set by hand
              // before are cleared so the paste decides; edits made after it stick.
              p.order = names
              const listed = new Set(names)
              p.add = (p.add || []).filter((a) => listed.has(a.n)).map(({ t: _t, ...a }) => a)
              for (const n of fresh) p.add.push({ n })
              for (const [k, e] of Object.entries(p.edit || {})) {
                delete e.t
                if (!Object.keys(e).length) delete p.edit[k]
              }
            }, `Senarai ditampal: ${names.length} jawapan`)
            setPasting(false)
          }}
        />
      )}

      {adding && (
        <AnswerForm
          busy={busy}
          init={{ n: '', t: 100, a: '', f: '' }}
          title="Jawapan baru"
          submitLabel="Tambah"
          onCancel={() => setAdding(false)}
          onSubmit={(v) => {
            if (prompt.answers.some((a) => a.n.toLowerCase() === v.n.toLowerCase())) return 'Nama ni dah ada'
            commit((p) => { p.add = [...(p.add || []), { n: v.n, t: v.t, a: splitAliases(v.a), ...(v.f ? { f: v.f } : {}) }] }, `Ditambah: ${v.n}`)
            setAdding(false)
          }}
        />
      )}

      {filtered.length !== total && <p className="adm-muted adm-count">{filtered.length} daripada {total}</p>}

      <ul className="adm-rows">
        {shown.map((a) => {
          const where = locate(fixes, a.n)
          const isNew = where.kind === 'add'
          const isEdited = !isNew && !!fixes.edit?.[where.key]
          const isOpen = openRow === a.n
          if (editing === a.n) {
            const cur = isNew ? fixes.add[where.at] : fixes.edit?.[where.key] || {}
            return (
              <li key={a.n} className="adm-row editing">
                <AnswerForm
                  busy={busy}
                  title={`Edit ${a.n}`}
                  init={{ n: a.n, t: a.t, a: (cur.a || []).join(', '), f: a.f || '' }}
                  keys={a.k}
                  example={a.e}
                  submitLabel="Simpan"
                  onCancel={() => setEditing(null)}
                  onSubmit={(v) => {
                    commit((p) => {
                      const aliases = splitAliases(v.a)
                      if (p.order && v.n !== a.n) p.order = p.order.map((x) => (x === a.n ? v.n : x))
                      if (isNew) {
                        // a pasted answer has no tier of its own; only pin one if it was changed here
                        const t = cur.t !== undefined || v.t !== a.t ? { t: v.t } : {}
                        p.add[where.at] = { n: v.n, ...t, a: aliases, ...(v.f ? { f: v.f } : {}) }
                        return
                      }
                      // keep only what differs from what's on screen now (which already includes older fixes)
                      const entry = { ...cur }
                      if (v.n !== where.key) entry.n = v.n
                      else delete entry.n
                      if (v.t !== a.t) entry.t = v.t
                      if (aliases.length) entry.a = aliases
                      else delete entry.a
                      if (!a.e && v.f !== (a.f || '')) entry.f = v.f // '' = remove the fact
                      p.edit = p.edit || {}
                      if (Object.keys(entry).length) p.edit[where.key] = entry
                      else delete p.edit[where.key]
                    }, `Disimpan: ${v.n}`)
                    setEditing(null)
                  }}
                />
              </li>
            )
          }
          return (
            <li key={a.n} className={`adm-row ${isOpen ? 'open' : ''} ${picked.has(a.n) ? 'picked' : ''}`}>
              <label className="adm-pick" title="Pilih untuk tukar tahap sekali gus">
                <input type="checkbox" checked={picked.has(a.n)} onChange={() => pick(a.n)} aria-label={`Pilih ${a.n}`} />
              </label>
              <button className="adm-row-main" onClick={() => setOpenRow(isOpen ? null : a.n)} aria-expanded={isOpen}>
                <span className={`adm-tier t${a.t}`}>{a.t}</span>
                <span className="adm-row-name">
                  {a.n}
                  {isNew && <span className="adm-flag fix">baru</span>}
                  {isEdited && <span className="adm-flag fix">diubah</span>}
                </span>
                <span className="adm-row-fact">
                  {a.f || (a.e ? `Peribahasa: ${a.e}` : <span className="adm-muted">tiada fakta</span>)}
                </span>
                <span className="adm-row-caret">{isOpen ? '−' : '+'}</span>
              </button>
              {isOpen && (
                <div className="adm-row-detail">
                  <Aliases keys={a.k} />
                  {a.f && <p>{a.f}</p>}
                  {a.e && <p>Peribahasa: {a.e}</p>}
                  <div className="adm-actions">
                    <button className="primary" disabled={busy} onClick={() => setEditing(a.n)}>Edit</button>
                    <button
                      className="danger"
                      disabled={busy}
                      onClick={() =>
                        commit((p) => {
                          if (isNew) p.add.splice(where.at, 1)
                          else p.remove = [...new Set([...(p.remove || []), a.n])]
                        }, `Dibuang: ${a.n}`)
                      }
                    >Buang jawapan</button>
                  </div>
                </div>
              )}
            </li>
          )
        })}
      </ul>
      {picked.size > 0 && (
        <div className="adm-bulk" role="toolbar" aria-label="Tukar tahap">
          <b>{picked.size} dipilih</b>
          <span className="adm-muted">Set tahap:</span>
          <div className="adm-chips">
            {TIERS.map((t) => (
              <button key={t} className={`adm-chip t${t}`} disabled={busy} onClick={() => setTier(t)} title={tierName(t)}>
                {t} <span>{tierName(t)}</span>
              </button>
            ))}
          </div>
          {picked.size > 1 && <span className="adm-muted">100 untuk lebih dari satu = lebih dari satu jawapan paling jarang</span>}
          <button className="adm-link" onClick={() => setPicked(new Set(filtered.map((a) => a.n)))}>pilih semua yang ditapis ({filtered.length})</button>
          <button onClick={() => setPicked(new Set())}>Batal</button>
        </div>
      )}

      {filtered.length > limit && (
        <button className="adm-more" onClick={() => setLimit(limit + PAGE)}>
          Tunjuk lagi ({filtered.length - limit} lagi)
        </button>
      )}
    </section>
  )
}

// Same tier shape as retier() in scripts/overrides.py, for the paste preview. n answers, most
// common first. Python's round() rounds halves to even, so this does too.
function shape(n) {
  if (!n) return []
  const rnd = (x) => {
    const f = Math.floor(x)
    const d = x - f
    return d > 0.5 ? f + 1 : d < 0.5 ? f : f % 2 === 0 ? f : f + 1
  }
  const top = Math.min(Math.max(1, Math.min(5, rnd(n * 0.05))), Math.max(n - 1, 0))
  const mid = n > top ? n - top - 1 : 0
  const c30 = rnd(mid * 0.15)
  const c60 = rnd(mid * 0.45)
  const t = [...Array(top).fill(10), ...Array(c30).fill(30), ...Array(c60).fill(60), ...Array(mid - c30 - c60).fill(85), 100]
  return n < t.length ? t.slice(-n) : t
}

// "1. Petronas", "- KLCC", "• Mid Valley" -> the name. "1 Utama" stays (no dot after the number).
const cleanLine = (l) => l.replace(/^\s*(?:\d+\s*[.):-]\s*|[-*•·]\s+)/, '').replace(/\s+/g, ' ').trim()
const squash = (s) => s.replace(/ /g, '')

// Each pasted line -> an existing answer (by name, then alias, then near-spelling) or a new one.
function matchLines(text, prompt, index, asNew) {
  const byName = new Map(prompt.answers.map((a) => [norm(a.n), a]))
  const seen = new Map()
  return text.split('\n').map(cleanLine).filter(Boolean).map((line, i) => {
    let match = byName.get(norm(line))
    let how = 'nama'
    if (!match) {
      const k = [squash(keyify(line, index.strip)), squash(norm(line))].find((x) => x.length >= 2 && index.exact.has(x))
      if (k) { match = index.exact.get(k); how = 'alias' }
    }
    if (!match && !asNew.has(line)) {
      const f = findAnswer(line, index)
      if (f) { match = f; how = 'hampir' }
    }
    const key = match ? `a:${match.n}` : `n:${norm(line)}`
    const dup = seen.get(key) ?? null
    if (dup === null) seen.set(key, i + 1)
    return { no: i + 1, line, match, how, name: match ? match.n : line, dup }
  })
}

function PasteList({ prompt, index, busy, onApply, onCancel }) {
  const [text, setText] = useState('')
  const [asNew, setAsNew] = useState(() => new Set())
  const rows = useMemo(() => matchLines(text, prompt, index, asNew), [text, prompt, index, asNew])
  const kept = rows.filter((r) => r.dup === null)
  const tiers = shape(kept.length)
  const used = new Set(kept.filter((r) => r.match).map((r) => r.match.n))
  const dropped = prompt.answers.filter((a) => !used.has(a.n))
  const fresh = kept.filter((r) => !r.match)
  const near = kept.filter((r) => r.how === 'hampir').length
  const toggle = (line) => setAsNew((s) => { const n = new Set(s); if (n.has(line)) n.delete(line); else n.add(line); return n })
  const tierOf = new Map(kept.map((r, i) => [r.no, tiers[i]]))

  function apply() {
    if (dropped.length && !confirm(`${dropped.length} jawapan sedia ada akan dibuang sebab tiada dalam senarai. Teruskan?`)) return
    onApply(kept.map((r) => r.name), fresh.map((r) => r.name))
  }

  return (
    <div className="adm-form adm-paste">
      <h4>Tampal senarai · ganti semua jawapan</h4>
      <p className="adm-muted adm-hint">
        Satu jawapan satu baris. <b>Paling biasa di atas, paling jarang paling bawah.</b> Atas sekali jadi 10 ({tiers.filter((t) => t === 10).length} jawapan, ~5%, 1–5),
        bawah sekali jadi satu-satunya 100, tengah dibahagi 15% · 45% · 40% ke 30 · 60 · 85. Nombor dan bullet di depan dibuang sendiri.
        Lepas ni boleh edit macam biasa; tahap yang kau set sendiri kekal.
      </p>
      <textarea className="adm-input" rows={10} value={text} onChange={(e) => setText(e.target.value)} placeholder={'Petronas Twin Towers\nKL Tower\n...\nyang paling jarang'} autoFocus />
      {rows.length > 0 && (
        <>
          <div className="adm-paste-sum">
            <span><b>{kept.length}</b> jawapan</span>
            <span><b>{kept.length - fresh.length}</b> sedia ada</span>
            <span><b>{fresh.length}</b> baru</span>
            <span className={dropped.length ? 'adm-bad' : ''}><b>{dropped.length}</b> dibuang</span>
            {near > 0 && <span className="adm-flag warn">{near} padanan hampir · semak</span>}
            {kept.length < SMALL && <span className="adm-flag warn">bawah {SMALL}: soalan disembunyi dari jadual</span>}
          </div>
          <ol className="adm-paste-rows">
            {rows.map((r) => {
              const t = tierOf.get(r.no)
              return (
                <li key={r.no} className={r.dup !== null ? 'dup' : ''}>
                  {t ? <span className={`adm-tier t${t}`}>{t}</span> : <span className="adm-tier">–</span>}
                  <span className="name">{r.line}</span>
                  <span className="how">
                    {r.dup !== null ? `sama dengan baris ${r.dup}, diabaikan`
                      : !r.match ? <>
                          <span className="adm-flag fix">baru</span>
                          {asNew.has(r.line) && <button className="adm-link" onClick={() => toggle(r.line)}>cari padanan</button>}
                        </>
                      : r.how === 'hampir' ? <>
                          <span className="adm-flag warn">≈ {r.match.n}</span>
                          <button className="adm-link" onClick={() => toggle(r.line)}>bukan, jadikan baru</button>
                        </>
                      : r.match.n !== r.line ? `→ ${r.match.n}` : '✓'}
                  </span>
                </li>
              )
            })}
          </ol>
          {dropped.length > 0 && (
            <details className="adm-fixes">
              <summary>{dropped.length} jawapan sedia ada akan dibuang</summary>
              <p className="adm-muted">{dropped.map((a) => a.n).join(' · ')}</p>
            </details>
          )}
        </>
      )}
      <div className="adm-actions">
        <button className="primary" disabled={busy || kept.length < 2} onClick={apply}>Ganti senarai</button>
        <button onClick={onCancel}>Batal</button>
      </div>
    </div>
  )
}

function Aliases({ keys }) {
  const [all, setAll] = useState(false)
  const shown = all ? keys : keys.slice(0, 4)
  return (
    <div className="adm-aliases">
      <span className="adm-label">Diterima sebagai</span>
      {shown.map((k) => <code key={k}>{k}</code>)}
      {keys.length > 4 && (
        <button className="adm-link" onClick={() => setAll(!all)}>{all ? 'kurangkan' : `+${keys.length - 4} lagi`}</button>
      )}
    </div>
  )
}

function AnswerForm({ init, keys, example, title, submitLabel, onSubmit, onCancel, busy }) {
  const [v, setV] = useState(init)
  const [err, setErr] = useState('')
  const set = (k) => (e) => setV({ ...v, [k]: k === 't' ? Number(e.target.value) : e.target.value })
  return (
    <form
      className="adm-form"
      onSubmit={(e) => {
        e.preventDefault()
        if (!v.n.trim()) return setErr('Nama kosong')
        const r = onSubmit({ ...v, n: v.n.trim(), f: v.f.trim() })
        if (typeof r === 'string') setErr(r)
      }}
      onKeyDown={(e) => e.key === 'Escape' && onCancel()}
    >
      <h4>{title}</h4>
      <label>
        <span>Nama dipapar</span>
        <input className="adm-input" value={v.n} onChange={set('n')} autoFocus />
      </label>
      <div className="wide">
        <span className="adm-label">Tahap</span>
        <p className="adm-muted adm-hint">Setiap soalan: satu 100 sahaja, 2–3 di 10, yang lain disusun semula ikut kedudukan. Pilih 100 untuk jadikan ini <i>the</i> jawapan paling jarang.</p>
        <div className="adm-chips">
          {TIERS.map((t) => (
            <button type="button" key={t} className={`adm-chip t${t} ${v.t === t ? 'on' : ''}`} onClick={() => setV({ ...v, t })}>
              {t} <span>{tierName(t)}</span>
            </button>
          ))}
        </div>
      </div>
      <label className="wide">
        <span>Alias tambahan · pisah dengan koma (BM, English, ejaan lain)</span>
        <input className="adm-input" value={v.a} onChange={set('a')} placeholder="cth: Tioman, Tioman Island" />
      </label>
      {keys && <div className="wide"><Aliases keys={keys} /></div>}
      {example ? (
        <p className="wide adm-muted">Peribahasa: {example}</p>
      ) : (
        <label className="wide">
          <span>Fakta · {v.f.length}/230</span>
          <textarea className="adm-input" rows={3} maxLength={230} value={v.f} onChange={set('f')} />
        </label>
      )}
      {err && <p className="wide adm-bad">{err}</p>}
      <div className="wide adm-actions">
        <button type="submit" className="primary" disabled={busy}>{submitLabel}</button>
        <button type="button" onClick={onCancel}>Batal</button>
        <span className="adm-muted">Esc untuk batal</span>
      </div>
    </form>
  )
}

function FixList({ fixes, busy, commit }) {
  const items = []
  if (fixes.q) items.push({ kind: 'Soalan', label: `“${fixes.q}”`, undo: (p) => { delete p.q } })
  if (fixes.hide) items.push({ kind: 'Padam', label: 'Soalan dipadam', undo: (p) => { delete p.hide } })
  if (fixes.order) items.push({ kind: 'Susun', label: `Senarai ditampal · ${fixes.order.length} jawapan (undo: senarai asal balik, jawapan baru kekal)`, undo: (p) => { delete p.order } })
  for (const [k, e] of Object.entries(fixes.edit || {})) {
    const bits = [e.n && `nama → ${e.n}`, e.t && `tahap ${e.t}`, e.a?.length && `alias: ${e.a.join(', ')}`, e.f !== undefined && (e.f ? 'fakta baru' : 'fakta dibuang')].filter(Boolean)
    items.push({ kind: 'Ubah', label: `${k}: ${bits.join(' · ')}`, undo: (p) => { delete p.edit[k] } })
  }
  for (const n of fixes.remove || []) items.push({ kind: 'Buang', label: n, undo: (p) => { p.remove = p.remove.filter((x) => x !== n) } })
  for (const a of fixes.add || []) items.push({ kind: 'Tambah', label: `${a.n} (${a.t ?? 'ikut susunan'})`, undo: (p) => { p.add = p.add.filter((x) => x.n !== a.n) } })
  if (!items.length) return null
  return (
    <details className="adm-fixes">
      <summary>{items.length} fix untuk soalan ni <span className="adm-muted">· belum live sampai push</span></summary>
      <ul>
        {items.map((it, i) => (
          <li key={i}>
            <span className={`adm-kind k-${it.kind}`}>{it.kind}</span>
            <span className="label">{it.label}</span>
            <button disabled={busy} onClick={() => commit(it.undo, `Undo: ${it.kind} ${it.label}`)}>Undo</button>
          </li>
        ))}
      </ul>
    </details>
  )
}

/* ---------- AI suggestions ---------- */

async function review(body) {
  const r = await fetch(`${API}/review`, {
    method: 'POST',
    headers: apiHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(body),
  })
  const txt = await r.text()
  if (!r.ok) throw new Error(`${r.status} ${txt.slice(0, 200)}`)
  return JSON.parse(txt)
}

const CONF = { high: 'yakin', medium: 'agak yakin', low: 'kurang yakin' }

function Suggestions({ all, ov, busy, save, say, onOpen }) {
  const [data, setData] = useState(null) // {pending, aiRejected}
  const [err, setErr] = useState('')
  const [running, setRunning] = useState(false)
  const [editing, setEditing] = useState(null) // suggestion id

  const load = useCallback(async () => {
    try {
      setData(await review({ action: 'list' }))
      setErr('')
    } catch (e) {
      setErr(e.message)
    }
  }, [])
  useEffect(() => { load() }, [load])

  const indexes = useMemo(() => {
    const m = {}
    for (const s of data?.pending || []) if (all[s.prompt_id] && !m[s.prompt_id]) m[s.prompt_id] = buildIndex(all[s.prompt_id])
    return m
  }, [data, all])

  const drop = (id) => setData((d) => ({ ...d, pending: d.pending.filter((x) => x.id !== id) }))

  const decide = async (s, status) => {
    try {
      await review({ action: 'decide', id: s.id, status })
      drop(s.id)
      if (status === 'rejected') say(`Ditolak: ${s.guess}`)
    } catch (e) {
      say(`Gagal: ${e.message}`, true)
    }
  }

  // Write the fix first, then mark the suggestion. If marking fails it stays pending,
  // and the "dah diterima" check below catches it next time.
  const approve = async (s, entry) => {
    const next = clone(ov)
    const p = (next[s.prompt_id] = next[s.prompt_id] || {})
    let msg
    if (s.verdict === 'alias') {
      const where = locate(p, s.alias_of)
      if (where.kind === 'add') p.add[where.at].a = [...new Set([...(p.add[where.at].a || []), s.guess])]
      else {
        p.edit = p.edit || {}
        const e = p.edit[where.key] || {}
        p.edit[where.key] = { ...e, a: [...new Set([...(e.a || []), s.guess])] }
      }
      msg = `Alias “${s.guess}” → ${s.alias_of}`
    } else {
      const a = entry.n.toLowerCase() === s.guess ? entry.a : [...new Set([s.guess, ...entry.a])]
      p.add = [...(p.add || []), { n: entry.n, t: entry.t, a, ...(entry.f ? { f: entry.f } : {}) }]
      msg = `Ditambah: ${entry.n}`
    }
    if (await save(next, msg, s.prompt_id)) {
      setEditing(null)
      await decide(s, 'approved')
    }
  }

  const runNow = async () => {
    setRunning(true)
    try {
      const r = await review({ action: 'run' })
      say(`✓ ${r.queued} tekaan dalam queue · ${r.new} baru · ${r.alias} alias · ${r.invalid} ditolak · ${r.input + r.output} token${r.notes?.length ? ` · ${r.notes.length} nota` : ''}`)
      if (r.notes?.length) console.warn('review notes', r.notes)
      await load()
    } catch (e) {
      say(`Gagal jalan: ${e.message}`, true)
    } finally {
      setRunning(false)
    }
  }

  if (err) {
    return (
      <main className="adm-page">
        <p className="adm-bad">Tak dapat sambung ke review-guesses: {err}</p>
        <p className="adm-muted">Perlu REVIEW_SECRET dalam .env.local dan function dah deploy. Lihat bahagian “AI review” dalam README.</p>
        <button onClick={load}>Cuba lagi</button>
      </main>
    )
  }
  if (!data) return <main className="adm-page adm-muted">Loading cadangan…</main>

  return (
    <main className="adm-page">
      <div className="adm-bar">
        <span>
          <b>{data.pending.length}</b> <span className="adm-muted">cadangan menunggu · AI semak tekaan salah setiap malam, anda yang putuskan</span>
        </span>
        <button className="adm-sug-run" disabled={running} onClick={runNow} title="Panggil Gemini sekarang">
          {running ? 'Menyemak…' : 'Semak sekarang'}
        </button>
      </div>

      {!data.pending.length && <p className="adm-empty">Tiada cadangan baru. Semakan seterusnya malam ni.</p>}

      <ul className="adm-sugs">
        {data.pending.map((s) => {
          const prompt = all[s.prompt_id]
          const hit = prompt && indexes[s.prompt_id] ? findAnswer(s.guess, indexes[s.prompt_id]) : null
          return (
            <li key={s.id} className="adm-sug">
              <div className="adm-sug-top">
                <button className="adm-link" onClick={() => onOpen(s.prompt_id)}>{prompt ? prompt.q.replace(/^Namakan satu /, '') : s.prompt_id}</button>
                <span className="adm-muted">{s.players} pemain · {CONF[s.confidence] || s.confidence}</span>
              </div>
              <div className="adm-sug-main">
                <code className="adm-sug-guess">{s.guess}</code>
                <span className="adm-sug-arrow">→</span>
                {s.verdict === 'alias' ? (
                  <span><span className="adm-flag fix">alias</span> {s.alias_of}</span>
                ) : (
                  <span>
                    <span className="adm-flag warn">jawapan baru</span> <b>{s.name}</b>{' '}
                    <span className={`adm-tier t${s.tier}`}>{s.tier} {tierName(s.tier)}</span>
                  </span>
                )}
              </div>
              {s.verdict === 'new' && (s.fact ? <p className="adm-sug-fact">{s.fact}</p> : <p className="adm-muted">Tiada fakta (AI tak cukup yakin)</p>)}
              <p className="adm-muted adm-sug-reason">{s.reason}</p>

              {!prompt ? (
                <div className="adm-actions"><span className="adm-muted">Soalan ni tiada lagi.</span><button onClick={() => decide(s, 'rejected')}>Tolak</button></div>
              ) : hit ? (
                <div className="adm-actions">
                  <span className="adm-muted">Dah diterima sebagai <b>{hit.n}</b>.</span>
                  <button onClick={() => decide(s, 'approved')}>Tandakan selesai</button>
                </div>
              ) : editing === s.id ? (
                <AnswerForm
                  busy={busy}
                  title="Semak sebelum tambah"
                  init={{ n: s.name, t: s.tier, a: '', f: s.fact || '' }}
                  submitLabel="Tambah & terima"
                  onCancel={() => setEditing(null)}
                  onSubmit={(v) => {
                    if (prompt.answers.some((a) => a.n.toLowerCase() === v.n.toLowerCase())) return 'Nama ni dah ada'
                    approve(s, { ...v, a: splitAliases(v.a) })
                  }}
                />
              ) : (
                <div className="adm-actions">
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={() => approve(s, s.verdict === 'new' ? { n: s.name, t: s.tier, a: [], f: s.fact || '' } : null)}
                  >Terima</button>
                  {s.verdict === 'new' && <button disabled={busy} onClick={() => setEditing(s.id)}>Edit dulu</button>}
                  <button className="danger" disabled={busy} onClick={() => decide(s, 'rejected')}>Tolak</button>
                </div>
              )}
            </li>
          )
        })}
      </ul>

      {data.aiRejected.length > 0 && (
        <details className="adm-fixes adm-sug-rejected">
          <summary>{data.aiRejected.length} tekaan terbaru yang AI tolak <span className="adm-muted">· kalau AI silap, tambah sendiri di tab Soalan</span></summary>
          <ul>
            {data.aiRejected.map((s) => (
              <li key={s.id}>
                <span className="adm-mono">{s.prompt_id}</span>
                <span className="label"><code>{s.guess}</code> · {s.players} pemain · {s.reason}</span>
                <span />
              </li>
            ))}
          </ul>
        </details>
      )}
    </main>
  )
}

/* ---------- schedule ---------- */

// days (from today) on which this prompt is pinned
function pinnedDays(sched, id) {
  const today = todayNumber()
  return Object.entries(sched || {}).filter(([d, slots]) => Number(d) >= today && slots.includes(id)).map(([d]) => Number(d))
}

function Schedule({ all, plan, ov, busy, save, onOpen }) {
  const today = todayNumber()
  const [span, setSpan] = useState(14)
  const days = Array.from({ length: span }, (_, i) => today + i)
  const choices = useMemo(
    () => [...plan.playable].sort((a, b) => all[a].q.localeCompare(all[b].q)),
    [plan.playable, all],
  )

  // Pin (or with id = null, unpin) one slot. Stored in overrides.json under _schedule.
  function pin(day, slot, id) {
    const next = clone(ov)
    const sched = (next[SCHEDULE] = next[SCHEDULE] || {})
    const slots = sched[day] || []
    while (slots.length <= slot) slots.push(null)
    slots[slot] = id
    sched[day] = slots
    const name = id ? all[id].q.replace(/^Namakan satu /, '') : 'auto'
    save(next, `Jadual hari #${day} slot ${slot + 1}: ${name}`, null)
  }

  return (
    <main className="adm-page">
      <p className="adm-muted">
        {PER_DAY} soalan sehari. Pilih soalan untuk mana-mana slot, yang lain diisi auto. Slot yang di-pin tak berubah bila soalan
        ditambah atau dipadam. Hari ni: pemain yang dah buka set hari ni tak terkesan.
      </p>
      <div className="adm-days">
        {days.map((d) => {
          const ids = promptsForDay(plan, d, 'naik')
          const pins = plan.pins[d] || []
          return (
            <section key={d} className={`adm-day ${d === today ? 'today' : ''}`}>
              <h3>
                Hari #{d}
                <span>{dateOf(d)}{d === today ? ' · hari ni' : ''}</span>
              </h3>
              <ol>
                {ids.map((id, i) => {
                  const pinned = pins[i] === id
                  return (
                    <li key={i} className={pinned ? 'pinned' : ''}>
                      <select
                        className="adm-slot"
                        value={pinned ? id : ''}
                        disabled={busy}
                        onChange={(e) => pin(d, i, e.target.value || null)}
                        aria-label={`Hari ${d} slot ${i + 1}`}
                      >
                        <option value="">{pinned ? 'Auto' : `Auto: ${all[id]?.q.replace(/^Namakan satu /, '')}`}</option>
                        {choices.map((c) => (
                          <option key={c} value={c}>{all[c].q.replace(/^Namakan satu /, '')}{ids.includes(c) && c !== id ? ' (dah ada hari ni)' : ''}</option>
                        ))}
                      </select>
                      {pinned && <span className="adm-flag fix">pin</span>}
                      <button className="adm-link" onClick={() => onOpen(id)} title="Buka soalan">{all[id]?.answers.length}</button>
                    </li>
                  )
                })}
              </ol>
            </section>
          )
        })}
      </div>
      <button className="adm-more" onClick={() => setSpan(span + 14)}>Tunjuk 14 hari lagi</button>
    </main>
  )
}
