// Anonymous answer logging to Supabase (see supabase/migrations/*_answer_log.sql).
// Off unless VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are set. Never blocks or breaks the game.
const URL = import.meta.env.VITE_SUPABASE_URL
const KEY = import.meta.env.VITE_SUPABASE_ANON_KEY

function playerId() {
  let id = localStorage.getItem('tekalahh:player')
  if (!id) {
    id = crypto.randomUUID()
    localStorage.setItem('tekalahh:player', id)
  }
  return id
}

export function logAnswer({ day, mode, promptId, kind, answer = null, tier = null, score = 0 }) {
  if (!URL || !KEY || !day) return
  try {
    fetch(`${URL}/rest/v1/rpc/log_answer`, {
      method: 'POST',
      keepalive: true,
      headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        p_day: day, p_mode: mode, p_prompt_id: promptId, p_kind: kind,
        p_answer: answer, p_tier: tier, p_score: score, p_player: playerId(),
      }),
    }).catch(() => {})
  } catch {
    /* logging must never affect play */
  }
}
