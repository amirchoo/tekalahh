// Review page at /admin. Questions and answers live in Supabase (supabase/migrations/*_content.sql).
// Each admin signs in with their own email and password (users made by hand in the Supabase
// dashboard and listed in public.admins); RLS refuses everyone else. Every save goes straight to
// the database, then the changed question's file and index.json are rebuilt and uploaded to the
// public "data" bucket, which the game reads (cached ~1 min). Every change is kept in
// public.revisions with who made it, and can be undone from the Sejarah list.
// Same in dev and live: npm run dev uses whichever project .env.local points at.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { buildIndex, findAnswer, keyify, norm } from './lib/match.js'
import { ACTIVE_MODES, MODES, PER_DAY, promptsForDay, todayNumber } from './lib/game.js'
import { CATEGORIES, CAT_LABEL } from './lib/categories.js'
import { MIN_ANSWERS as SMALL, retier, shape } from './lib/publish.js'
import * as db from './lib/adminDb.js'
import './admin.css'

const TIERS = [10, 30, 60, 85, 100]
const DEV = import.meta.env.DEV
const PAGE = 80
const AUTO_HINT = 60 // an answer added with "Auto" ranks at the end of the 60s
const tierName = (t) => MODES.naik.tiers[t]?.name || t
const LAUNCH = Date.UTC(2026, 11, 13) // day 1, same as game.js
const dateOf = (day) =>
  new Date(LAUNCH + (day - 1) * 86400000).toLocaleDateString('ms-MY', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
const ago = (ts) => {
  const s = (Date.now() - new Date(ts)) / 1000
  if (s < 60) return 'baru tadi'
  if (s < 3600) return `${Math.round(s / 60)} min lalu`
  if (s < 86400) return `${Math.round(s / 3600)} jam lalu`
  return new Date(ts).toLocaleDateString('ms-MY', { day: 'numeric', month: 'short' })
}

const splitAliases = (s) => s.split(',').map((x) => x.trim()).filter(Boolean)
const hasFact = (a) => !!(a.f || a.e)
const unpublished = (p) => !p.published_at || new Date(p.updated_at) > new Date(p.published_at)
// every spelling for a name and its aliases, as the game matches them
const keysFor = (strip, ...texts) => [...new Set(texts.flat().map((x) => keyify(x, strip)).filter((k) => /^[a-z0-9]+( [a-z0-9]+)*$/.test(k)))]
// "Namakan satu air terjun di Malaysia" -> "air-terjun-malaysia"
const slug = (q) =>
  norm(q.replace(/^\s*namakan\s+(satu|sebuah|seorang|seekor)\s+/i, '')).split(' ').filter((w) => !['di', 'dan', 'yang', 'atau', 'ke', 'dari'].includes(w)).slice(0, 4).join('-').slice(0, 48)

// A prompt as the page shows it: published tiers worked out from the rows, like the game file.
function view(prompt, rows, decoys = []) {
  return {
    x: decoys.map((d) => ({ id: d.id, n: d.name, k: d.keys, f: d.fact })),
    id: prompt.id,
    q: prompt.q,
    strip: prompt.strip || [],
    row: prompt,
    answers: retier(rows).map((a) => ({
      id: a.id, n: a.name, k: a.keys, t: a.t, f: a.fact || '', e: a.example || '',
      pinned: a.pinned, hint: a.tier, pos: a.pos, source: a.source, edited: a.edited, by: a.updated_by, at: a.updated_at,
    })),
  }
}

function stats(d) {
  const dist = TIERS.map((t) => d.answers.filter((a) => a.t === t).length)
  const factless = d.answers.filter((a) => !hasFact(a)).length
  return { n: d.answers.length, dist, factless }
}

/* ---------- sign in ---------- */

export default function Admin() {
  const [user, setUser] = useState(undefined) // undefined = checking, null = signed out
  const [why, setWhy] = useState('')

  const check = useCallback(async () => {
    try {
      setUser(await db.me())
    } catch (e) {
      setWhy(e.message)
      setUser(null)
    }
  }, [])
  useEffect(() => {
    if (!db.configured) return
    check()
    const { data } = db.sb.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT') setUser(null) })
    return () => data.subscription.unsubscribe()
  }, [check])

  if (!db.configured) return <div className="adm"><p className="adm-loading">VITE_SUPABASE_URL dan VITE_SUPABASE_ANON_KEY belum diset.</p></div>
  if (user === undefined) return <div className="adm"><p className="adm-loading">Memeriksa…</p></div>
  if (!user) return <Login why={why} onDone={check} />
  if (!user.admin) {
    return (
      <div className="adm">
        <div className="adm-login">
          <strong>Tekalahh Admin</strong>
          <p className="adm-login-err">{user.email} bukan admin. Minta Cho tambah akaun ni dalam jadual admins.</p>
          <button onClick={() => db.signOut()}>Log keluar</button>
        </div>
      </div>
    )
  }
  return <AdminApp user={user} />
}

// The shared login: one admin account whose password is ADMIN_PASSWORD in .env.local
// (set with `node scripts/db_sync.mjs --admin`). Supabase checks it and rate-limits guesses;
// the password is never in this code. People with their own admin account use "emel sendiri".
const SHARED_EMAIL = import.meta.env.VITE_ADMIN_EMAIL || 'admin@tekalahh.app'

function Login({ why, onDone }) {
  const [own, setOwn] = useState(false)
  const [email, setEmail] = useState('')
  const [pw, setPw] = useState('')
  const [err, setErr] = useState(why)
  const [busy, setBusy] = useState(false)
  return (
    <div className="adm">
      <form
        className="adm-login"
        onSubmit={async (e) => {
          e.preventDefault()
          if (!pw || (own && !email)) return
          setBusy(true)
          try {
            await db.signIn(own ? email.trim() : SHARED_EMAIL, pw)
            onDone()
          } catch (x) {
            setErr(/invalid/i.test(x.message) ? 'Kata laluan salah.' : /rate|too many/i.test(x.message) ? 'Terlalu banyak cubaan. Tunggu sekejap.' : x.message)
          } finally {
            setBusy(false)
          }
        }}
      >
        <strong>Tekalahh Admin</strong>
        {err && <p className="adm-login-err">{err}</p>}
        {own && <input type="email" autoComplete="username" autoFocus placeholder="Emel" value={email} onChange={(e) => setEmail(e.target.value)} />}
        {!own && <input type="text" name="username" autoComplete="username" value={SHARED_EMAIL} readOnly hidden />}
        <input type="password" autoComplete="current-password" autoFocus={!own} placeholder="Kata laluan" value={pw} onChange={(e) => setPw(e.target.value)} />
        <button type="submit" disabled={busy}>{busy ? 'Masuk…' : 'Masuk'}</button>
        <button type="button" className="adm-link" onClick={() => { setOwn(!own); setErr('') }}>
          {own ? 'Guna kata laluan admin' : 'Ada akaun sendiri? Masuk dengan emel'}
        </button>
      </form>
    </div>
  )
}

/* ---------- app ---------- */

function AdminApp({ user }) {
  const [prompts, setPrompts] = useState(null) // id -> prompt row
  const [rows, setRows] = useState({}) // id -> answer rows (not deleted)
  const [xrows, setXrows] = useState({}) // id -> decoy rows (not deleted)
  const [schedule, setSchedule] = useState([])
  const [names, setNames] = useState({}) // admin user id -> name
  const [sel, setSel] = useState(null)
  const [tab, setTab] = useState('ringkasan')
  const [busy, setBusy] = useState(false)
  const [toast, setToast] = useState(null) // {msg, err}
  const [histKey, setHistKey] = useState(0) // bumped after each save so Sejarah reloads

  const say = useCallback((msg, err = false) => {
    setToast({ msg, err })
    if (!err) setTimeout(() => setToast((t) => (t?.msg === msg ? null : t)), 2500)
  }, [])

  const loadAll = useCallback(async () => {
    const d = await db.loadAll()
    const by = Object.fromEntries(d.prompts.map((p) => [p.id, []]))
    for (const a of d.answers) by[a.prompt_id]?.push(a)
    const xs = Object.fromEntries(d.prompts.map((p) => [p.id, []]))
    for (const x of d.decoys) xs[x.prompt_id]?.push(x)
    setPrompts(Object.fromEntries(d.prompts.map((p) => [p.id, p])))
    setRows(by)
    setXrows(xs)
    setSchedule(d.schedule)
    setNames(Object.fromEntries(d.admins.map((a) => [a.user_id, a.name])))
  }, [])

  useEffect(() => {
    loadAll().catch((e) => say(`Tak dapat load: ${e.message}`, true))
  }, [loadAll, say])

  const all = useMemo(() => {
    if (!prompts) return null
    return Object.fromEntries(Object.values(prompts).map((p) => [p.id, view(p, rows[p.id] || [], xrows[p.id] || [])]))
  }, [prompts, rows, xrows])

  const take = useCallback((fresh) => {
    setPrompts((ps) => ({ ...ps, ...Object.fromEntries(Object.entries(fresh).map(([id, f]) => [id, f.prompt])) }))
    setRows((rs) => ({ ...rs, ...Object.fromEntries(Object.entries(fresh).map(([id, f]) => [id, f.answers])) }))
    setXrows((xs) => ({ ...xs, ...Object.fromEntries(Object.entries(fresh).map(([id, f]) => [id, f.decoys || []])) }))
  }, [])

  // Open a prompt with its latest rows (someone else may have changed it).
  const open = useCallback(async (id, toTab = 'soalan') => {
    setSel(id)
    setTab(toTab)
    try {
      take({ [id]: await db.loadPrompt(id) })
    } catch {
      /* keep what we have */
    }
  }, [take])

  // Write, then rebuild and upload that prompt's file and the index. Resolves true on success.
  const run = useCallback(async (pid, write, msg) => {
    setBusy(true)
    try {
      await write()
    } catch (e) {
      say(`Gagal simpan: ${e.message}`, true)
      setBusy(false)
      return false
    }
    try {
      take(await db.publish([pid]))
      say(`✓ ${msg} · live dalam ~1 minit`)
    } catch (e) {
      say(`Disimpan, tapi gagal terbit: ${e.message}. Tekan “Terbit” di atas.`, true)
      try { take({ [pid]: await db.loadPrompt(pid) }) } catch { /* ignore */ }
    } finally {
      setBusy(false)
      setHistKey((k) => k + 1)
    }
    return true
  }, [say, take])

  const publishPending = async (ids) => {
    setBusy(true)
    try {
      take(await db.publish(ids))
      say(`✓ ${ids.length} soalan diterbitkan`)
    } catch (e) {
      say(`Gagal terbit: ${e.message}`, true)
    } finally {
      setBusy(false)
    }
  }

  const pin = async (day, slots, msg) => {
    setBusy(true)
    try {
      await db.pinSlot(day, slots)
      await db.publishIndex()
      const fresh = await db.loadAll()
      setSchedule(fresh.schedule)
      say(`✓ ${msg}`)
    } catch (e) {
      say(`Gagal: ${e.message}`, true)
    } finally {
      setBusy(false)
    }
  }

  if (!all) {
    return (
      <div className="adm">
        <p className="adm-loading">{toast?.msg || 'Loading soalan…'}</p>
      </div>
    )
  }

  const order = Object.keys(all).sort()
  const visible = order.filter((id) => !prompts[id].hidden && all[id].answers.length >= SMALL)
  const deleted = order.filter((id) => prompts[id].hidden)
  const pending = order.filter((id) => unpublished(prompts[id]))
  const pins = Object.fromEntries(schedule.map((s) => [s.day, s.slots]))
  const catOf = Object.fromEntries(order.filter((id) => prompts[id].cat).map((id) => [id, prompts[id].cat]))
  const sinceOf = Object.fromEntries(order.filter((id) => prompts[id].since > 1).map((id) => [id, prompts[id].since]))
  const plan = { pool: order, playable: visible, pins, catOf, sinceOf }
  const today = todayNumber()
  // Today's questions: removing, renaming or re-tiering an answer would change the score of
  // people who already played today, so the editor locks those until tomorrow.
  const todays = new Set(ACTIVE_MODES.flatMap((m) => promptsForDay(plan, today, m)))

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
          {visible.length} dalam jadual · {order.length - visible.length - deleted.length} tersembunyi{deleted.length ? ` · ${deleted.length} dipadam` : ''}
          {pending.length > 0 && (
            <button className="adm-link" disabled={busy} onClick={() => publishPending(pending)} title={pending.join(', ')}> · {pending.length} belum terbit: Terbit</button>
          )}
          {' · '}{user.email}{DEV ? ' · dev' : ''}
          <button className="adm-link" onClick={() => db.signOut()}> · Keluar</button>
        </span>
      </header>

      {tab === 'ringkasan' && <Overview all={all} order={order} prompts={prompts} names={names} onOpen={open} />}
      {tab === 'jadual' && <Schedule all={all} plan={plan} busy={busy} pin={pin} onOpen={open} />}
      {tab === 'cadangan' && <Suggestions all={all} busy={busy} run={run} say={say} onOpen={open} />}
      {tab === 'soalan' && (
        <div className="adm-split">
          <Sidebar all={all} order={order} prompts={prompts} sel={sel} onSel={(id) => open(id)} busy={busy} onCreate={async (row) => {
            setBusy(true)
            try {
              await db.createPrompt(row)
              take(await db.publish([row.id]))
              say(`✓ Soalan baru: ${row.q}`)
              setSel(row.id)
              return true
            } catch (e) {
              say(/duplicate|unique/i.test(e.message) ? `ID “${row.id}” dah wujud` : `Gagal: ${e.message}`, true)
              return false
            } finally {
              setBusy(false)
            }
          }} />
          {sel && all[sel] ? (
            <Editor
              key={sel}
              prompt={all[sel]}
              busy={busy}
              run={run}
              names={names}
              histKey={histKey}
              locked={todays.has(sel)}
              pinnedOn={Object.entries(pins).filter(([d, s]) => Number(d) >= today && s.includes(sel)).map(([d]) => Number(d))}
            />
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
  ['at', 'Terakhir diubah'],
]

function Overview({ all, order, prompts, names, onOpen }) {
  const [sort, setSort] = useState({ k: 'q', dir: 1 })
  const [filter, setFilter] = useState('')
  const [only, setOnly] = useState(null) // 'small' | 'factless' | 'manual'

  const rows = order.map((id) => ({
    id, q: all[id].q, at: prompts[id].updated_at, by: names[prompts[id].updated_by], manual: prompts[id].source === 'manual',
    ...stats(all[id]),
  }))
  const sum = {
    prompts: rows.length,
    answers: rows.reduce((s, r) => s + r.n, 0),
    factless: rows.reduce((s, r) => s + r.factless, 0),
    small: rows.filter((r) => r.n < SMALL).length,
    manual: rows.filter((r) => r.manual).length,
  }

  const f = filter.trim().toLowerCase()
  const shown = rows
    .filter((r) => !f || r.id.includes(f) || r.q.toLowerCase().includes(f))
    .filter((r) => !only || (only === 'small' ? r.n < SMALL : only === 'factless' ? r.factless : r.manual))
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
        {card(null, sum.prompts - sum.small, 'soalan cukup jawapan')}
        {card(null, sum.answers.toLocaleString(), 'jawapan')}
        {card('factless', sum.factless, 'tiada fakta', 'klik untuk tapis')}
        {card('small', sum.small, `tersembunyi (<${SMALL} jawapan)`, 'tambah jawapan untuk hidupkan')}
        {card('manual', sum.manual, 'soalan buatan sendiri')}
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
                <td className="num adm-muted">{ago(r.at)}{r.by ? ` · ${r.by}` : ''}</td>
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

function Sidebar({ all, order, prompts, sel, onSel, busy, onCreate }) {
  const [q, setQ] = useState('')
  const [closed, setClosed] = useState({})
  const [creating, setCreating] = useState(false)
  // grouped by topic category, in the order of src/lib/categories.js
  const groups = useMemo(() => {
    const g = new Map([...CATEGORIES.map(([k]) => [k, []]), ['', []]])
    for (const id of order) g.get(CAT_LABEL[prompts[id].cat] ? prompts[id].cat : '').push(id)
    return [...g.entries()].filter(([, ids]) => ids.length)
  }, [order, prompts])

  const f = q.trim().toLowerCase()
  return (
    <aside className="adm-side">
      <button className="primary adm-new" onClick={() => setCreating(!creating)}>{creating ? 'Tutup' : '+ Soalan baru'}</button>
      {creating && <NewPrompt busy={busy} taken={new Set(order)} onCreate={async (row) => { if (await onCreate(row)) setCreating(false) }} />}
      <input className="adm-input" placeholder={`Cari ${order.length} soalan…`} value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="adm-groups">
        {groups.map(([fam, ids]) => {
          const hits = ids.filter((id) => !f || id.includes(f) || all[id].q.toLowerCase().includes(f))
          if (!hits.length) return null
          const isClosed = closed[fam] && !f
          return (
            <section key={fam}>
              <button className="adm-group" onClick={() => setClosed({ ...closed, [fam]: !closed[fam] })}>
                <span className="caret">{isClosed ? '▸' : '▾'}</span>
                {CAT_LABEL[fam] || 'Tiada kategori'}
                <span className="adm-muted"> {ids.length}</span>
              </button>
              {!isClosed &&
                hits.map((id) => {
                  const d = all[id]
                  const gone = prompts[id].hidden
                  return (
                    <button key={id} className={`adm-item ${id === sel ? 'on' : ''} nested ${gone ? 'gone' : ''}`} onClick={() => onSel(id)}>
                      <span className="adm-item-q">{d.q.replace(/^Namakan satu /, '')}</span>
                      <span className="adm-item-meta">
                        {d.answers.length}
                        {gone && <span className="adm-flag warn">dipadam</span>}
                        {!gone && d.answers.length < SMALL && <span className="dot warn" title={`tersembunyi: kurang ${SMALL} jawapan`} />}
                        {unpublished(prompts[id]) ? <span className="dot fix" title="belum terbit" /> : null}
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

function NewPrompt({ busy, taken, onCreate }) {
  const [q, setQ] = useState('Namakan satu ')
  const [id, setId] = useState('')
  const [idTouched, setIdTouched] = useState(false)
  const [cat, setCat] = useState('')
  const [err, setErr] = useState('')
  const theId = idTouched ? id : slug(q)
  return (
    <form
      className="adm-form adm-newq"
      onSubmit={(e) => {
        e.preventDefault()
        if (q.trim().length < 10) return setErr('Soalan terlalu pendek')
        if (!/^[a-z0-9-]{1,48}$/.test(theId)) return setErr('ID: huruf kecil, nombor dan - sahaja')
        if (taken.has(theId)) return setErr(`ID “${theId}” dah wujud`)
        onCreate({ id: theId, q: q.trim(), cat: cat || null, source: 'manual' })
      }}
    >
      <label className="wide">
        <span>Soalan</span>
        <input className="adm-input" value={q} onChange={(e) => setQ(e.target.value)} autoFocus maxLength={200} />
      </label>
      <label>
        <span>ID (dalam URL fail, tak boleh tukar)</span>
        <input className="adm-input adm-mono" value={theId} onChange={(e) => { setId(e.target.value.toLowerCase()); setIdTouched(true) }} maxLength={48} />
      </label>
      <label>
        <span>Kategori</span>
        <select className="adm-input" value={cat} onChange={(e) => setCat(e.target.value)}>
          <option value="">Tiada kategori</option>
          {CATEGORIES.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
        </select>
      </label>
      <p className="wide adm-muted adm-hint">
        Lepas buat, tambah jawapan satu-satu atau guna “Tampal senarai”. Masuk jadual harian bila ada {SMALL} jawapan, paling awal hari #{todayNumber() + 2}.
      </p>
      {err && <p className="wide adm-bad">{err}</p>}
      <div className="wide adm-actions">
        <button type="submit" className="primary" disabled={busy}>Buat soalan</button>
      </div>
    </form>
  )
}

/* ---------- editor ---------- */

function Editor({ prompt, busy, run, names, histKey, locked, pinnedOn }) {
  const id = prompt.id
  const row = prompt.row
  const strip = useMemo(() => new Set(prompt.strip), [prompt.strip])
  const [qText, setQText] = useState(prompt.q)
  const [find, setFind] = useState('')
  const [tierF, setTierF] = useState(null)
  const [onlyFactless, setOnlyFactless] = useState(false)
  const [openRow, setOpenRow] = useState(null)
  const [editing, setEditing] = useState(null)
  const [adding, setAdding] = useState(false)
  const [pasting, setPasting] = useState(false)
  const [picked, setPicked] = useState(() => new Set()) // answer ids ticked for a bulk tier change
  const gone = row.hidden
  const [tryText, setTryText] = useState('')
  const [limit, setLimit] = useState(PAGE)

  const matchIndex = useMemo(() => buildIndex(prompt), [prompt])
  const tried = tryText.trim() ? findAnswer(tryText, matchIndex) : undefined
  const { n: total, dist, factless } = stats(prompt)

  const f = find.trim().toLowerCase()
  const filtered = prompt.answers.filter((a) => {
    if (tierF && a.t !== tierF) return false
    if (onlyFactless && hasFact(a)) return false
    return !f || a.n.toLowerCase().includes(f) || a.k.some((k) => k.includes(f))
  })
  const shown = filtered.slice(0, limit)
  const pick = (aid) => setPicked((s) => { const x = new Set(s); if (x.has(aid)) x.delete(aid); else x.add(aid); return x })

  async function setTier(t) {
    const ids = [...picked]
    if (await run(id, () => db.setTiers(ids, t), `Tahap ${t}: ${ids.length} jawapan`)) setPicked(new Set())
  }

  function toggleGone() {
    if (!gone && !confirm(`Padam soalan "${prompt.q}"? Ia keluar dari permainan dan jadual${pinnedOn.length ? ` (termasuk ${pinnedOn.length} slot yang di-pin)` : ''}. Boleh pulihkan bila-bila.`)) return
    run(id, () => db.updatePrompt(id, { hidden: !gone }), gone ? `Dipulihkan: ${id}` : `Dipadam: ${id}`)
  }

  const nameTaken = (n, except) => prompt.answers.some((a) => a.id !== except && a.n.toLowerCase() === n.toLowerCase())

  return (
    <section className="adm-edit">
      <div className="adm-head">
        <div className="adm-mono adm-idrow">
          <span>
            {id}
            {row.source === 'manual' && <span className="adm-flag fix">buatan sendiri</span>}
            {gone && <span className="adm-flag warn">dipadam · tak keluar dalam permainan</span>}
            {!gone && total < SMALL && <span className="adm-flag warn">tersembunyi · perlu {SMALL - total} lagi jawapan untuk masuk jadual</span>}
            {!gone && row.since > todayNumber() && <span className="adm-flag fix">masuk jadual hari #{row.since}</span>}
            {unpublished(row) && <span className="adm-flag warn">belum terbit</span>}
          </span>
          <span className="adm-actions">
            <select
              className="adm-slot adm-cat"
              value={row.cat || ''}
              disabled={busy}
              onChange={(e) => run(id, () => db.updatePrompt(id, { cat: e.target.value || null }), `Kategori: ${CAT_LABEL[e.target.value] || 'tiada'}`)}
              aria-label="Kategori"
            >
              <option value="">Tiada kategori</option>
              {CATEGORIES.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
            </select>
            <button className={gone ? 'primary' : 'danger'} disabled={busy || (locked && !gone)} onClick={toggleGone}>{gone ? 'Pulihkan soalan' : 'Padam soalan'}</button>
          </span>
        </div>
        {locked && (
          <p className="adm-lock">
            Soalan hari ni. Pemain dah main, jadi buang jawapan, tukar nama dan tukar tahap dikunci sampai esok. Tambah jawapan, alias dan fakta masih boleh.
          </p>
        )}
        <div className="adm-qrow">
          <input className="adm-title" value={qText} onChange={(e) => setQText(e.target.value)} aria-label="Teks soalan" disabled={locked} maxLength={200} />
          {qText.trim() !== prompt.q && (
            <>
              <button className="primary" disabled={busy} onClick={() => run(id, () => db.updatePrompt(id, { q: qText.trim() }), 'Soalan ditukar')}>Simpan</button>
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
        ) : tried?.x ? (
          <span className="adm-bad">✗ Umpan: {tried.n} · pemain nampak “{tried.f}”</span>
        ) : tried ? (
          <span className={`adm-tier t${tried.t}`}>✓ {tried.n} · {tried.t} {tierName(tried.t)}</span>
        ) : (
          <span className="adm-bad">✗ Tak diterima</span>
        )}
      </div>

      <Decoys prompt={prompt} strip={strip} busy={busy} run={run} />

      <History id={id} names={names} busy={busy} run={run} histKey={histKey} />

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
        <button disabled={locked} onClick={() => { setPasting(!pasting); setAdding(false) }}>{pasting ? 'Tutup' : 'Tampal senarai'}</button>
        <button className="primary" onClick={() => { setAdding(!adding); setPasting(false) }}>{adding ? 'Tutup' : '+ Tambah'}</button>
      </div>

      {pasting && (
        <PasteList
          prompt={prompt}
          index={matchIndex}
          busy={busy}
          onCancel={() => setPasting(false)}
          onApply={async (list) => {
            const tiers = shape(list.length)
            const out = list.map((r) => (r.match ? { id: r.match.id } : { name: r.name, keys: keysFor(strip, r.name, r.aliases) }))
            if (await run(id, () => db.pasteOrder(id, out, tiers), `Senarai ditampal: ${list.length} jawapan`)) setPasting(false)
          }}
        />
      )}

      {adding && (
        <AnswerForm
          busy={busy}
          init={{ n: '', t: null, a: '', f: '' }}
          title="Jawapan baru"
          submitLabel="Tambah"
          onCancel={() => setAdding(false)}
          onSubmit={async (v) => {
            if (nameTaken(v.n)) return 'Nama ni dah ada'
            const keys = keysFor(strip, v.n, splitAliases(v.a))
            if (!keys.length) return 'Nama perlu ada huruf atau nombor'
            const ok = await run(id, () => db.saveAnswer(id, { name: v.n, keys, tier: v.t ?? AUTO_HINT, pinned: v.t !== null, fact: v.f }), `Ditambah: ${v.n}`)
            if (ok) setAdding(false)
          }}
        />
      )}

      {filtered.length !== total && <p className="adm-muted adm-count">{filtered.length} daripada {total}</p>}
      {!total && !adding && !pasting && <p className="adm-empty">Belum ada jawapan. Tekan “+ Tambah” atau “Tampal senarai”.</p>}

      <ul className="adm-rows">
        {shown.map((a) => {
          const isOpen = openRow === a.id
          if (editing === a.id) {
            return (
              <li key={a.id} className="adm-row editing">
                <AnswerForm
                  busy={busy}
                  locked={locked}
                  title={`Edit ${a.n}`}
                  init={{ n: a.n, t: a.pinned ? a.t : null, shown: a.t, a: '', f: a.f }}
                  keys={a.k}
                  example={a.e}
                  submitLabel="Simpan"
                  onCancel={() => setEditing(null)}
                  onSubmit={async (v) => {
                    if (nameTaken(v.n, a.id)) return 'Nama ni dah ada'
                    // stored spellings stay as they are; a new name and new aliases are added
                    const keys = [...new Set([...v.keys, ...keysFor(strip, v.n !== a.n ? [v.n] : [], splitAliases(v.a))])]
                    if (!keys.length) return 'Perlu sekurang-kurangnya satu ejaan'
                    // a tier picked: pinned exactly. Auto: worked out from rank (one just unpinned
                    // starts from the tier it had)
                    const tier = v.t === null ? (a.pinned ? a.t : a.hint) : v.t
                    const ok = await run(id, () => db.saveAnswer(id, { id: a.id, name: v.n, keys, tier, pinned: v.t !== null, fact: v.f }), `Disimpan: ${v.n}`)
                    if (ok) setEditing(null)
                  }}
                />
              </li>
            )
          }
          return (
            <li key={a.id} className={`adm-row ${isOpen ? 'open' : ''} ${picked.has(a.id) ? 'picked' : ''}`}>
              <label className="adm-pick" title="Pilih untuk tukar tahap sekali gus">
                <input type="checkbox" checked={picked.has(a.id)} onChange={() => pick(a.id)} aria-label={`Pilih ${a.n}`} disabled={locked} />
              </label>
              <button className="adm-row-main" onClick={() => setOpenRow(isOpen ? null : a.id)} aria-expanded={isOpen}>
                <span className={`adm-tier t${a.t}`} title={a.pinned ? 'tahap dikunci' : 'tahap auto'}>{a.t}{a.pinned ? '•' : ''}</span>
                <span className="adm-row-name">
                  {a.n}
                  {a.source === 'manual' && <span className="adm-flag fix">baru</span>}
                  {a.source !== 'manual' && a.edited && <span className="adm-flag fix">diubah</span>}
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
                  {a.edited && a.by && <p className="adm-muted">Terakhir diubah oleh {names[a.by] || 'admin'} · {ago(a.at)}</p>}
                  <div className="adm-actions">
                    <button className="primary" disabled={busy} onClick={() => setEditing(a.id)}>Edit</button>
                    <button className="danger" disabled={busy || locked} onClick={() => run(id, () => db.removeAnswer(a.id), `Dibuang: ${a.n}`)}>Buang jawapan</button>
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
          <button className="adm-link" onClick={() => setPicked(new Set(filtered.map((a) => a.id)))}>pilih semua yang ditapis ({filtered.length})</button>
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

/* ---------- decoys ---------- */

// Umpan: guesses people often give that don't count (e.g. a foreign brand on a "from Malaysia"
// question). The player sees the fact instead of "tiada dalam senarai". No points.
function Decoys({ prompt, strip, busy, run }) {
  const id = prompt.id
  const [form, setForm] = useState(null) // null | {id?, n, a, f}
  const [err, setErr] = useState('')
  const list = prompt.x || []
  const answerKeys = useMemo(() => new Set(prompt.answers.flatMap((a) => a.k)), [prompt.answers])

  async function save(e) {
    e.preventDefault()
    const n = form.n.trim()
    const f = form.f.trim()
    if (!n) return setErr('Nama kosong')
    if (f.length < 5) return setErr('Tulis fakta: kenapa ia tak dikira')
    if (list.some((d) => d.id !== form.id && d.n.toLowerCase() === n.toLowerCase())) return setErr('Umpan ni dah ada')
    const keys = [...new Set([...(form.keys || []), ...keysFor(strip, n, splitAliases(form.a))])]
    const real = keys.filter((k) => answerKeys.has(k))
    if (real.length === keys.length) return setErr(`Ini jawapan sebenar (${real.join(', ')}). Buang jawapan dulu kalau ia salah.`)
    setErr('')
    if (await run(id, () => db.saveDecoy(id, { id: form.id, name: n, keys: keys.filter((k) => !answerKeys.has(k)), fact: f }), `Umpan: ${n}`)) setForm(null)
  }

  return (
    <details className="adm-fixes adm-decoys">
      <summary>Umpan <span className="adm-muted">· {list.length ? `${list.length} · ` : ''}jawapan salah yang popular, pemain nampak fakta kenapa ia salah</span></summary>
      {list.length > 0 && (
        <ul>
          {list.map((d) => (
            <li key={d.id}>
              <b className="label">{d.n}</b>
              <span className="label adm-muted" title={d.f}>{d.f}</span>
              <span className="adm-actions">
                <button disabled={busy} onClick={() => { setErr(''); setForm({ id: d.id, n: d.n, a: '', f: d.f, keys: d.k }) }}>Edit</button>
                <button className="danger" disabled={busy} onClick={() => run(id, () => db.removeDecoy(d.id), `Umpan dibuang: ${d.n}`)}>Buang</button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {form ? (
        <form className="adm-form" onSubmit={save} onKeyDown={(e) => e.key === 'Escape' && setForm(null)}>
          <h4>{form.id ? `Edit umpan ${form.n}` : 'Umpan baru'}</h4>
          <label>
            <span>Nama</span>
            <input className="adm-input" value={form.n} onChange={(e) => setForm({ ...form, n: e.target.value })} autoFocus maxLength={120} placeholder="cth: Kopi Kenangan" />
          </label>
          <label className="wide">
            <span>Ejaan lain · pisah dengan koma{form.keys?.length ? ` · sekarang: ${form.keys.join(', ')}` : ''}</span>
            <input className="adm-input" value={form.a} onChange={(e) => setForm({ ...form, a: e.target.value })} placeholder="cth: Kenangan, Kenangan Coffee" />
          </label>
          <label className="wide">
            <span>Fakta untuk pemain · kenapa ia tak dikira ({form.f.length}/200)</span>
            <input className="adm-input" value={form.f} onChange={(e) => setForm({ ...form, f: e.target.value })} maxLength={200} placeholder="cth: Kopi Kenangan asal Indonesia, dibuka di Jakarta pada 2017." />
          </label>
          {err && <p className="adm-bad wide">{err}</p>}
          <div className="adm-actions wide">
            <button type="submit" className="primary" disabled={busy}>Simpan</button>
            <button type="button" onClick={() => setForm(null)}>Batal</button>
          </div>
        </form>
      ) : (
        <button className="adm-link" onClick={() => { setErr(''); setForm({ n: '', a: '', f: '' }) }}>+ Tambah umpan</button>
      )}
    </details>
  )
}

/* ---------- history ---------- */

function describe(r) {
  const o = r.old || {}
  const n = r.new || {}
  if (r.tbl === 'prompts') {
    if (r.action === 'INSERT') return ['Buat', `Soalan dibuat: ${n.q}`]
    if (r.action === 'DELETE') return ['Padam', `Soalan dipadam terus: ${o.q}`]
    const bits = [o.q !== n.q && `soalan → “${n.q}”`, o.cat !== n.cat && `kategori → ${CAT_LABEL[n.cat] || 'tiada'}`, o.hidden !== n.hidden && (n.hidden ? 'dipadam' : 'dipulihkan')].filter(Boolean)
    return ['Soalan', bits.join(' · ') || 'diubah']
  }
  if (r.tbl === 'decoys') {
    if (r.action === 'INSERT') return ['Umpan', `+ ${n.name}`]
    if (!o.deleted && n.deleted) return ['Umpan', `− ${o.name}`]
    return ['Umpan', `${n.name || o.name} diubah`]
  }
  if (r.action === 'DELETE') return ['Buang', `${o.name} (dipadam terus dari database)`]
  if (r.action === 'INSERT') return ['Tambah', `${n.name}${n.pinned ? ` (${n.tier})` : ''}`]
  if (!o.deleted && n.deleted) return ['Buang', o.name]
  if (o.deleted && !n.deleted) return ['Tambah', `${n.name} (dipulihkan)`]
  const bits = [
    o.name !== n.name && `nama → ${n.name}`,
    (o.tier !== n.tier || o.pinned !== n.pinned) && (n.pinned ? `tahap ${n.tier}` : 'tahap auto'),
    JSON.stringify(o.keys) !== JSON.stringify(n.keys) && (() => {
      const plus = (n.keys || []).filter((k) => !(o.keys || []).includes(k))
      const minus = (o.keys || []).filter((k) => !(n.keys || []).includes(k))
      return [plus.length && `+${plus.join(', ')}`, minus.length && `−${minus.join(', ')}`].filter(Boolean).join(' ')
    })(),
    (o.fact || '') !== (n.fact || '') && (n.fact ? 'fakta baru' : 'fakta dibuang'),
    o.pos !== n.pos && !(o.tier !== n.tier) && 'susunan',
  ].filter(Boolean)
  return ['Ubah', `${n.name}: ${bits.join(' · ') || 'diubah'}`]
}

function History({ id, names, busy, run, histKey }) {
  const [open, setOpen] = useState(false)
  const [list, setList] = useState(null)
  useEffect(() => {
    if (!open) return
    let live = true
    db.history(id).then((h) => live && setList(h)).catch(() => live && setList([]))
    return () => { live = false }
  }, [open, id, histKey])

  return (
    <details className="adm-fixes" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Sejarah perubahan <span className="adm-muted">· siapa ubah apa, boleh undo</span></summary>
      {!list ? <p className="adm-muted">Loading…</p> : !list.length ? <p className="adm-muted">Tiada perubahan lagi.</p> : (
        <ul>
          {list.map((r) => {
            const [kind, label] = describe(r)
            const canUndo = r.action === 'UPDATE' || (r.tbl === 'answers' && r.action === 'INSERT')
            return (
              <li key={r.id}>
                <span className={`adm-kind k-${kind}`}>{kind}</span>
                <span className="label" title={label}>{label} <span className="adm-muted">· {r.by === AI_ID ? 'AI' : r.by ? names[r.by] || 'admin' : 'skrip'} · {ago(r.at)}</span></span>
                {canUndo ? <button disabled={busy} onClick={() => run(id, () => db.undo(r), `Undo: ${label}`)}>Undo</button> : <span />}
              </li>
            )
          })}
        </ul>
      )}
    </details>
  )
}

/* ---------- paste ---------- */

// "1. Petronas", "- KLCC", "• Mid Valley" -> the name. "1 Utama" stays (no dot after the number).
// "KLIA | klia1, kuala lumpur airport" -> name KLIA with two extra spellings (new answers only).
const cleanLine = (l) => l.replace(/^\s*(?:\d+\s*[.):-]\s*|[-*•·]\s+)/, '').replace(/\s+/g, ' ').trim()
const squash = (s) => s.replace(/ /g, '')

// Each pasted line -> an existing answer (by name, then alias, then near-spelling) or a new one.
function matchLines(text, prompt, index, asNew) {
  const byName = new Map(prompt.answers.map((a) => [norm(a.n), a]))
  const seen = new Map()
  return text.split('\n').map(cleanLine).filter(Boolean).map((raw, i) => {
    const [line, extra = ''] = raw.split('|').map((s) => s.trim())
    const aliases = splitAliases(extra)
    let match = byName.get(norm(line))
    let how = 'nama'
    if (!match) {
      const k = [squash(keyify(line, index.strip)), squash(norm(line))].find((x) => x.length >= 2 && index.exact.has(x))
      if (k) { match = index.exact.get(k); how = 'alias' }
    }
    if (!match && !asNew.has(line)) {
      const f = findAnswer(line, index)
      if (f && !f.x) { match = f; how = 'hampir' }
    }
    const key = match ? `a:${match.id}` : `n:${norm(line)}`
    const dup = seen.get(key) ?? null
    if (dup === null) seen.set(key, i + 1)
    return { no: i + 1, line, aliases, match, how, name: match ? match.n : line, dup }
  })
}

function PasteList({ prompt, index, busy, onApply, onCancel }) {
  const [text, setText] = useState('')
  const [asNew, setAsNew] = useState(() => new Set())
  const rows = useMemo(() => matchLines(text, prompt, index, asNew), [text, prompt, index, asNew])
  const kept = rows.filter((r) => r.dup === null && norm(r.line))
  const tiers = shape(kept.length)
  const used = new Set(kept.filter((r) => r.match).map((r) => r.match.id))
  const dropped = prompt.answers.filter((a) => !used.has(a.id))
  const fresh = kept.filter((r) => !r.match)
  const near = kept.filter((r) => r.how === 'hampir').length
  const toggle = (line) => setAsNew((s) => { const n = new Set(s); if (n.has(line)) n.delete(line); else n.add(line); return n })
  const tierOf = new Map(kept.map((r, i) => [r.no, tiers[i]]))

  function apply() {
    if (dropped.length && !confirm(`${dropped.length} jawapan sedia ada akan dibuang sebab tiada dalam senarai. Teruskan?`)) return
    onApply(kept)
  }

  return (
    <div className="adm-form adm-paste">
      <h4>Tampal senarai · ganti semua jawapan</h4>
      <p className="adm-muted adm-hint">
        Satu jawapan satu baris. <b>Paling biasa di atas, paling jarang paling bawah.</b> Atas sekali jadi 10 ({tiers.filter((t) => t === 10).length} jawapan, ~5%, 1–5),
        bawah sekali jadi satu-satunya 100, tengah dibahagi 15% · 45% · 40% ke 30 · 60 · 85. Nombor dan bullet di depan dibuang sendiri.
        Ejaan lain untuk jawapan baru: <code>Nama | ejaan 1, ejaan 2</code>. Lepas ni boleh edit macam biasa.
      </p>
      <textarea className="adm-input" rows={10} value={text} onChange={(e) => setText(e.target.value)} placeholder={'Petronas Twin Towers | KLCC, twin towers\nKL Tower\n...\nyang paling jarang'} autoFocus />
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
                  <span className="name">{r.line}{r.aliases.length > 0 && <span className="adm-muted"> · {r.aliases.join(', ')}</span>}</span>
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

function Aliases({ keys, onRemove, removed }) {
  const [all, setAll] = useState(false)
  const shown = all || onRemove ? keys : keys.slice(0, 4)
  return (
    <div className="adm-aliases">
      <span className="adm-label">Diterima sebagai</span>
      {shown.map((k) => (
        onRemove
          ? <button type="button" key={k} className={`adm-key ${removed?.has(k) ? 'off' : ''}`} onClick={() => onRemove(k)} title={removed?.has(k) ? 'klik untuk kekalkan' : 'klik untuk buang ejaan ni'}>{k} {removed?.has(k) ? '↺' : '×'}</button>
          : <code key={k}>{k}</code>
      ))}
      {!onRemove && keys.length > 4 && (
        <button className="adm-link" onClick={() => setAll(!all)}>{all ? 'kurangkan' : `+${keys.length - 4} lagi`}</button>
      )}
    </div>
  )
}

// init.t: the pinned tier, or null = Auto (worked out from the answer's rank).
function AnswerForm({ init, keys, example, title, submitLabel, onSubmit, onCancel, busy, locked = false }) {
  const [v, setV] = useState(init)
  const [err, setErr] = useState('')
  const [removed, setRemoved] = useState(() => new Set())
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value })
  const toggleKey = (k) => setRemoved((s) => { const x = new Set(s); if (x.has(k)) x.delete(k); else x.add(k); return x })
  return (
    <form
      className="adm-form"
      onSubmit={async (e) => {
        e.preventDefault()
        if (!v.n.trim()) return setErr('Nama kosong')
        const r = await onSubmit({ ...v, n: v.n.trim(), f: v.f.trim(), keys: (keys || []).filter((k) => !removed.has(k)) })
        if (typeof r === 'string') setErr(r)
      }}
      onKeyDown={(e) => e.key === 'Escape' && onCancel()}
    >
      <h4>{title}</h4>
      <label>
        <span>Nama dipapar{locked ? ' · dikunci hari ni' : ''}</span>
        <input className="adm-input" value={v.n} onChange={set('n')} autoFocus maxLength={120} disabled={locked} />
      </label>
      <div className="wide">
        <span className="adm-label">Tahap{locked ? ' · dikunci hari ni' : ''}</span>
        <p className="adm-muted adm-hint">
          Auto: disusun ikut kedudukan (satu 100 sahaja, ~5% di 10). Pilih tahap untuk kunci tepat-tepat.
          {init.shown && v.t === null ? ` Sekarang: ${init.shown}.` : ''}
        </p>
        <div className="adm-chips">
          <button type="button" className={`adm-chip plain ${v.t === null ? 'on' : ''}`} disabled={locked} onClick={() => setV({ ...v, t: null })}>Auto</button>
          {TIERS.map((t) => (
            <button type="button" key={t} disabled={locked} className={`adm-chip t${t} ${v.t === t ? 'on' : ''}`} onClick={() => setV({ ...v, t })}>
              {t} <span>{tierName(t)}</span>
            </button>
          ))}
        </div>
      </div>
      <label className="wide">
        <span>Ejaan lain · pisah dengan koma (BM, English, singkatan)</span>
        <input className="adm-input" value={v.a} onChange={set('a')} placeholder="cth: Tioman, Tioman Island" />
      </label>
      {keys && <div className="wide"><Aliases keys={keys} onRemove={locked ? null : toggleKey} removed={removed} /></div>}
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

/* ---------- AI suggestions ---------- */

async function review(body) {
  const r = await fetch(DEV ? '/__admin/review' : '/api/admin/review', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-tekalahh-admin': '1', Authorization: `Bearer ${await db.token()}` },
    body: JSON.stringify(body),
  })
  const txt = await r.text()
  if (!r.ok) throw new Error(`${r.status} ${txt.slice(0, 200)}`)
  return JSON.parse(txt)
}

const CONF = { high: 'yakin', medium: 'agak yakin', low: 'kurang yakin' }
// The AI's id in Sejarah (auto-accept, see supabase/migrations/*_ai_auto_accept.sql)
const AI_ID = '00000000-0000-4000-8000-00000000a1a1'

function Suggestions({ all, busy, run, say, onOpen }) {
  const [data, setData] = useState(null) // {pending, aiRejected, aiApproved}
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

  // Write the answer first, then mark the suggestion. If marking fails it stays pending,
  // and the "dah diterima" check below catches it next time.
  const approve = async (s, entry) => {
    const p = all[s.prompt_id]
    const strip = new Set(p.strip)
    let write, msg
    if (s.verdict === 'alias') {
      const a = p.answers.find((x) => x.n === s.alias_of)
      if (!a) return say(`“${s.alias_of}” tiada lagi dalam soalan ni`, true)
      write = () => db.saveAnswer(p.id, { id: a.id, name: a.n, keys: [...new Set([...a.k, ...keysFor(strip, s.guess)])], tier: a.hint, pinned: a.pinned, fact: a.f })
      msg = `Alias “${s.guess}” → ${s.alias_of}`
    } else {
      write = () => db.saveAnswer(p.id, { name: entry.n, keys: keysFor(strip, entry.n, [s.guess], entry.a), tier: entry.t ?? AUTO_HINT, pinned: entry.t != null, fact: entry.f })
      msg = `Ditambah: ${entry.n}`
    }
    if (await run(p.id, write, msg)) {
      setEditing(null)
      await decide(s, 'approved')
    }
  }

  const runNow = async () => {
    setRunning(true)
    try {
      const r = await review({ action: 'run' })
      say(`✓ ${r.queued} tekaan dalam queue · ${r.new} baru · ${r.alias} alias · ${r.invalid} ditolak · ${r.auto ? `${r.auto} auto-terima · ` : ''}${r.input + r.output} token${r.notes?.length ? ` · ${r.notes.length} nota` : ''}`)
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
        <p className="adm-muted">Perlu REVIEW_SECRET (dev: .env.local, live: Vercel) dan function dah deploy. Lihat bahagian “AI review” dalam README.</p>
        <button onClick={load}>Cuba lagi</button>
      </main>
    )
  }
  if (!data) return <main className="adm-page adm-muted">Loading cadangan…</main>

  return (
    <main className="adm-page">
      <div className="adm-bar">
        <span>
          <b>{data.pending.length}</b> <span className="adm-muted">cadangan menunggu · AI semak tekaan salah setiap 2 jam. Yakin + 2 pemain + bukan politik masuk sendiri, yang lain anda putuskan</span>
        </span>
        <button className="adm-sug-run" disabled={running} onClick={runNow} title="Panggil Gemini sekarang">
          {running ? 'Menyemak…' : 'Semak sekarang'}
        </button>
      </div>

      {!data.pending.length && <p className="adm-empty">Tiada cadangan baru. Semakan seterusnya dalam 2 jam.</p>}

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
              ) : hit?.x ? (
                <div className="adm-actions">
                  <span className="adm-muted">Ini umpan <b>{hit.n}</b>: bukan jawapan.</span>
                  <button onClick={() => decide(s, 'rejected')}>Tolak</button>
                </div>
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

      {data.aiApproved?.length > 0 && (
        <details className="adm-fixes adm-sug-rejected">
          <summary>{data.aiApproved.length} yang AI terima sendiri <span className="adm-muted">· silap? Undo di Sejarah soalan tu</span></summary>
          <ul>
            {data.aiApproved.map((s) => (
              <li key={s.id}>
                <button className="adm-link adm-mono" onClick={() => onOpen(s.prompt_id)}>{s.prompt_id}</button>
                <span className="label"><code>{s.guess}</code> → {s.verdict === 'alias' ? `alias ${s.alias_of}` : `baru: ${s.name}`} · {s.reason}</span>
                <span />
              </li>
            ))}
          </ul>
        </details>
      )}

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

function Schedule({ all, plan, busy, pin, onOpen }) {
  const today = todayNumber()
  const [span, setSpan] = useState(14)
  const days = Array.from({ length: span }, (_, i) => today + i)
  const choices = useMemo(
    () => [...plan.playable].sort((a, b) => all[a].q.localeCompare(all[b].q)),
    [plan.playable, all],
  )

  // Pin (or with id = null, unpin) one slot.
  function pinOne(day, slot, id) {
    const slots = [...(plan.pins[day] || [])]
    while (slots.length <= slot) slots.push(null)
    slots[slot] = id
    const name = id ? all[id].q.replace(/^Namakan satu /, '') : 'auto'
    pin(day, slots, `Jadual hari #${day} slot ${slot + 1}: ${name}`)
  }

  return (
    <main className="adm-page">
      <p className="adm-muted">
        {PER_DAY} soalan sehari, sama untuk Naik dan Turun. Setiap kali Terbit, hari yang dah lepas, hari ni dan esok jadi tetap
        (semua slot di-pin), jadi soalan baru tak ubah set yang pemain dah main. Hari ni dikunci. Hari lain: pilih soalan untuk
        mana-mana slot, yang lain diisi auto.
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
                        disabled={busy || d === today}
                        onChange={(e) => pinOne(d, i, e.target.value || null)}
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
