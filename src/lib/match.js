// Must stay in step with norm()/keyify() in scripts/build_data.py.
export function norm(s) {
  return s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\(.*?\)/g, ' ')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9/]+/g, ' ')
    .trim()
    .split(/\s+/)
    .join(' ')
}

export function keyify(s, strip) {
  const base = norm(s).replace(/\//g, ' ')
  const k = base.split(' ').filter((w) => w && !strip.has(w)).join(' ')
  return k.length >= 2 ? k : base
}

const squash = (s) => s.replace(/ /g, '')

function editDistance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]
    let rowMin = i
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
      rowMin = Math.min(rowMin, cur[j])
    }
    if (rowMin > max) return max + 1
    prev = cur
  }
  return prev[b.length]
}

// Index a prompt's answers once: squashed key -> answer.
export function buildIndex(prompt) {
  const strip = new Set(prompt.strip)
  const exact = new Map()
  for (const a of prompt.answers) {
    for (const k of a.k) {
      const sq = squash(k)
      const cur = exact.get(sq)
      // On a key clash the more common answer wins (no free rare points).
      if (!cur || a.t < cur.t) exact.set(sq, a)
    }
  }
  // Decoys (prompt.x): common wrong guesses with a fact saying why they don't count. Kept apart
  // so a real answer always wins, and only checked when no real answer matched.
  const decoys = new Map()
  for (const d of prompt.x || []) {
    for (const k of d.k) {
      const sq = squash(k)
      if (!exact.has(sq) && !decoys.has(sq)) decoys.set(sq, { ...d, x: true })
    }
  }
  return { strip, exact, keys: [...exact.keys()], decoys, decoyKeys: [...decoys.keys()] }
}

// Returns the matched answer or null. Typos allowed, scaled by length;
// ties go to the more common answer so spamming near-misses doesn't pay.
// A decoy match comes back as { n, k, f, x: true }: not an answer, the caller shows its fact.
// Order: exact answer, exact decoy, answer with a typo, decoy with a typo.
export function findAnswer(input, index) {
  const tries = [squash(keyify(input, index.strip)), squash(norm(input))]
  for (const map of [index.exact, index.decoys]) {
    if (!map) continue
    for (const t of tries) {
      if (t.length >= 2 && map.has(t)) return map.get(t)
    }
  }
  const q = tries[0]
  return closest(q, index.keys, index.exact) || (index.decoys ? closest(q, index.decoyKeys, index.decoys) : null)
}

function closest(q, keys, map) {
  // 5-letter guesses must be exact: one typo there turns real names into other answers
  // ("najib" -> "nasib"). suggestAnswer still offers those as "Maksud kau ...?".
  const max = q.length >= 9 ? 2 : q.length >= 6 ? 1 : 0
  if (!max) return null
  let best = null
  let bestD = max + 1
  for (const k of keys) {
    const d = editDistance(q, k, max)
    if (d > max) continue
    const a = map.get(k)
    if (d < bestD || (d === bestD && (a.t ?? 0) < (best.t ?? 0))) {
      best = a
      bestD = d
    }
  }
  return best
}

// Near miss: a guess that is close to a valid answer but not close enough to accept on its own.
// Returns the closest answer for a "Maksud kau ...?" button, or null. Kept strict (4+ letters,
// ~75% similar, or the start of a longer answer) so typing half a word doesn't fish out answers.
export function suggestAnswer(input, index) {
  const q = squash(keyify(input, index.strip))
  if (q.length < 4) return null
  let best = null
  let bestSim = 0
  for (const k of index.keys) {
    const len = Math.max(q.length, k.length)
    let sim = 0
    if (k.length > q.length && k.startsWith(q) && q.length / k.length >= 0.6) sim = q.length / k.length
    const max = Math.floor(len * 0.25)
    if (max >= 1) {
      const d = editDistance(q, k, max)
      if (d <= max) sim = Math.max(sim, 1 - d / len)
    }
    if (sim < 0.6 || (sim < 0.75 && !k.startsWith(q))) continue
    const a = index.exact.get(k)
    if (sim > bestSim || (sim === bestSim && a.t < best.t)) {
      best = a
      bestSim = sim
    }
  }
  return best
}
