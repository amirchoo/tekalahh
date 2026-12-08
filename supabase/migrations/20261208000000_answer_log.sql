-- Tekalahh: anonymous answer logging.
-- Run once in the Supabase SQL editor (or `supabase db push`).
-- Players never touch the table directly: RLS is on with no policies, and the only way in is
-- log_answer(), which validates every field and rate-limits per anonymous player id.

create table if not exists public.answer_log (
  id          bigint generated always as identity primary key,
  created_at  timestamptz not null default now(),
  day         int         not null,               -- game day number (day 1 = 8 Dec 2026, MYT)
  mode        text        not null,               -- 'naik' | 'turun'
  prompt_id   text        not null,
  kind        text        not null,               -- 'hit' (valid answer) | 'wrong' (rejected guess) | 'miss' (time ran out)
  answer      text,                               -- matched answer name, or the rejected guess (trimmed)
  tier        smallint,                           -- rarity tier from the static data (10..100), null for wrong/miss
  score       smallint    not null default 0,
  player      uuid        not null,               -- random id stored in the browser, no personal data
  constraint answer_log_mode_chk  check (mode in ('naik', 'turun')),
  constraint answer_log_kind_chk  check (kind in ('hit', 'wrong', 'miss')),
  constraint answer_log_tier_chk  check (tier is null or tier in (10, 30, 60, 85, 100)),
  constraint answer_log_score_chk check (score in (0, 10, 30, 60, 85, 100)),
  constraint answer_log_prompt_chk check (prompt_id ~ '^[a-z0-9-]{1,48}$'),
  constraint answer_log_answer_len check (answer is null or char_length(answer) <= 80)
);

create index if not exists answer_log_day_prompt_idx on public.answer_log (day, prompt_id);
create index if not exists answer_log_player_day_idx on public.answer_log (player, day);

alter table public.answer_log enable row level security;
-- No policies on purpose: anon/authenticated cannot select, insert, update or delete rows directly.
revoke all on public.answer_log from anon, authenticated;

create or replace function public.log_answer(
  p_day int,
  p_mode text,
  p_prompt_id text,
  p_kind text,
  p_answer text,
  p_tier smallint,
  p_score smallint,
  p_player uuid
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  today int := (((now() at time zone 'Asia/Kuala_Lumpur')::date - date '2026-12-08') + 1);
  recent int;
begin
  -- only today's game (allow 1 day of slack for players finishing around midnight)
  if p_day is null or p_day < today - 1 or p_day > today then
    raise exception 'bad day';
  end if;
  if p_player is null then
    raise exception 'bad player';
  end if;

  -- rate limit: 7 prompts a day plus generous room for wrong guesses (all modes together)
  select count(*) into recent
  from public.answer_log
  where player = p_player and day = p_day;
  if recent >= 80 then
    return; -- silently drop, don't give abusers a signal
  end if;

  insert into public.answer_log (day, mode, prompt_id, kind, answer, tier, score, player)
  values (
    p_day,
    p_mode,
    p_prompt_id,
    p_kind,
    nullif(left(btrim(coalesce(p_answer, '')), 40), ''),
    case when p_kind = 'hit' then p_tier else null end,
    case when p_kind = 'hit' then coalesce(p_score, 0) else 0 end,
    p_player
  );
end;
$$;

revoke all on function public.log_answer(int, text, text, text, text, smallint, smallint, uuid) from public;
grant execute on function public.log_answer(int, text, text, text, text, smallint, smallint, uuid) to anon;

-- Read side (for you, in the dashboard / SQL editor; not exposed to players):
--   select prompt_id, answer, count(*) from public.answer_log
--   where day = 1 and kind = 'hit' group by 1, 2 order by 1, 3 desc;
--   select prompt_id, answer, count(*) from public.answer_log
--   where kind = 'wrong' group by 1, 2 order by 3 desc limit 100;  -- missing answers to add
