import { useEffect, useRef } from 'react'

// New year greeting on the home screen (Cho, 2027-01-01 MYT). Shows from midnight 1 Jan MYT and
// switches itself off at midnight 4 Jan MYT (end of Sunday 3 Jan), so nothing needs undoing.
const NY_FROM = Date.UTC(2026, 11, 31, 16) // 1 Jan 2027 00:00 MYT
const NY_UNTIL = Date.UTC(2027, 0, 3, 16) // 4 Jan 2027 00:00 MYT
export const isNewYear = (now = Date.now()) => now >= NY_FROM && now < NY_UNTIL

const COLORS = ['#ffc20e', '#ffffff', '#e0262c', '#18a058', '#ffe08a']
const SHOW_MS = 9000 // one show on opening home; tapping the greeting starts another

// A small canvas over the home screen: rockets go up and burst in the top half of the screen.
// It never takes taps (pointer-events: none), stops on its own, pauses when the tab is hidden,
// and stays off for players who ask for reduced motion.
export function Fireworks({ shot }) {
  const ref = useRef(null)
  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    const cv = ref.current
    const ctx = cv?.getContext('2d')
    if (!ctx) return
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    let w = 0, h = 0
    const size = () => {
      w = window.innerWidth; h = window.innerHeight
      cv.width = w * dpr; cv.height = h * dpr
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    size()
    window.addEventListener('resize', size)
    const rockets = [], sparks = []
    const end = performance.now() + SHOW_MS
    let nextLaunch = 0, raf = 0, last = performance.now()
    // open with two rockets at once so the show starts with a bang
    const launch = () => rockets.push({
      x: w * (0.15 + Math.random() * 0.7), y: h + 4,
      vy: -(h * 0.9 + Math.random() * h * 0.35), // px/s
      top: h * (0.12 + Math.random() * 0.3),
      c: COLORS[(Math.random() * COLORS.length) | 0],
    })
    const burst = (x, y, c) => {
      const n = 56 + ((Math.random() * 24) | 0)
      const sp = 150 + Math.random() * 110
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + Math.random() * 0.2
        const v = sp * (0.6 + Math.random() * 0.5)
        sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, c: Math.random() < 0.2 ? '#ffffff' : c })
      }
    }
    const frame = (t) => {
      const dt = Math.min((t - last) / 1000, 0.05)
      last = t
      if (t < end && t >= nextLaunch) { launch(); nextLaunch = t + 300 + Math.random() * 450 }
      ctx.clearRect(0, 0, w, h)
      ctx.globalCompositeOperation = 'lighter'
      for (let i = rockets.length - 1; i >= 0; i--) {
        const r = rockets[i]
        r.y += r.vy * dt
        r.vy *= 0.985
        ctx.fillStyle = r.c
        ctx.fillRect(r.x - 1.5, r.y, 3, 10)
        if (r.y <= r.top) { burst(r.x, r.y, r.c); rockets.splice(i, 1) }
      }
      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i]
        s.x += s.vx * dt; s.y += s.vy * dt
        s.vx *= 0.97; s.vy = s.vy * 0.97 + 60 * dt
        s.life -= dt * 0.6
        if (s.life <= 0) { sparks.splice(i, 1); continue }
        ctx.globalAlpha = s.life
        ctx.fillStyle = s.c
        ctx.fillRect(s.x - 2, s.y - 2, 4, 4) // square sparks, to match the pixel city
      }
      ctx.globalAlpha = 1
      ctx.globalCompositeOperation = 'source-over'
      if (t < end || rockets.length || sparks.length) raf = requestAnimationFrame(frame)
      else ctx.clearRect(0, 0, w, h)
    }
    const onVis = () => {
      if (document.hidden) cancelAnimationFrame(raf)
      else { last = performance.now(); raf = requestAnimationFrame(frame) }
    }
    document.addEventListener('visibilitychange', onVis)
    launch(); launch()
    raf = requestAnimationFrame(frame)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', size)
      document.removeEventListener('visibilitychange', onVis)
    }
  }, [shot])
  return <canvas ref={ref} className="fireworks" aria-hidden="true" />
}
