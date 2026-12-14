-- Tekalahh: how today's players scored, for the result screen graph (Cho, 2026-12-14).
-- From answer_log, no new table: a player's game = their logged answers for one day and mode.
-- Only finished daily sets count (all 7 questions answered or timed out); random sets are not
-- logged. Each question counts once per player (a refresh can log a hit twice), at its best score.
-- Returns only bucket counts and a rank for the score passed in: no ids, no rows, answer_log stays
-- closed to anon.

create or replace function public.score_spread(p_day int, p_mode text, p_score int)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with per_q as (
    select player, prompt_id, max(case when kind = 'hit' then score else 0 end) as s
    from public.answer_log
    where day = p_day and mode = p_mode and kind in ('hit', 'miss')
    group by player, prompt_id
  ),
  games as (
    select player, least(sum(s), 700)::int as total
    from per_q
    group by player
    having count(*) >= 7
  )
  select jsonb_build_object(
    'players', count(*),
    -- 14 buckets of 50 points: 0-49, 50-99, ... 650-700
    'buckets', (
      select jsonb_agg(coalesce(n, 0) order by b)
      from generate_series(0, 13) b
      left join (select least(total / 50, 13) as b2, count(*) as n from games group by 1) c on c.b2 = b
    ),
    'above', count(*) filter (where total > p_score),
    'below', count(*) filter (where total < p_score)
  )
  from games
  where p_day between 1 and 100000 and p_mode in ('naik', 'turun') and p_score between 0 and 700;
$$;

revoke all on function public.score_spread(int, text, int) from public;
grant execute on function public.score_spread(int, text, int) to anon, authenticated;
