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
  return { strip, exact, keys: [...exact.keys()] }
}

// Returns the matched answer or null. Typos allowed, scaled by length;
// ties go to the more common answer so spamming near-misses doesn't pay.
export function findAnswer(input, index) {
  const tries = [squash(keyify(input, index.strip)), squash(norm(input))]
  for (const t of tries) {
    if (t.length >= 2 && index.exact.has(t)) return index.exact.get(t)
  }
  const q = tries[0]
  const max = q.length >= 9 ? 2 : q.length >= 5 ? 1 : 0
  if (!max) return null
  let best = null
  let bestD = max + 1
  for (const k of index.keys) {
    const d = editDistance(q, k, max)
    if (d > max) continue
    const a = index.exact.get(k)
    if (d < bestD || (d === bestD && a.t < best.t)) {
      best = a
      bestD = d
    }
  }
  return best
}
