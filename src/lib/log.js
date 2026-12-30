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

// How many devices have played (see supabase/migrations/*_player_count.sql). null if unknown.
export async function playerCount() {
  if (!URL || !KEY) return null
  try {
    const r = await fetch(`${URL}/rest/v1/rpc/player_count`, {
      method: 'POST',
      headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
      body: '{}',
    })
    if (!r.ok) return null
    const n = Number(await r.json())
    return Number.isFinite(n) ? n : null
  } catch {
    return null
  }
}

// How today's players scored in one mode (see supabase/migrations/*_score_spread.sql):
// {players, buckets: 14 counts of 50 points, above, below} for the score given. null if unknown.
export async function scoreSpread(day, mode, score) {
  if (!URL || !KEY) return null
  try {
    const r = await fetch(`${URL}/rest/v1/rpc/score_spread`, {
      method: 'POST',
      headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_day: day, p_mode: mode, p_score: score }),
    })
    if (!r.ok) return null
    const d = await r.json()
    return d && Array.isArray(d.buckets) ? d : null
  } catch {
    return null
  }
}

// Player feedback (see supabase/migrations/*_feedback.sql). Resolves true when the server took it.
export async function sendFeedback({ kind, promptId = null, body }) {
  if (!URL || !KEY) return false
  try {
    const r = await fetch(`${URL}/rest/v1/rpc/send_feedback`, {
      method: 'POST',
      headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_kind: kind, p_prompt_id: promptId, p_body: body, p_player: playerId() }),
    })
    return r.ok
  } catch {
    return false
  }
}

// Which of these answers some player has already found (see supabase/migrations/*_found_answers.sql).
// Resolves [] if unknown (no network, slow server): never holds up a question for more than 2.5 s.
export async function foundAnswers(promptId, names) {
  if (!URL || !KEY || !names.length) return []
  const ctl = new AbortController()
  const t = setTimeout(() => ctl.abort(), 2500)
  try {
    const r = await fetch(`${URL}/rest/v1/rpc/found_answers`, {
      method: 'POST',
      signal: ctl.signal,
      headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_prompt_id: promptId, p_names: names }),
    })
    if (!r.ok) return []
    const d = await r.json()
    return Array.isArray(d) ? d : []
  } catch {
    return []
  } finally {
    clearTimeout(t)
  }
}

// Share tracking (see supabase/migrations/*_share_log.sql). Fire-and-forget like logAnswer.
//   kind 'share':  a player pressed a share button (channel 'wa' WhatsApp, 'sh' share sheet, 'copy')
//   kind 'arrive': someone opened a shared link (?k=wa or ?k=sh); isNew = this browser had never
//                  played before, which is the number that says whether sharing brings new players.
function logShareRow(kind, channel, day, mode, isNew) {
  if (!URL || !KEY) return
  try {
    fetch(`${URL}/rest/v1/rpc/log_share`, {
      method: 'POST',
      keepalive: true,
      headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        p_kind: kind, p_channel: channel, p_day: day, p_mode: mode, p_new: isNew, p_player: playerId(),
      }),
    }).catch(() => {})
  } catch {
    /* logging must never affect play */
  }
}

export function logShare(channel, day, mode) {
  logShareRow('share', channel, day, mode, null)
}

// Call once at start-up, before anything else makes the player id. Drops ?k= from the address bar
// afterwards, so a refresh or a re-share of the page doesn't count again.
export function trackArrival() {
  try {
    const url = new window.URL(location.href)
    const k = url.searchParams.get('k')
    if (k !== 'wa' && k !== 'sh') return
    const isNew = !localStorage.getItem('tekalahh:player')
    logShareRow('arrive', k, null, null, isNew)
    url.searchParams.delete('k')
    history.replaceState(history.state, '', url.pathname + url.search + url.hash)
  } catch {
    /* ignore */
  }
}
