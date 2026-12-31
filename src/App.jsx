import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import World, { CAMERA } from './World'
import Ad, { AD_SLOTS } from './Ad'
import { rideTime } from './climbScene'
import { LogoMark, Mail, Music, SignArrow, Sound, Share } from './Icons'
import { CAT_LABEL } from './lib/categories'
import { isMuted, isMusicOn, onMusicChange, onMuteChange, setMusicOn, setMuted, sfx } from './lib/sfx'
import { buildIndex, findAnswer, norm, suggestAnswer } from './lib/match'
import { foundAnswers, logAnswer, logShare, playerCount, scoreSpread, sendFeedback } from './lib/log'
import { oneSejuta, sejutaCandidates } from './lib/sejuta'
import {
  ACTIVE_MODES, MAX, MODES, PER_DAY, READ_SECONDS, SECONDS, isDone, loadDay, loadStats, msToNextDay, planOf, promptsForDay,
  altOf, dateOf, placeAt, placeParts, recordFinish, saveDay, shareText, todayNumber, total,
} from './lib/game'
import { archiveDays, archiveLineup } from './lib/archive'
import { Fireworks, isNewYear } from './NewYear'

// Shown in the contact panel on the home page.
const CREATOR_EMAIL = 'amirhazif7711@gmail.com'
// Shown in Tentang. A real name here builds more trust than an anonymous site: edit freely.
const CREATOR_WHO = 'Cho, pelajar Malaysia'

// Questions and answers: the files the admin publishes to Supabase Storage (cached ~1 min), or
// the copy bundled with the site (public/data) if Storage can't be reached.
const LIVE = import.meta.env.VITE_SUPABASE_URL ? `${import.meta.env.VITE_SUPABASE_URL}/storage/v1/object/public/data` : ''
async function loadData(file) {
  if (LIVE) {
    try {
      const r = await fetch(`${LIVE}/${file}`)
      if (r.ok) return await r.json()
    } catch {
      /* fall through to the bundled copy */
    }
  }
  const r = await fetch(`/data/${file}`)
  if (!r.ok) throw new Error(`${file}: ${r.status}`)
  return r.json()
}

const files = new Map() // the published files, as loaded
function loadFile(id) {
  if (!files.has(id)) {
    const p = loadData(`p/${id}.json`)
    p.catch(() => files.delete(id)) // let a retry fetch again
    files.set(id, p)
  }
  return files.get(id)
}

// The file with its one Satu dalam Sejuta picked (see lib/sejuta.js). fresh = ask again which
// answers are found: each new round does, so a find in Naik already counts for Turun. The result
// screen reuses the round's copy, so it shows the answers as they were when the round started.
const cache = new Map()
function loadPrompt(id, fresh = false) {
  if (fresh) cache.delete(id)
  if (!cache.has(id)) {
    const p = loadFile(id).then(async (raw) => oneSejuta(raw, await foundAnswers(id, sejutaCandidates(raw))))
    p.catch(() => cache.delete(id))
    cache.set(id, p)
  }
  return cache.get(id)
}

export default function App() {
  const [index, setIndex] = useState(null)
  const [error, setError] = useState(null)
  const [screen, setScreen] = useState('home') // home | play | archive | practice | result
  const [mode, setMode] = useState('naik')
  const [practice, setPractice] = useState(null) // an archive run: { ids, results, day }. Never saved or logged.
  const [live, setLive] = useState(0) // running score, drives the camera
  const [ride, setRide] = useState(null) // lift ride after an answer (World draws it)
  const [asking, setAsking] = useState(false) // a question is open: the header shows Keluar
  const [dayIds, setDayIds] = useState([]) // locked when a daily mode is opened
  const [about, setAbout] = useState(false)
  const day = todayNumber()
  const [saved, setSaved] = useState(() => ({ naik: loadDay('naik', day), turun: loadDay('turun', day) }))

  useEffect(() => {
    loadData('index.json')
      .then(setIndex)
      .catch(() => setError('Alamak, Data Tekalahh dah habis! Cuba reload page ini'))
  }, [])

  // A new screen starts at the top (the archive opens from the bottom of the long home page).
  useEffect(() => { window.scrollTo(0, 0) }, [screen])

  const ids = useMemo(() => (index ? index.prompts.map((p) => p.id) : []), [index])
  const plan = useMemo(() => planOf(index), [index])

  // Arkib (Cho, 2026-12-23): past days, play only. Replaces the 2 extra random sets a day.
  const startArchive = (m, d) => {
    const set = archiveLineup(plan, d, m)
    if (!set.length) return
    setMode(m)
    setPractice({ ids: set, results: null, day: d })
    setLive(0)
    setScreen('practice')
  }
  const openArchive = () => { setPractice(null); setScreen('archive') }
  const openMode = (m) => {
    setMode(m)
    const s = saved[m]
    const todays = s?.ids?.length ? s.ids : promptsForDay(plan, day, m)
    setDayIds(todays)
    setLive(s ? total(s.results) : 0)
    setScreen(isDone(s) ? 'result' : 'play')
  }
  const goHome = () => { setPractice(null); setScreen('home') }

  const camera = screen === 'home' || screen === 'archive' ? CAMERA.home : CAMERA[mode](live / MAX)

  let body
  if (error) body = <p className="note panel">{error}</p>
  else if (!index) body = <p className="note panel">Memuatkan…</p>
  else if (screen === 'play') {
    const s = saved[mode]
    body = (
      <Play
        key={`daily-${mode}`}
        mode={mode}
        logDay={day}
        ids={dayIds}
        initial={(s?.results || []).filter((r) => r && !r.pending)}
        onScore={setLive}
        onRide={setRide}
        onProgress={(results) => {
          const next = { ids: dayIds, results }
          saveDay(mode, day, next)
          setSaved((all) => ({ ...all, [mode]: next }))
        }}
        onDone={(results) => {
          recordFinish(mode, day, total(results))
          setScreen('result')
        }}
        onAsking={setAsking}
      />
    )
  } else if (screen === 'archive') {
    body = <Archive today={day} plan={plan} onPlay={startArchive} onHome={goHome} />
  } else if (screen === 'practice') {
    body = (
      <Play
        key={`archive-${practice.day}-${practice.ids.join()}`}
        mode={mode}
        ids={practice.ids}
        initial={[]}
        onScore={setLive}
        onRide={setRide}
        onProgress={() => {}}
        onDone={(results) => { setPractice((p) => ({ ...p, results })); setScreen('result') }}
        onAsking={setAsking}
      />
    )
  } else if (screen === 'result') {
    const isPractice = !!practice?.results
    const shownIds = isPractice ? practice.ids : saved[mode].ids
    // Naik and Turun share one daily set, so a full answer list (every answer with its score) would
    // give away the other mode's answers. It opens once every mode playing these questions is done.
    const lockedBy = isPractice ? null : ACTIVE_MODES.find((m) => m !== mode && !isDone(saved[m]) &&
      (saved[m]?.ids?.length ? saved[m].ids : promptsForDay(plan, day, m)).some((id) => shownIds.includes(id)))
    body = (
      <Result
        mode={mode}
        day={isPractice ? practice.day : day}
        lockedBy={lockedBy}
        ids={shownIds}
        results={isPractice ? practice.results : saved[mode].results}
        archive={isPractice}
        onHome={goHome}
        onArchive={openArchive}
      />
    )
  } else {
    body = <Home day={day} saved={saved} promptCount={ids.length} onOpen={openMode} onArchive={openArchive} />
  }

  const playing = screen === 'play' || screen === 'practice'
  const quit = () => {
    if (!window.confirm('Keluar? Soalan ini akan dikira tak sempat.')) return
    if (screen === 'play') {
      // Leaving mid-question burns it, same as a refresh.
      const cur = loadDay(mode, day)
      if (cur) {
        saveDay(mode, day, cur)
        setSaved((all) => ({ ...all, [mode]: cur }))
      }
    }
    setAsking(false)
    goHome()
  }
  return (
    <>
      {/* The city stays behind play on every screen, dimmed, climbing with the score. */}
      <World target={camera} alt={screen !== 'home' ? altOf(mode, live) : null} ride={playing ? ride : null} />
      <div className={`shell ${playing ? 'on-road' : ''} ${playing && ride ? 'climbing' : ''}`}>
        <header className="top">
          <div className="brand">
            {playing
              ? <span className="logo"><LogoMark size={30} /><span className="logo-word">Tekalahh</span></span>
              : <button className="logo" onClick={goHome}><LogoMark size={30} />Tekalahh</button>}
            <span className="brand-tag">Sejauh mana anda tahu Tanah Air tercinta?</span>
          </div>
          <div className="top-right">
            {playing && asking && <button className="quit" onClick={quit}>Keluar</button>}
            {screen !== 'home' && screen !== 'archive' && ACTIVE_MODES.length > 1 && (
              <span className={`route ${mode}`}><SignArrow dir={MODES[mode].dir} size={14} />{MODES[mode].name}</span>
            )}
            {screen === 'home' && <ContactButton />}
            <MusicButton />
            <MuteButton />
          </div>
        </header>
        <main>{body}</main>
        {!playing && (
          <footer className="foot">
            <a className="foot-link" href="/arkib">Arkib soalan &amp; jawapan</a>
            <span aria-hidden="true"> · </span>
            <button type="button" className="foot-link" onClick={() => { sfx.tap(); setAbout(true) }}>Tentang &amp; privasi</button>
            <span aria-hidden="true"> · </span>Jawapan daripada Wikipedia (CC BY-SA) dan sumber lain yang dipercayai.
          </footer>
        )}
        {about && <About onClose={() => setAbout(false)} />}
      </div>
    </>
  )
}

// Who made it, where answers come from, what we store. Plain words; players are wary of unknown links.
function About({ onClose }) {
  const ref = useRef(null)
  // No close() in cleanup: StrictMode re-runs effects, and close() fires onClose (shuts it at once).
  // Unmounting removes the dialog anyway.
  useEffect(() => { if (ref.current && !ref.current.open) ref.current.showModal() }, [])
  return (
    <dialog ref={ref} className="about" onClose={onClose} onClick={(e) => { if (e.target === ref.current) onClose() }} aria-labelledby="about-h">
      <div className="about-body">
        <h2 id="about-h">Tentang Tekalahh</h2>
        <p>Trivia harian tentang Malaysia: makanan, tempat, lagu, kartun, sejarah. Percuma, tiada akaun. Laman ini dibiayai oleh iklan.</p>
        <p>Dibina oleh {CREATOR_WHO}. Ini projek bebas, bukan milik mana-mana syarikat atau agensi kerajaan.</p>

        <h3>Dari mana jawapan datang?</h3>
        <p>Senarai jawapan dibina daripada Wikipedia (CC BY-SA) dan sumber lain yang dipercayai, kemudian disemak secara manual. Tahap jarang setiap jawapan dianggar daripada berapa kerap orang mencarinya. Jawapan yang anda rasa patut diterima boleh dicadangkan selepas setiap soalan.</p>

        <h3>Privasi</h3>
        <ul>
          <li>Tiada nama, emel atau nombor telefon diminta.</li>
          <li>Jawapan yang anda taip (betul atau salah) disimpan tanpa nama, bersama ID rawak pelayar ini, supaya kami boleh tambah jawapan yang tertinggal dan kira jumlah pemain.</li>
          <li>Untuk menyekat spam, kami simpan kod pendek yang dijana daripada alamat IP rangkaian anda (hash bergaram). Alamat IP sebenar tidak disimpan dan kod itu tidak boleh ditukar balik kepada IP.</li>
          <li>Markah dan streak anda disimpan dalam pelayar ini sahaja. Kosongkan data laman untuk padamnya.</li>
          <li>Cadangan yang anda hantar disimpan untuk disemak admin.</li>
          <li>Iklan dipaparkan oleh Google AdSense. Google dan rakan kongsinya menggunakan kuki untuk memaparkan iklan berdasarkan lawatan anda ke laman ini dan laman lain. Anda boleh tutup iklan berperibadi di <a href="https://adssettings.google.com" target="_blank" rel="noopener noreferrer">Tetapan Iklan Google</a>. Lihat juga <a href="https://policies.google.com/technologies/partner-sites" target="_blank" rel="noopener noreferrer">cara Google menggunakan data</a>.</li>
        </ul>

        <h3>Hubungi</h3>
        <p><a href={`mailto:${CREATOR_EMAIL}?subject=Tekalahh`}>{CREATOR_EMAIL}</a></p>

        <button type="button" className="btn primary" onClick={onClose} autoFocus>Tutup</button>
      </div>
    </dialog>
  )
}

function ContactButton() {
  const [open, setOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const ref = useRef(null)
  useEffect(() => {
    if (!open) return
    const close = (e) => { if (e.key === 'Escape' || (e.type === 'pointerdown' && !ref.current?.contains(e.target))) setOpen(false) }
    window.addEventListener('pointerdown', close)
    window.addEventListener('keydown', close)
    return () => { window.removeEventListener('pointerdown', close); window.removeEventListener('keydown', close) }
  }, [open])
  async function copy() {
    try { await navigator.clipboard.writeText(CREATOR_EMAIL); setCopied(true) } catch { /* no clipboard */ }
  }
  return (
    <div className="contact" ref={ref}>
      <button className="icon-btn" onClick={() => { sfx.tap(); setOpen(!open); setCopied(false) }} aria-label="Hubungi pencipta" aria-expanded={open}>
        <Mail />
      </button>
      {open && (
        <div className="contact-pop" role="dialog" aria-label="Hubungi pencipta">
          <span className="contact-k">Pencipta Tekalahh</span>
          <a className="contact-mail" href={`mailto:${CREATOR_EMAIL}?subject=Tekalahh`}>{CREATOR_EMAIL}</a>
          <button className="btn small" onClick={copy}>{copied ? 'Telah disalin' : 'Salin emel'}</button>
        </div>
      )}
    </div>
  )
}

// Collapsed link that opens a short form; sends to the feedback table (see lib/log.js).
function FeedbackBox({ kind, promptId = null, cta, title, placeholder }) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [state, setState] = useState('idle') // idle | sending | sent | failed
  const inputRef = useRef(null)
  useEffect(() => { if (open) inputRef.current?.focus() }, [open])
  async function send(e) {
    e.preventDefault()
    if (!text.trim() || state === 'sending') return
    setState('sending')
    const ok = await sendFeedback({ kind, promptId, body: text.trim() })
    setState(ok ? 'sent' : 'failed')
    if (ok) sfx.tap()
  }
  if (state === 'sent') return <p className="fb fb-done" aria-live="polite">Terima kasih! Admin kami akan semak.</p>
  if (!open) {
    return <button type="button" className="fb fb-open" onClick={() => { sfx.tap(); setOpen(true) }}>{cta}</button>
  }
  return (
    <form className="fb fb-form" onSubmit={send}>
      <label className="fb-title" htmlFor={`fb-${kind}`}>{title}</label>
      <textarea id={`fb-${kind}`} ref={inputRef} rows={2} maxLength={300} value={text} placeholder={placeholder}
        onChange={(e) => { setText(e.target.value); if (state === 'failed') setState('idle') }}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) send(e) }} />
      {state === 'failed' && <p className="fb-err">Tidak dapat dihantar. Cuba lagi sebentar.</p>}
      <div className="fb-row">
        <button type="button" className="btn small ghost" onClick={() => setOpen(false)}>Batal</button>
        <button type="submit" className="btn small primary" disabled={!text.trim() || state === 'sending'}>
          {state === 'sending' ? 'Menghantar…' : 'Hantar'}
        </button>
      </div>
    </form>
  )
}

function MuteButton() {
  const [m, setM] = useState(isMuted)
  useEffect(() => onMuteChange(setM), [])
  return (
    <button
      className="icon-btn"
      onClick={() => { setMuted(!m); if (m) sfx.tap() }}
      aria-label={m ? 'Hidupkan bunyi' : 'Senyapkan bunyi'}
      aria-pressed={!m}
    >
      <Sound on={!m} />
    </button>
  )
}

// Music only. Greyed out while all sound is muted (the music can't play then anyway).
function MusicButton() {
  const [on, setOn] = useState(isMusicOn)
  const [m, setM] = useState(isMuted)
  useEffect(() => onMusicChange(setOn), [])
  useEffect(() => onMuteChange(setM), [])
  return (
    <button
      className="icon-btn"
      onClick={() => { setMusicOn(!on); sfx.tap() }}
      disabled={m}
      aria-label={on ? 'Matikan muzik' : 'Hidupkan muzik'}
      aria-pressed={on && !m}
    >
      <Music on={on && !m} />
    </button>
  )
}

// Home copy per mode: one short rule the player can act on (Naik/Turun alone said nothing).
const MODE_HOME = {
  naik: { rule: 'Jawapan paling jarang menang' },
  turun: { rule: 'Jawapan paling awam menang' },
}

// A real prompt from the data, so "rarity scores" means something before the first game.
const HOWTO_EXAMPLE = {
  q: 'Namakan satu jenis kuih tradisional',
  rows: [
    { n: 'Karipap', t: 10 },
    { n: 'Keria', t: 30 },
    { n: 'Tebaloi', t: 85 },
    { n: 'Kuih ulat-ulat', t: 100 },
  ],
}
const HOWTO_KEY = 'tekalahh:howto-seen'

function HowTo({ open, onToggle }) {
  if (!open) {
    return (
      <button type="button" className="howto-open" onClick={() => { sfx.tap(); onToggle(true) }}>
        Cara main?
      </button>
    )
  }
  const both = ACTIVE_MODES.length > 1
  return (
    <section className="howto" aria-labelledby="howto-h">
      <div className="howto-head">
        <h2 id="howto-h">Cara main</h2>
        <button type="button" className="howto-close" onClick={() => onToggle(false)} aria-label="Tutup cara main">Faham</button>
      </div>
      <ol className="howto-steps">
        <li><b>Taip satu jawapan</b> dalam {SECONDS} saat.</li>
        <li><b>Markah ikut berapa ramai orang terfikir jawapan itu.</b></li>
      </ol>
      <div className="howto-ex">
        <div className="howto-q">“{HOWTO_EXAMPLE.q}”</div>
        <table>
          <thead>
            <tr>
              <th scope="col">Jawapan</th>
              <th scope="col" className="c-naik"><SignArrow dir="up" size={12} /> Naik</th>
              {both && <th scope="col" className="c-turun"><SignArrow dir="down" size={12} /> Turun</th>}
            </tr>
          </thead>
          <tbody>
            {HOWTO_EXAMPLE.rows.map((r) => (
              <tr key={r.n}>
                <th scope="row">{r.n}</th>
                <td className={r.t === 100 ? 'best' : ''}>{r.t}</td>
                {both && <td className={MODES.turun.score(r.t) === 100 ? 'best' : ''}>{MODES.turun.score(r.t)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function Home({ day, saved, promptCount, onOpen, onArchive }) {
  const allDone = ACTIVE_MODES.every((m) => isDone(saved[m]))
  const [players, setPlayers] = useState(null)
  // Open for first-timers (never finished a game, never closed it); a small button after that.
  const [howto, setHowto] = useState(() => {
    try {
      return !localStorage.getItem(HOWTO_KEY) && ACTIVE_MODES.every((m) => !loadStats(m).played)
    } catch { return true }
  })
  const toggleHowto = (v) => {
    setHowto(v)
    if (!v) try { localStorage.setItem(HOWTO_KEY, '1') } catch { /* private mode */ }
  }
  useEffect(() => { playerCount().then(setPlayers) }, [])
  const [newYear] = useState(() => isNewYear())
  const [shot, setShot] = useState(0)
  return (
    <section className="home">
      {newYear && <Fireworks shot={shot} />}
      <div className="sign big home-sign">
        <span className="shield">{dateOf(day)}</span>
        <h1>Tekalahh</h1>
        <div className="sign-sub">Trivia harian Malaysia</div>
        {/* 500 players since day 1 (13 Dec): 557 by 23 Dec in answer_log (Cho, 2026-12-23) */}
        {newYear && (
          <button type="button" className="ny" onClick={() => { sfx.tap(); setShot((n) => n + 1) }}
            aria-label="Selamat Tahun Baru 2027">
            <span className="ny-big">Selamat Tahun Baru!!</span>
            <span className="ny-year">2027</span>
          </button>
        )}
        <p className="thanks">Terima kasih <b>500+</b> pemain! Korang memang terbaik.</p>
        <div className="sign-rule" />
        <div className="sign-facts"><span>{PER_DAY} Soalan</span><span>{SECONDS} Saat</span><span>Percuma</span></div>
      </div>

      <HowTo open={howto} onToggle={toggleHowto} />

      {ACTIVE_MODES.map((m) => {
        const M = MODES[m]
        const s = saved[m]
        const done = isDone(s)
        const started = !!s && s.results.length > 0 && !done
        const stats = loadStats(m)
        const status = done ? `Selesai · ${total(s.results)}/${MAX}` : started ? 'Sambung' : 'Main'
        return (
          <button key={m} className={`mode-card ${m}`} onClick={() => { sfx.tap(); onOpen(m) }}
            aria-label={`${M.name}: ${MODE_HOME[m].rule}. ${status}`}>
            <span className="mode-arrow"><SignArrow dir={M.dir} size={34} /></span>
            <span className="mode-body">
              <span className="mode-top">
                <span className="mode-name">{ACTIVE_MODES.length > 1 ? M.name : 'Main'}</span>
                {ACTIVE_MODES.length > 1 && <span className="mode-status">{status}</span>}
              </span>
              <span className="mode-rule">{MODE_HOME[m].rule}</span>
              {stats.streak > 0 && <span className="streak">{stats.streak} hari berturut-turut</span>}
            </span>
          </button>
        )
      })}

      {/* Today's daily-set rank stays here, so playing archive days doesn't lose it */}
      {ACTIVE_MODES.filter((m) => isDone(saved[m])).map((m) => (
        <Spread key={m} mode={m} day={day} score={total(saved[m].results)} wait={0}
          label={ACTIVE_MODES.length > 1 ? MODES[m].name : null} />
      ))}

      {day > 1 && (
        <button type="button" className="archive-open" onClick={() => { sfx.tap(); onArchive() }}>
          <span className="archive-open-t">Arkib</span>
          <span className="archive-open-s">Main soalan {day - 1} hari lepas</span>
          <span className="archive-open-go" aria-hidden="true">›</span>
        </button>
      )}

      <p className="home-meta">
        {allDone ? <Countdown /> : 'Set baharu 12 tengah malam'}
        <span aria-hidden="true"> · </span>{promptCount} topik
        {players > 0 && <><span aria-hidden="true"> · </span><b>{players.toLocaleString('en-MY')}</b> pemain</>}
      </p>

      <FeedbackBox
        kind="question"
        cta="Cadang soalan"
        title="Cadang soalan baharu"
        placeholder="Contoh: Namakan satu jenis sambal"
      />
    </section>
  )
}

// Arkib: every past day, newest first. Play only: nothing saved, logged or counted.
const HARI = ['Ahad', 'Isnin', 'Selasa', 'Rabu', 'Khamis', 'Jumaat', 'Sabtu']
const weekdayOf = (d) => HARI[new Date(Date.UTC(2026, 11, 13) + (d - 1) * 86400000).getUTCDay()]
function Archive({ today, plan, onPlay, onHome }) {
  const days = archiveDays(today)
  return (
    <section className="archive">
      <div className="sign">
        <span className="shield">Arkib</span>
        <h2>Soalan hari lepas</h2>
        <div className="sign-sub">Main mana-mana hari. Markah tak disimpan dan tak masuk ranking.</div>
      </div>
      <ul className="archive-list">
        {days.map((d) => (
          <li key={d} className="archive-row">
            <span className="archive-date"><b>{dateOf(d)}</b><small>{weekdayOf(d)}</small></span>
            <span className="archive-btns">
              {ACTIVE_MODES.map((m) => (
                <button key={m} type="button" className={`archive-btn ${m}`}
                  disabled={!archiveLineup(plan, d, m).length}
                  aria-label={`${MODES[m].name}, ${dateOf(d)}`}
                  onClick={() => { sfx.tap(); onPlay(m, d) }}>
                  <SignArrow dir={MODES[m].dir} size={13} />{MODES[m].name}
                </button>
              ))}
            </span>
          </li>
        ))}
      </ul>
      <button className="btn ghost" onClick={onHome}>Kembali</button>
    </section>
  )
}

function Countdown() {
  const [ms, setMs] = useState(msToNextDay())
  useEffect(() => {
    const t = setInterval(() => setMs(msToNextDay()), 1000)
    return () => clearInterval(t)
  }, [])
  const pad = (n) => String(n).padStart(2, '0')
  const h = Math.floor(ms / 3600000)
  const m = Math.floor((ms % 3600000) / 60000)
  const s = Math.floor((ms % 60000) / 1000)
  return <span>Set baharu dalam <b>{pad(h)}:{pad(m)}:{pad(s)}</b></span>
}

const DOCK_MS = 420 // the answer box's rise, .dock-in in index.css
const reduceMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

function Play({ mode, ids, initial, onScore, onProgress, onDone, onAsking, onRide, logDay = null }) {
  const M = MODES[mode]
  const [results, setResults] = useState(initial) // finished prompts only
  const idx = results.length
  const [prompt, setPrompt] = useState(null)
  const [phase, setPhase] = useState('loading') // loading | asking | climb | reveal
  const climbRef = useRef({ timers: [], arrived: true })
  const [last, setLast] = useState(null)
  const [left, setLeft] = useState(SECONDS)
  const [reading, setReading] = useState(false) // the question shows alone for READ_SECONDS, then the answer box
  const [input, setInput] = useState('')
  const [wrong, setWrong] = useState(null) // last rejected guess
  const [decoy, setDecoy] = useState(null) // last guess that hit a decoy: {input, n, f}, stays until the next guess
  const [suggest, setSuggest] = useState(null) // near-miss answer offered as a button
  const suggestedRef = useRef(false) // one suggestion per question
  const deadline = useRef(0)
  const inputRef = useRef(null)
  const textRef = useRef(null)
  const plateRef = useRef(null)
  const signRef = useRef(null)
  const signTop = useRef(null) // where the question sat in the reading window, for the glide down
  const indexRef = useRef(null)
  const lastSecond = useRef(SECONDS)
  const nextRef = useRef(null)
  useEffect(() => { if (phase === 'reveal') nextRef.current?.focus() }, [phase])

  const freshRef = useRef(true) // the first load of a round asks again which answers are found
  useEffect(() => {
    const fresh = freshRef.current
    freshRef.current = false
    ids.forEach((id) => loadPrompt(id, fresh).catch(() => {}))
  }, [ids])
  useEffect(() => { onScore(total(results)) }, [results, onScore])
  useEffect(() => { onAsking(phase === 'asking') }, [phase, onAsking])
  useEffect(() => () => onAsking(false), [onAsking])

  // Load the current prompt, mark it started (refresh = miss), start the timer.
  useEffect(() => {
    if (idx >= ids.length) return
    let live = true
    loadPrompt(ids[idx]).then((p) => {
      if (!live) return
      indexRef.current = buildIndex(p)
      setPrompt(p)
      setInput('')
      setWrong(null)
      setDecoy(null)
      setSuggest(null)
      suggestedRef.current = false
      setLeft(SECONDS)
      lastSecond.current = SECONDS
      onProgress([...results, { pending: true }])
      setReading(true)
      setPhase('asking')
    })
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idx, ids.join()])

  // Reading window: the question alone, then the answer box appears and the clock starts.
  useEffect(() => {
    if (phase !== 'asking' || !reading) return
    const t = setTimeout(() => {
      deadline.current = performance.now() + SECONDS * 1000
      signTop.current = signRef.current?.getBoundingClientRect().top ?? null
      setReading(false)
    }, READ_SECONDS * 1000)
    return () => clearTimeout(t)
  }, [phase, reading, idx])

  // When the answer box rises, the question glides from the middle down to its place above it
  // instead of jumping there.
  useLayoutEffect(() => {
    const el = signRef.current
    const from = signTop.current
    signTop.current = null
    if (reading || from == null || !el || reduceMotion()) return
    const dy = from - el.getBoundingClientRect().top
    if (Math.abs(dy) > 1) el.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: DOCK_MS, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' })
  }, [reading])

  useEffect(() => {
    if (phase !== 'asking' || reading) return
    // Focus once the box has risen, so the phone keyboard doesn't open mid-slide.
    const f = setTimeout(() => inputRef.current?.focus({ preventScroll: true }), reduceMotion() ? 0 : DOCK_MS)
    const t = setInterval(() => {
      const l = Math.max(0, (deadline.current - performance.now()) / 1000)
      setLeft(l)
      const sec = Math.ceil(l)
      if (sec !== lastSecond.current) {
        lastSecond.current = sec
        if (sec > 0 && sec <= 5) sfx.tick(sec <= 3)
      }
      if (l <= 0) finish({ t: 0, s: 0, n: null, input: '' })
    }, 100)
    return () => { clearTimeout(f); clearInterval(t) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, reading])

  const triedRef = useRef(new Set())
  const log = (kind, extra = {}) => logAnswer({ day: logDay, mode, promptId: ids[idx], kind, ...extra })

  function finish(r) {
    log(r.n ? 'hit' : 'miss', r.n ? { answer: r.n, tier: r.t, score: r.s } : {})
    triedRef.current = new Set()
    setLast(r)
    onProgress([...results, r])
    const from = total(results)
    onScore(from + r.s)
    // The climb: the day's total climbs building by building (World draws it), then the result
    // card. A miss just shakes. Tap skips.
    // Plays even with reduce-motion on (see climbScene draw): it is the answer's feedback, not decoration.
    const dur = rideTime(altOf(mode, from), altOf(mode, from + r.s))
    onRide({ id: Date.now(), s: r.s, from: altOf(mode, from), to: altOf(mode, from + r.s) })
    if (!dur) {
      sfx.hit(r.s)
      setPhase(r.s ? 'reveal' : 'climb')
      if (!r.s) climbRef.current = { timers: [setTimeout(showReveal, 1100)], arrived: true }
      return
    }
    sfx.climb(dur, true)
    climbRef.current = {
      arrived: false,
      timers: [
        setTimeout(arrive, dur * 1000),
        setTimeout(showReveal, (dur + 0.9) * 1000),
      ],
    }
    setPhase('climb')
    function arrive() {
      climbRef.current.arrived = true
      sfx.hit(r.s)
    }
  }

  function showReveal() {
    const c = climbRef.current
    c.timers.forEach(clearTimeout)
    c.timers = []
    onRide(null)
    setPhase('reveal')
  }

  // Tap / key anywhere skips the ride (the arrival sound still plays once).
  useEffect(() => {
    if (phase !== 'climb') return
    const skip = (e) => {
      if (e.type === 'keydown' && e.repeat) return
      if (!climbRef.current.arrived) { climbRef.current.arrived = true; sfx.hit(last?.s || 0) }
      showReveal()
    }
    const t = setTimeout(() => {
      window.addEventListener('pointerdown', skip)
      window.addEventListener('keydown', skip)
    }, 250) // the Enter that submitted the answer must not skip straight away
    return () => { clearTimeout(t); window.removeEventListener('pointerdown', skip); window.removeEventListener('keydown', skip) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase])
  useEffect(() => () => { climbRef.current.timers.forEach(clearTimeout); onRide(null) }, [onRide])

  function submit(e) {
    e.preventDefault()
    if (phase !== 'asking' || reading || !input.trim()) return
    const a = findAnswer(input, indexRef.current)
    setDecoy(null)
    if (a?.x) {
      // a decoy: a popular wrong answer. Same as wrong (no points, keep going), but say why.
      const guess = input.trim().toLowerCase()
      if (!triedRef.current.has(guess)) {
        triedRef.current.add(guess)
        log('wrong', { answer: guess })
      }
      setWrong(null)
      setSuggest(null)
      setDecoy({ input: input.trim(), n: a.n, f: a.f })
      sfx.wrong()
      shakePlate()
      return
    }
    if (!a) {
      const guess = input.trim().toLowerCase()
      if (!triedRef.current.has(guess)) {
        triedRef.current.add(guess)
        log('wrong', { answer: guess })
      }
      setWrong(input.trim())
      const near = suggestedRef.current ? null : suggestAnswer(input, indexRef.current)
      if (near) {
        suggestedRef.current = true
        sfx.hint()
      } else sfx.wrong()
      setSuggest(near)
      shakePlate()
      return
    }
    finish({ t: a.t, s: M.score(a.t), n: a.n, e: a.e, f: a.f, input: input.trim() })
  }

  function takeSuggestion() {
    if (phase !== 'asking' || reading || !suggest) return
    const a = suggest
    setSuggest(null)
    finish({ t: a.t, s: M.score(a.t), n: a.n, e: a.e, f: a.f, input: input.trim() })
  }

  function shakePlate() {
    const el = plateRef.current
    if (!el || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    el.animate(
      [{ transform: 'translateX(0)' }, { transform: 'translateX(-10px) rotate(-1deg)' }, { transform: 'translateX(9px) rotate(1deg)' },
        { transform: 'translateX(-6px)' }, { transform: 'translateX(4px)' }, { transform: 'translateX(0)' }],
      { duration: 360, easing: 'cubic-bezier(.3,.7,.4,1)' },
    )
  }

  function type(v) {
    if (v.length > input.length) sfx.key(v.length)
    else if (v.length < input.length) sfx.del()
    if (wrong) setWrong(null)
    setInput(v)
  }

  // Keep the drawn letters scrolled with the real (transparent) input.
  const syncScroll = () => { if (textRef.current && inputRef.current) textRef.current.scrollLeft = inputRef.current.scrollLeft }
  useLayoutEffect(syncScroll, [input])

  function next() {
    sfx.tap()
    const r = [...results, last]
    setPhase('loading')
    if (r.length >= ids.length) onDone(r)
    else setResults(r)
  }

  const shownIdx = Math.min(idx, ids.length - 1)
  const landed = (phase === 'climb' || phase === 'reveal') && last ? last.s : 0
  const sum = total(results) + landed
  const [where, level] = placeParts(altOf(mode, sum))
  const ready = prompt && phase !== 'loading'

  return (
    <section className="play">
      <div className="hud">
        <div className="hud-box">
          <span className="hud-k">{where}</span>
          <span className="hud-v">{level}</span>
        </div>
        <div className="hud-mid" aria-label={`Soalan ${shownIdx + 1} daripada ${ids.length}`}>
          <div className="progress">
            {ids.map((_, i) => {
              const r = i < idx ? results[i] : i === idx && (phase === 'reveal' || phase === 'climb') ? last : null
              return <span key={i} className={`pip ${r ? M.tiers[r.s].cls : ''} ${i === idx ? 'now' : ''}`} />
            })}
          </div>
          <span className="hud-q">Soalan {shownIdx + 1} / {ids.length}</span>
        </div>
        <div className="hud-box right">
          <span className="hud-k">Markah</span>
          <span className="hud-v score" key={sum}>{sum}</span>
        </div>
      </div>

      {/* Stays mounted for the whole game: one ad per game, never refreshed per question. */}
      <Ad slot={AD_SLOTS.play} kind="play" />

      {!ready && <div className="stage"><p className="note panel">Sedang Fikirkan Soalan…</p></div>}

      {ready && phase === 'climb' && last && <Climb mode={mode} r={last} from={total(results)} />}

      {ready && phase === 'asking' && (
        <>
          <div className={`stage ${reading ? 'reading' : ''}`} style={{ '--read': `${READ_SECONDS}s` }}>
            <div className="sign q-sign" key={idx} ref={signRef}>
              {CAT_LABEL[prompt.cat] && <span className="sign-cat">{CAT_LABEL[prompt.cat]}</span>}
              <h2>{prompt.q}</h2>
              <div className="sign-sub goal">
                <SignArrow dir={M.dir} size={13} />
                {mode === 'naik' ? 'Cari jawapan paling jarang' : 'Cari jawapan paling awam'}
              </div>
            </div>
            {reading ? null : decoy ? (
              <p className="wrong show decoy" aria-live="polite">
                <b>“{decoy.input}” tak dikira.</b> <span>{decoy.f}</span>
              </p>
            ) : suggest ? (
              <div className="suggest" aria-live="polite">
                <span>Hampir tepat. Adakah maksud Anda</span>
                <button type="button" className="suggest-btn" onClick={takeSuggestion}>{suggest.n}</button>
              </div>
            ) : (
              <p className={`wrong ${wrong ? 'show' : ''}`} aria-live="polite">
                {wrong ? <>“{wrong}” tiada dalam senarai. Cuba jawapan lain.</> : '\u00a0'}
              </p>
            )}
          </div>
          {!reading && <div className="dock dock-in">
            <div className={`timer ${left <= 8 ? 'low' : ''}`}>
              <div className="bar" style={{ transform: `scaleX(${left / SECONDS})` }} />
              <span>{Math.ceil(left)}</span>
            </div>
            <form onSubmit={submit} className="answer">
              <div ref={plateRef} className={`plate ${wrong ? 'is-wrong' : ''}`} onClick={() => inputRef.current?.focus()}>
                <div ref={textRef} className="plate-text" aria-hidden="true">
                  {input
                    ? [...input].map((ch, i) => <span key={i} className="ch">{ch === ' ' ? '\u00a0' : ch}</span>)
                    : <span className="ph">Taip jawapan Anda</span>}
                </div>
                <input
                  ref={inputRef}
                  aria-label="Jawapan"
                  value={input}
                  onChange={(e) => type(e.target.value)}
                  onScroll={syncScroll}
                  onSelect={syncScroll}
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="off"
                  spellCheck="false"
                  enterKeyHint="send"
                />
              </div>
              <button className="btn primary" type="submit">Hantar</button>
            </form>
          </div>}
        </>
      )}

      {ready && phase === 'reveal' && last && (
        <>
          <div className="stage">
            <Reveal mode={mode} prompt={prompt} r={last} sum={sum} />
          </div>
          <div className="dock">
            <button ref={nextRef} className="btn primary" onClick={next}>{idx === ids.length - 1 ? 'Lihat keputusan' : 'Seterusnya'}</button>
          </div>
        </>
      )}
    </section>
  )
}

// Shown over the city while the climber climbs: points count up, then where the day's total got to.
function Climb({ mode, r, from }) {
  const M = MODES[mode]
  const tier = M.tiers[r.s]
  const dur = rideTime(altOf(mode, from), altOf(mode, from + r.s))
  const [n, setN] = useState(0)
  const [there, setThere] = useState(!dur)
  useEffect(() => {
    if (!dur) { setN(r.s); return }
    let raf
    const t0 = performance.now()
    const tick = (now) => {
      const p = Math.min(1, Math.max(0, (now - t0) / (dur * 1000)))
      setN(Math.round(r.s * p))
      if (p < 1) raf = requestAnimationFrame(tick)
      else setThere(true)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [dur, r.s])
  return (
    <section className={`climb ${r.s ? '' : 'missed'}`} aria-live="polite">
      <div className={`climb-badge ${tier.cls} ${there && r.s ? 'landed' : ''}`}>
        <span className="pts">+{n}</span>
        <span className="tname">{tier.name}</span>
      </div>
      <div className="climb-ans">{r.n || 'Masa tamat'}</div>
      <div className={`climb-where ${there ? 'show' : ''}`}>
        <SignArrow dir={M.dir} size={14} />
        <span>{placeAt(altOf(mode, from + r.s))}</span>
      </div>
      <p className="climb-skip">Tekan untuk skip</p>
    </section>
  )
}

// Full-screen verdict for one answer: tier, the answer, points and where the total got to.
function Reveal({ mode, prompt, r, sum }) {
  const M = MODES[mode]
  const tier = M.tiers[r.s]
  // Naik never names the question's one Satu dalam Sejuta here (it stays hidden until someone finds
  // it, see lib/sejuta.js): it names Genius answers from the less rare end, away from the next picks.
  const best = mode === 'naik'
    ? prompt.answers.filter((a) => a.t === 85 && a.n !== r.n).slice(0, 3)
    : prompt.answers.filter((a) => M.score(a.t) === 100 && a.n !== r.n).slice(0, 3)
  return (
    <div className={`reveal ${r.s ? '' : 'missed'}`} aria-live="polite">
      <div className={`verdict ${tier.cls} ${r.s >= 100 ? 'best' : ''}`}>{tier.name}</div>
      <div className="reveal-ans">{r.n ? `“${r.n}”` : 'Masa tamat'}</div>
      <div className="reveal-pts">
        <span className="pts">+{r.s} mata</span>
        <span className="dot" aria-hidden="true">·</span>
        <SignArrow dir={M.dir} size={14} className="lift-arrow" />
        <span>{placeAt(altOf(mode, sum))}</span>
      </div>
      {r.n && (r.f || r.e) && (
        <div className="fact">
          <span className="fact-tag">Tahukah Anda</span>
          {r.e ? <p>Ada dalam peribahasa: <i>“{r.e}”</i></p> : <p>{r.f}</p>}
        </div>
      )}
      <p className="reveal-note">
        {best.length > 0 && <>{mode === 'naik' ? 'Antara paling jarang' : 'Antara paling awam'}: <b>{best.map((a) => a.n).join(', ')}</b><br /></>}
        {prompt.answers.length} jawapan sah. Senarai penuh di hujung permainan{ACTIVE_MODES.length > 1 ? ', lepas kedua-dua mod habis' : ''}.
      </p>
      <FeedbackBox
        key={prompt.id}
        kind="answer"
        promptId={prompt.id}
        cta="Jawapan anda tiada? Tulis dan admin kami akan semak!"
        title="Jawapan yang patut diterima"
        placeholder="Taip jawapan anda"
      />
    </div>
  )
}

function Result({ mode, day, ids, results, archive, lockedBy = null, onHome, onArchive }) {
  const M = MODES[mode]
  const sum = total(results)
  const [prompts, setPrompts] = useState({})
  const [copied, setCopied] = useState(false)
  const [open, setOpen] = useState(null) // prompt id whose full answer list is showing
  useEffect(() => {
    Promise.all(ids.map((id) => loadPrompt(id).catch(() => null)))
      .then((ps) => setPrompts(Object.fromEntries(ps.filter(Boolean).map((p) => [p.id, p]))))
  }, [ids])
  const [rank, setRank] = useState(null) // {rank, n} from the Spread panel, once it loads
  // The other mode, if it's finished today too, goes in the same share.
  const otherMode = ACTIVE_MODES.find((m) => m !== mode)
  const otherSave = !archive && otherMode ? loadDay(otherMode, day) : null
  const other = otherSave && isDone(otherSave) ? { mode: otherMode, results: otherSave.results } : null
  // Rank goes in the share only from the top half: "#28 daripada 41" makes people not share.
  const shareOpts = { rank: rank && rank.rank <= Math.ceil(rank.n / 2) ? rank : null, other }
  const waText = shareText(mode, day, results, { ...shareOpts, channel: 'wa' })
  const shown = useCountUp(sum)

  async function share() {
    const text = shareText(mode, day, results, { ...shareOpts, channel: 'sh' })
    if (navigator.share) {
      try {
        await navigator.share({ text })
        logShare('sh', day, mode)
        return
      } catch (e) {
        if (e?.name === 'AbortError') return // closed the share sheet
      }
    }
    try {
      await navigator.clipboard.writeText(text)
      logShare('copy', day, mode)
      setCopied(true)
    } catch { /* no clipboard */ }
  }

  return (
    <section className="result">
      <div className="sign big">
        <span className="shield">{archive ? `Arkib · ${dateOf(day)}` : dateOf(day)}</span>
        <div className="total">{shown}<small>/{MAX}</small></div>
        <h1>{M.band(sum)}</h1>
        <div className="sign-sub">{M.reach(sum)}</div>
        <div className="squares" aria-hidden="true">
          {results.map((r, i) => <span key={i} className={`sq ${M.tiers[r?.s || 0].cls}`} style={{ animationDelay: `${0.9 + i * 0.07}s` }} />)}
        </div>
      </div>

      <div className="actions">
      {!archive && (
        <>
          <p className="share-h">Cabar kawan anda. Siapa dapat lebih tinggi?</p>
          <a className="btn wa" href={`https://wa.me/?text=${encodeURIComponent(waText)}`} target="_blank" rel="noreferrer"
            onClick={() => logShare('wa', day, mode)}>Kongsi ke WhatsApp</a>
          <button className="btn with-icon" onClick={share}><Share size={18} />{copied ? 'Telah disalin' : 'Kongsi atau salin'}</button>
        </>
      )}
      {!archive && <Spread mode={mode} day={day} score={sum} onRank={setRank} />}
      {archive
        ? <p className="note">Main arkib: markah tak disimpan dan tak masuk ranking.</p>
        : <p className="note"><Countdown /></p>}
      <button className="btn" onClick={() => { sfx.tap(); onArchive() }}>{archive ? 'Main hari lain' : 'Main arkib · soalan hari lepas'}</button>
      <button className="btn ghost" onClick={onHome}>Kembali</button>
      </div>

      <Ad slot={AD_SLOTS.result} kind="result" />

      <div className="catch">
        <h2 className="catch-h">Semua jawapan <span>{lockedBy
          ? `Senarai penuh dibuka lepas anda habis ${MODES[lockedBy].name} hari ini`
          : 'Klik soalan untuk senarai penuh'}</span></h2>
        <ul className="recap">
          {ids.map((id, i) => {
            const r = results[i] || { s: 0 }
            const p = prompts[id]
            const isOpen = open === id
            return (
              <li key={id} className={isOpen ? 'open' : ''}>
                <button className="recap-row" aria-expanded={lockedBy ? undefined : isOpen} disabled={!p || !!lockedBy} onClick={() => { sfx.tap(); setOpen(isOpen ? null : id) }}>
                  <span className={`chip ${M.tiers[r.s].cls}`}>{r.s}</span>
                  <span className="recap-txt">
                    <span className="rq">{p?.q || '…'}</span>
                    <span className="ra">{r.n || 'Tak Sempat'}</span>
                  </span>
                  {!lockedBy && <span className="recap-more" aria-hidden="true">{isOpen ? '−' : '+'}</span>}
                </button>
                {isOpen && p && !lockedBy && <AnswerList mode={mode} prompt={p} mine={r.n} />}
              </li>
            )
          })}
        </ul>
      </div>
    </section>
  )
}

// Where today's players landed in this mode, and where you are among them. Daily sets only (random
// sets aren't logged). Asked a moment after the result shows, so your own last answer is counted.
const SPREAD_MIN = 3 // fewer finished players than this: no graph, it would say nothing
const rankOf = (d) => ({ rank: d.above + 1, n: Math.max(d.players, d.above + d.below + 1) }) // you, even if your logs haven't landed
function Spread({ mode, day, score, wait = 1200, label = null, onRank = null }) {
  const [d, setD] = useState(null)
  useEffect(() => {
    let live = true
    const t = setTimeout(() => scoreSpread(day, mode, score).then((x) => {
      if (!live) return
      setD(x)
      if (onRank && x && x.players >= SPREAD_MIN) onRank(rankOf(x))
    }), wait)
    return () => { live = false; clearTimeout(t) }
  }, [day, mode, score, wait, onRank])
  if (!d || d.players < SPREAD_MIN) return null
  const { n, rank } = rankOf(d)
  const beat = Math.round((d.below / Math.max(n - 1, 1)) * 100)
  const mine = Math.min(Math.floor(score / 50), 13)
  // your own logs may not have landed yet: count you in your bar so it never reads empty
  const buckets = d.buckets.map((c, i) => (i === mine && n > d.players ? c + 1 : c))
  const top = Math.max(...buckets, 1)
  return (
    <section className="spread panel" aria-labelledby="spread-h">
      <h2 id="spread-h" className="spread-h">
        <span>{label && `${label} · `}#{rank} daripada {n} pemain</span>
        <small>{beat > 0 ? `Lebih baik daripada ${beat}% pemain hari ini` : 'Pemain hari ini'}</small>
      </h2>
      <div className="spread-bars" role="img"
        aria-label={`Taburan markah ${n} pemain hari ini. Anda ${score} mata, kedudukan ${rank}.`}>
        {buckets.map((c, i) => (
          <span key={i} className={`spread-bar ${i === mine ? 'you' : ''}`} style={{ '--h': `${(c / top) * 100}%` }}>
            {i === mine && <em>Anda</em>}
          </span>
        ))}
      </div>
      <div className="spread-axis" aria-hidden="true"><span>0</span><span>350</span><span>{MAX}</span></div>
    </section>
  )
}

// Every valid answer for one prompt, rarest first: tier filter, search, yours pinned on top.
const PAGE = 60
function AnswerList({ mode, prompt, mine }) {
  const M = MODES[mode]
  const [tier, setTier] = useState('all') // 'all' or a score
  const [q, setQ] = useState('')
  const [limit, setLimit] = useState(PAGE)
  const [openFact, setOpenFact] = useState(null)
  const rows = useMemo(() => [...prompt.answers]
    .map((a) => ({ ...a, s: M.score(a.t), key: [norm(a.n), ...(a.k || [])].join('|') }))
    .sort((a, b) => b.s - a.s || a.n.localeCompare(b.n, 'ms')), [prompt, M])
  const counts = useMemo(() => rows.reduce((c, a) => ({ ...c, [a.s]: (c[a.s] || 0) + 1 }), {}), [rows])
  const you = mine ? rows.find((a) => a.n === mine) : null
  const nq = norm(q)
  const list = rows.filter((a) => a !== you && (tier === 'all' || a.s === tier) && (!nq || a.key.includes(nq)))
  const pick = (t) => { setTier(t); setLimit(PAGE) }

  const row = (a, isYou = false) => {
    const t = M.tiers[a.s]
    const hasFact = !!(a.f || a.e)
    const showFact = isYou || openFact === a.n
    return (
      <li key={a.n} className={isYou ? 'you' : ''}>
        <button className="al-row" disabled={!hasFact || isYou} aria-expanded={hasFact && !isYou ? showFact : undefined}
          onClick={() => setOpenFact(showFact ? null : a.n)}>
          <span className={`sq ${t.cls}`} aria-hidden="true" />
          <span className="al-n">{a.n}{isYou && <em>Anda</em>}</span>
          <span className={`al-s t-${t.cls}`}>+{a.s}</span>
        </button>
        {hasFact && showFact && <p className="al-fact">{a.e ? <>Ada dalam peribahasa: <i>“{a.e}”</i></> : a.f}</p>}
      </li>
    )
  }

  return (
    <div className="al">
      <div className="al-chips" role="group" aria-label="Tapis ikut tahap">
        <button className={tier === 'all' ? 'on' : ''} onClick={() => pick('all')}>Semua <b>{rows.length}</b></button>
        {[100, 85, 60, 30, 10].filter((s) => counts[s]).map((s) => (
          <button key={s} className={`${tier === s ? 'on' : ''} t-${M.tiers[s].cls}`} onClick={() => pick(s)}>
            {M.tiers[s].name} <b>{counts[s]}</b>
          </button>
        ))}
      </div>
      <input className="al-search" type="search" placeholder="Cari jawapan…" value={q}
        onChange={(e) => { setQ(e.target.value); setLimit(PAGE) }} aria-label="Cari jawapan" />
      <ul className="al-list">
        {you && row(you, true)}
        {list.slice(0, limit).map((a) => row(a))}
      </ul>
      {list.length === 0 && <p className="al-empty">Tiada jawapan sepadan.</p>}
      {list.length > limit && (
        <button className="btn small" onClick={() => setLimit((l) => l + PAGE * 2)}>
          Tunjuk lagi · {list.length - limit} lagi
        </button>
      )}
    </div>
  )
}

// Result total ticks up from 0 with a counter click, then settles. Skipped for reduced motion.
function useCountUp(target, ms = 900) {
  const reduce = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches
  const [v, setV] = useState(reduce ? target : 0)
  useEffect(() => {
    if (reduce || !target) { setV(target); return }
    const t0 = performance.now()
    let raf, last = -1
    const step = (t) => {
      const p = Math.max(0, Math.min(1, (t - t0) / ms)) // a frame stamped before t0 would count below 0
      const n = Math.round(target * (1 - Math.pow(1 - p, 3)))
      setV(n)
      const bucket = Math.floor(n / 25)
      if (bucket !== last) { last = bucket; sfx.count() }
      if (p < 1) raf = requestAnimationFrame(step)
      else sfx.hit(target >= 450 ? 100 : target >= 300 ? 85 : 30)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [target, ms, reduce])
  return v
}
