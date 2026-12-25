// One Satu dalam Sejuta per question (Cho, 2026-12-25).
//
// The published files can carry many answers at t:100 (every pinned 100 keeps it). The game now
// shows exactly one: the rarest Genius-or-rarer answer that no player has found yet (any mode, from
// answer_log, via found_answers()). Every other 100 plays as Genius (85). Once someone finds it, the
// next round picks the next rarest unfound one, so each question keeps one until none are left.
//
// File order is rank order (publish.js retier: most common first, pinned 100s last), so the rarest
// candidate is the last one in the file.

// Names worth asking about: answers at Genius or above. answer_log keeps at most 80 characters.
export const logName = (n) => String(n).slice(0, 80)
export function sejutaCandidates(prompt) {
  return [...new Set(prompt.answers.filter((a) => a.t >= 85).map((a) => logName(a.n)))]
}

// found: names already hit by some player (null or [] when unknown: then the rarest one is used).
export function oneSejuta(prompt, found) {
  const seen = new Set(found || [])
  const answers = prompt.answers.map((a) => (a.t === 100 ? { ...a, t: 85 } : a))
  for (let i = answers.length - 1; i >= 0; i--) {
    if (answers[i].t === 85 && !seen.has(logName(answers[i].n))) {
      answers[i] = { ...answers[i], t: 100 }
      break
    }
  }
  return { ...prompt, answers }
}
