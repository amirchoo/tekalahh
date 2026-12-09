import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import World, { CAMERA } from './World'
import { SignArrow, Sound, Share } from './Icons'
import { CAT_LABEL } from './lib/categories'
import { isMuted, onMuteChange, setMuted, sfx } from './lib/sfx'
import { buildIndex, findAnswer, suggestAnswer } from './lib/match'
import { logAnswer } from './lib/log'
import {
  ACTIVE_MODES, MAX, MODES, PER_DAY, SECONDS, isDone, loadDay, loadStats, msToNextDay, planOf, promptsForDay,
  randomPrompts, recordFinish, saveDay, shareText, todayNumber, total,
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
  const [burst, setBurst] = useState(null) // fireworks on a great answer
  const [dayIds, setDayIds] = useState([]) // locked when a daily mode is opened
  const day = todayNumber()
  const wide = useWide()
  const [saved, setSaved] = useState(() => ({ naik: loadDay('naik', day), turun: loadDay('turun', day) }))

  useEffect(() => {
    fetch('/data/index.json')
      .then((r) => r.json())
      .then(setIndex)
      .catch(() => setError('Tak dapat load soalan. Cuba refresh.'))
  }, [])

  const ids = useMemo(() => (index ? index.prompts.map((p) => p.id) : []), [index])
  const plan = useMemo(() => planOf(index), [index])

  const startPractice = (m) => {
    setMode(m)
    setPractice({ ids: randomPrompts(ids), results: null })
    setLive(0)
    setScreen('practice')
  }
  const openMode = (m) => {
    setMode(m)
    const s = saved[m]
    setDayIds(s?.ids?.length ? s.ids : promptsForDay(plan, day, m))
    setLive(s ? total(s.results) : 0)
    setScreen(isDone(s) ? 'result' : 'play')
  }
  const goHome = () => { setPractice(null); setScreen('home') }

  const camera = screen === 'home' ? CAMERA.home : CAMERA[mode](live / MAX)

  let body
  if (error) body = <p className="note panel">{error}</p>
  else if (!index) body = <p className="note panel">Loading…</p>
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
        onCelebrate={(t) => setBurst({ t, id: Date.now() })}
        onProgress={(results) => {
          const next = { ids: dayIds, results }
          saveDay(mode, day, next)
          setSaved((all) => ({ ...all, [mode]: next }))
        }}
        onDone={(results) => {
          recordFinish(mode, day, total(results))
          setScreen('result')
        }}
        onQuit={() => {
          // Leaving mid-question burns it, same as a refresh.
          const cur = loadDay(mode, day)
          if (cur) {
            saveDay(mode, day, cur)
            setSaved((all) => ({ ...all, [mode]: cur }))
          }
          goHome()
        }}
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
        onCelebrate={(t) => setBurst({ t, id: Date.now() })}
        onProgress={() => {}}
        onDone={(results) => { setPractice((p) => ({ ...p, results })); setScreen('result') }}
        onQuit={goHome}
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
  return (
    <>
      {/* Phones play on plain asphalt (keyboard covers half the screen, and the canvas costs
          battery while typing). Desktop keeps the city, dimmed, climbing with the score. */}
      {(!playing || wide) && <World target={camera} burst={burst} />}
      <div className={`shell ${playing ? 'on-road' : ''}`}>
        <header className="top">
          <div className="brand">
            {playing ? <span className="logo">Tekalahh</span> : <button className="logo" onClick={goHome}>Tekalahh</button>}
            <span className="brand-tag">Trivia harian Malaysia</span>
          </div>
          <div className="top-right">
            {screen !== 'home' && (
              <span className={`route ${mode}`}><SignArrow dir={MODES[mode].dir} size={14} />{MODES[mode].name}</span>
            )}
            <MuteButton />
          </div>
        </header>
        <main>{body}</main>
        {!playing && <footer className="foot">Jawapan & tahap jarang dari Wikipedia (CC BY-SA). Versi awal.</footer>}
      </div>
    </>
  )
}

// Same breakpoint as the desktop layout in index.css.
const WIDE = '(min-width: 900px)'
function useWide() {
  const [wide, setWide] = useState(() => typeof matchMedia !== 'undefined' && matchMedia(WIDE).matches)
  useEffect(() => {
    const mq = matchMedia(WIDE)
    const on = () => setWide(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return wide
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
              <span className="mode-name">{M.name}</span>
              <span className="mode-tag">{M.tagline}</span>
              <span className="mode-goal">{M.goal}</span>
              <span className="mode-meta">
                <span className="mode-cta">{done ? `Siap  ${total(s.results)}/${MAX}` : started ? 'Sambung' : 'Main'}</span>
                {stats.streak > 0 && <span className="streak">{stats.streak} hari berturut</span>}
              </span>
            </span>
          </button>
        )
      })}

      {ACTIVE_MODES.every((m) => isDone(saved[m])) && <Countdown />}
      <p className="note">{promptCount} topik · set baru setiap hari pukul 12 tengah malam</p>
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
  return <p className="note panel">Set baru dalam {pad(h)}:{pad(m)}:{pad(s)}</p>
}

function Play({ mode, ids, initial, onScore, onProgress, onDone, onQuit, onCelebrate, logDay = null }) {
  const M = MODES[mode]
  const [results, setResults] = useState(initial) // finished prompts only
  const idx = results.length
  const [prompt, setPrompt] = useState(null)
  const [phase, setPhase] = useState('loading') // loading | asking | reveal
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
    if (r.s >= 85) onCelebrate?.(r.s)
    sfx.hit(r.s)
    setLast(r)
    setPhase('reveal')
    onProgress([...results, r])
    onScore(total(results) + r.s)
  }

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

  if (!prompt || phase === 'loading') return <p className="note panel">Loading soalan…</p>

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
          {mode === 'naik' ? 'Cari jawapan paling jarang' : 'Cari jawapan paling biasa'}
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
                  : <span className="ph">Taip jawapan</span>}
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
              <span>Hampir. Maksud kau</span>
              <button type="button" className="suggest-btn" onClick={takeSuggestion}>{suggest.n}</button>
            </div>
          ) : (
            <p className={`wrong ${wrong ? 'show' : ''}`} aria-live="polite">
              {wrong ? <>Tak jumpa “{wrong}”. Cuba lain.</> : '\u00a0'}
            </p>
          )}
        </>
      )}

      {phase === 'reveal' && last && (
        <Reveal mode={mode} prompt={prompt} r={last} onNext={next} lastOne={idx === ids.length - 1} />
      )}

      {phase === 'asking' && <button className="btn ghost small" onClick={onQuit}>Keluar. Soalan ni dikira terlepas.</button>}
      </div>
    </section>
  )
}

function Reveal({ mode, prompt, r, onNext, lastOne }) {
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
          <span className="fact-tag">Tahukah kau</span>
          {r.e ? <p>Ada dalam peribahasa: <i>“{r.e}”</i></p> : <p>{r.f}</p>}
        </div>
      )}
      <div className="lift">
        <SignArrow dir={M.dir} size={16} className="lift-arrow" />
        <span>{tier.where}</span>
      </div>
      <div className="lists">
        <div>
          <h3>{mode === 'naik' ? 'Paling jarang · 100' : 'Paling ramai · 100'}</h3>
          <ul>{best.map((a) => <li key={a.n}>{a.n}</li>)}</ul>
        </div>
        <div>
          <h3>{mode === 'naik' ? 'Paling basi · 10' : 'Paling pelik · 10'}</h3>
          <ul>{worst.map((a) => <li key={a.n}>{a.n}</li>)}</ul>
        </div>
      </div>
      <p className="note panel">{prompt.answers.length} jawapan sah dalam senarai.</p>
      <button ref={btn} className="btn primary" onClick={onNext}>{lastOne ? 'Tengok keputusan' : 'Seterusnya'}</button>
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
          <a className="btn wa" href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer">Share ke WhatsApp</a>
          <button className="btn with-icon" onClick={share}><Share size={18} />{copied ? 'Dah copy' : 'Share atau copy'}</button>
        </>
      )}
      <button className="btn" onClick={() => { sfx.tap(); onPractice() }}>Main latihan {M.name}</button>
      <button className="btn ghost" onClick={onHome}>Balik</button>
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
