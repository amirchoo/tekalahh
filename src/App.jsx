import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import World, { CAMERA } from './World'
import { rideTime } from './climbScene'
import { SignArrow, Sound, Share } from './Icons'
import { CAT_LABEL } from './lib/categories'
import { isMuted, onMuteChange, setMuted, sfx } from './lib/sfx'
import { buildIndex, findAnswer, suggestAnswer } from './lib/match'
import { logAnswer } from './lib/log'
import {
  ACTIVE_MODES, MAX, MODES, PER_DAY, SECONDS, isDone, loadDay, loadStats, msToNextDay, planOf, promptsForDay,
  markSeen, placeAt, practicePrompts, recordFinish, saveDay, shareText, todayNumber, total,
} from './lib/game'

const cache = new Map()
function loadPrompt(id) {
  if (!cache.has(id)) {
    cache.set(id, fetch(`/data/p/${id}.json`).then((r) => {
      if (!r.ok) throw new Error(`prompt ${id}: ${r.status}`)
      return r.json()
    }))
  }
  return cache.get(id)
}

export default function App() {
  const [index, setIndex] = useState(null)
  const [error, setError] = useState(null)
  const [screen, setScreen] = useState('home') // home | play | practice | result
  const [mode, setMode] = useState('naik')
  const [practice, setPractice] = useState(null) // { ids, results }
  const [live, setLive] = useState(0) // running score, drives the camera
  const [ride, setRide] = useState(null) // lift ride after an answer (World draws it)
  const [asking, setAsking] = useState(false) // a question is open: the header shows Keluar
  const [dayIds, setDayIds] = useState([]) // locked when a daily mode is opened
  const day = todayNumber()
  const [saved, setSaved] = useState(() => ({ naik: loadDay('naik', day), turun: loadDay('turun', day) }))

  useEffect(() => {
    fetch('/data/index.json')
      .then((r) => r.json())
      .then(setIndex)
      .catch(() => setError('Soalan tidak dapat dimuatkan. Sila muat semula halaman.'))
  }, [])

  const ids = useMemo(() => (index ? index.prompts.map((p) => p.id) : []), [index])
  const plan = useMemo(() => planOf(index), [index])

  const startPractice = (m) => {
    setMode(m)
    // not today's daily questions, and not anything already played on this device
    const today = ACTIVE_MODES.flatMap((x) => saved[x]?.ids?.length ? saved[x].ids : promptsForDay(plan, day, x))
    const set = practicePrompts(plan, today)
    markSeen(set)
    setPractice({ ids: set, results: null })
    setLive(0)
    setScreen('practice')
  }
  const openMode = (m) => {
    setMode(m)
    const s = saved[m]
    const todays = s?.ids?.length ? s.ids : promptsForDay(plan, day, m)
    markSeen(todays)
    setDayIds(todays)
    setLive(s ? total(s.results) : 0)
    setScreen(isDone(s) ? 'result' : 'play')
  }
  const goHome = () => { setPractice(null); setScreen('home') }

  const camera = screen === 'home' ? CAMERA.home : CAMERA[mode](live / MAX)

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
  } else if (screen === 'practice') {
    body = (
      <Play
        key={`practice-${practice.ids.join()}`}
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
    body = (
      <Result
        mode={mode}
        day={day}
        ids={isPractice ? practice.ids : saved[mode].ids}
        results={isPractice ? practice.results : saved[mode].results}
        practice={isPractice}
        onHome={goHome}
        onPractice={() => startPractice(mode)}
      />
    )
  } else {
    body = <Home day={day} saved={saved} promptCount={ids.length} onOpen={openMode} />
  }

  const playing = screen === 'play' || screen === 'practice'
  const quit = () => {
    if (!window.confirm('Keluar? Soalan ini akan dikira terlepas.')) return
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
      <World target={camera} alt={screen !== 'home' && MODES[mode].dir === 'up' ? live : null} ride={playing ? ride : null} />
      <div className={`shell ${playing ? 'on-road' : ''} ${playing && ride ? 'climbing' : ''}`}>
        <header className="top">
          <div className="brand">
            {playing ? <span className="logo">Tekalahh</span> : <button className="logo" onClick={goHome}>Tekalahh</button>}
            <span className="brand-tag">Trivia harian Malaysia</span>
          </div>
          <div className="top-right">
            {playing && asking && <button className="quit" onClick={quit}>Keluar</button>}
            {screen !== 'home' && ACTIVE_MODES.length > 1 && (
              <span className={`route ${mode}`}><SignArrow dir={MODES[mode].dir} size={14} />{MODES[mode].name}</span>
            )}
            <MuteButton />
          </div>
        </header>
        <main>{body}</main>
        {!playing && <footer className="foot">Jawapan daripada Wikipedia (CC BY-SA) dan sumber lain yang dipercayai. Versi awal.</footer>}
      </div>
    </>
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

function Home({ day, saved, promptCount, onOpen }) {
  return (
    <section className="home">
      <div className="sign big home-sign">
        <span className="shield">Hari {day}</span>
        <h1>Tekalahh</h1>
        <div className="sign-sub">Trivia harian Malaysia</div>
        <div className="sign-rule" />
        <div className="sign-facts"><span>{PER_DAY} soalan</span><span>{SECONDS} saat setiap satu</span></div>
      </div>

      <div className="home-side">
      {ACTIVE_MODES.map((m) => {
        const M = MODES[m]
        const s = saved[m]
        const done = isDone(s)
        const started = !!s && s.results.length > 0 && !done
        const stats = loadStats(m)
        return (
          <button key={m} className={`mode-card ${m}`} onClick={() => { sfx.tap(); onOpen(m) }}>
            <span className="mode-arrow"><SignArrow dir={M.dir} size={34} /></span>
            <span className="mode-body">
              <span className="mode-name">Main</span>
              <span className="mode-tag">{M.tagline}</span>
              <span className="mode-goal">{M.goal}</span>
              <span className="mode-meta">
                <span className="mode-cta">{done ? `Selesai  ${total(s.results)}/${MAX}` : started ? 'Sambung' : 'Mula'}</span>
                {stats.streak > 0 && <span className="streak">{stats.streak} hari berturut-turut</span>}
              </span>
            </span>
          </button>
        )
      })}

      {ACTIVE_MODES.every((m) => isDone(saved[m])) && <Countdown />}
      <p className="note">{promptCount} topik · set baharu setiap hari pada pukul 12 tengah malam</p>
      </div>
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
  return <p className="note panel">Set baharu dalam {pad(h)}:{pad(m)}:{pad(s)}</p>
}

function Play({ mode, ids, initial, onScore, onProgress, onDone, onAsking, onRide, logDay = null }) {
  const M = MODES[mode]
  const [results, setResults] = useState(initial) // finished prompts only
  const idx = results.length
  const [prompt, setPrompt] = useState(null)
  const [phase, setPhase] = useState('loading') // loading | asking | climb | reveal
  const climbRef = useRef({ timers: [], arrived: true })
  const [last, setLast] = useState(null)
  const [left, setLeft] = useState(SECONDS)
  const [input, setInput] = useState('')
  const [wrong, setWrong] = useState(null) // last rejected guess
  const [suggest, setSuggest] = useState(null) // near-miss answer offered as a button
  const suggestedRef = useRef(false) // one suggestion per question
  const deadline = useRef(0)
  const inputRef = useRef(null)
  const textRef = useRef(null)
  const plateRef = useRef(null)
  const indexRef = useRef(null)
  const lastSecond = useRef(SECONDS)

  useEffect(() => { ids.forEach((id) => loadPrompt(id).catch(() => {})) }, [ids])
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
      setSuggest(null)
      suggestedRef.current = false
      setLeft(SECONDS)
      lastSecond.current = SECONDS
      onProgress([...results, { pending: true }])
      deadline.current = performance.now() + SECONDS * 1000
      setPhase('asking')
    })
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idx, ids.join()])

  useEffect(() => {
    if (phase !== 'asking') return
    inputRef.current?.focus()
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
    return () => clearInterval(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase])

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
    const up = M.dir === 'up'
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
    const dur = up ? rideTime(from, from + r.s) : 0
    if (up && !reduce) onRide({ id: Date.now(), s: r.s, from, to: from + r.s })
    if (!dur || reduce) {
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
    if (phase !== 'asking' || !input.trim()) return
    const a = findAnswer(input, indexRef.current)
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
    if (phase !== 'asking' || !suggest) return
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

  if (!prompt || phase === 'loading') return <p className="note panel">Memuatkan soalan…</p>
  if (phase === 'climb' && last) return <Climb mode={mode} r={last} from={total(results)} />

  return (
    <section className="play">
      <div className="q-col">
      <div className="progress" aria-label={`Soalan ${idx + 1} daripada ${ids.length}`}>
        {ids.map((_, i) => {
          const r = i < idx ? results[i] : i === idx && phase === 'reveal' ? last : null
          return <span key={i} className={`pip ${r ? M.tiers[r.s].cls : ''} ${i === idx ? 'now' : ''}`} />
        })}
      </div>

      <div className="sign" key={idx}>
        <span className="shield">{idx + 1}/{ids.length}</span>
        {CAT_LABEL[prompt.cat] && <span className="sign-cat">{CAT_LABEL[prompt.cat]}</span>}
        <h2>{prompt.q}</h2>
        <div className="sign-sub goal">
          <SignArrow dir={M.dir} size={13} />
          {mode === 'naik' ? 'Cari jawapan paling jarang' : 'Cari jawapan paling lazim'}
        </div>
      </div>
      </div>

      <div className="a-col">

      {phase === 'asking' && (
        <>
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
                autoFocus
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
          {suggest ? (
            <div className="suggest" aria-live="polite">
              <span>Hampir tepat. Adakah maksud Anda</span>
              <button type="button" className="suggest-btn" onClick={takeSuggestion}>{suggest.n}</button>
            </div>
          ) : (
            <p className={`wrong ${wrong ? 'show' : ''}`} aria-live="polite">
              {wrong ? <>“{wrong}” tiada dalam senarai. Cuba jawapan lain.</> : '\u00a0'}
            </p>
          )}
        </>
      )}

      {phase === 'reveal' && last && (
        <Reveal mode={mode} prompt={prompt} r={last} sum={total(results) + last.s} onNext={next} lastOne={idx === ids.length - 1} />
      )}

      </div>
    </section>
  )
}

// Shown over the city while the climber climbs: points count up, then where the day's total got to.
function Climb({ mode, r, from }) {
  const M = MODES[mode]
  const tier = M.tiers[r.s]
  const dur = M.dir === 'up' ? rideTime(from, from + r.s) : 0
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
        <span>{M.dir === 'up' ? placeAt(from + r.s) : tier.where}</span>
      </div>
      <p className="climb-skip">Ketik untuk langkau</p>
    </section>
  )
}

function Reveal({ mode, prompt, r, sum, onNext, lastOne }) {
  const M = MODES[mode]
  const tier = M.tiers[r.s]
  const common = prompt.answers.filter((a) => a.t === 10).slice(0, 3)
  const rare = prompt.answers.filter((a) => a.t === 100)
  const best = mode === 'naik' ? rare : common
  const worst = mode === 'naik' ? common : rare
  const btn = useRef(null)
  useEffect(() => { btn.current?.focus() }, [])
  return (
    <div className="reveal">
      <div className={`verdict ${tier.cls} ${r.s >= 100 ? 'top' : ''}`}>
        <span className="pts">+{r.s}</span>
        <div>
          <div className="tname">{tier.name}</div>
          <div className="yours">{r.n || 'Masa tamat'}</div>
        </div>
      </div>
      {r.n && (r.f || r.e) && (
        <div className="fact">
          <span className="fact-tag">Tahukah Anda</span>
          {r.e ? <p>Ada dalam peribahasa: <i>“{r.e}”</i></p> : <p>{r.f}</p>}
        </div>
      )}
      <div className="lift">
        <SignArrow dir={M.dir} size={16} className="lift-arrow" />
        <span>{M.dir === 'up' ? placeAt(sum) : tier.where}</span>
      </div>
      <div className="lists">
        <div>
          <h3>{mode === 'naik' ? 'Paling jarang · 100' : 'Paling ramai · 100'}</h3>
          <ul>{best.map((a) => <li key={a.n}>{a.n}</li>)}</ul>
        </div>
        <div>
          <h3>{mode === 'naik' ? 'Paling lazim · 10' : 'Paling luar biasa · 10'}</h3>
          <ul>{worst.map((a) => <li key={a.n}>{a.n}</li>)}</ul>
        </div>
      </div>
      <p className="note panel">{prompt.answers.length} jawapan sah dalam senarai.</p>
      <button ref={btn} className="btn primary" onClick={onNext}>{lastOne ? 'Lihat keputusan' : 'Seterusnya'}</button>
    </div>
  )
}

function Result({ mode, day, ids, results, practice, onHome, onPractice }) {
  const M = MODES[mode]
  const sum = total(results)
  const [prompts, setPrompts] = useState({})
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    Promise.all(ids.map((id) => loadPrompt(id).catch(() => null)))
      .then((ps) => setPrompts(Object.fromEntries(ps.filter(Boolean).map((p) => [p.id, p]))))
  }, [ids])
  const text = shareText(mode, day, results)
  const shown = useCountUp(sum)

  async function share() {
    if (navigator.share) {
      try { await navigator.share({ text }); return } catch { /* cancelled */ }
    }
    await navigator.clipboard.writeText(text)
    setCopied(true)
  }

  return (
    <section className="result">
      <div className="sign big">
        <span className="shield">{practice ? 'Latihan' : `Hari ${day}`}</span>
        <div className="total">{shown}<small>/{MAX}</small></div>
        <h1>{M.band(sum)}</h1>
        <div className="sign-sub">{M.reach(sum)}</div>
        <div className="squares" aria-hidden="true">
          {results.map((r, i) => <span key={i} className={`sq ${M.tiers[r?.s || 0].cls}`} style={{ animationDelay: `${0.9 + i * 0.07}s` }} />)}
        </div>
      </div>

      <ul className="recap">
        {ids.map((id, i) => {
          const r = results[i] || { s: 0 }
          return (
            <li key={id}>
              <span className={`chip ${M.tiers[r.s].cls}`}>{r.s}</span>
              <div>
                <div className="rq">{prompts[id]?.q || '…'}</div>
                <div className="ra">{r.n || 'Terlepas'}</div>
              </div>
            </li>
          )
        })}
      </ul>

      <div className="actions">
      {!practice && (
        <>
          <a className="btn wa" href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer">Kongsi ke WhatsApp</a>
          <button className="btn with-icon" onClick={share}><Share size={18} />{copied ? 'Telah disalin' : 'Kongsi atau salin'}</button>
        </>
      )}
      <button className="btn" onClick={() => { sfx.tap(); onPractice() }}>Main latihan{ACTIVE_MODES.length > 1 ? ` ${M.name}` : ''}</button>
      <button className="btn ghost" onClick={onHome}>Kembali</button>
      </div>
    </section>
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
      const p = Math.min(1, (t - t0) / ms)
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
