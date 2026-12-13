-- Day reset (Cho, 2026-12-13): day 1 is now 13 Dec 2026 (was 8 Dec). Same as LAUNCH_UTC in src/lib/game.js.
-- Run in the Supabase SQL editor at the same time the new build goes live: until then, old clients
-- send the old day number and log_answer rejects it (logging only; play is unaffected).

-- Day number from 13 Dec 2026, Malaysia time.
create or replace function public.game_day()
returns int
language sql
stable
set search_path = ''
as $$
  select (((now() at time zone 'Asia/Kuala_Lumpur')::date - date '2026-12-13') + 1);
$$;

-- log_answer: same as before, new day 1.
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
  today int := public.game_day();
  recent int;
begin
  if p_day is null or p_day < today - 1 or p_day > today then
    raise exception 'bad day';
  end if;
  if p_player is null then
    raise exception 'bad player';
  end if;

  select count(*) into recent
  from public.answer_log
  where player = p_player and day = p_day;
  if recent >= 80 then
    return;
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

-- Old log rows move to the new numbering (old day 6 = 13 Dec = new day 1; old days 1-5 become -4..0),
-- so "day = 1" queries don't mix in 8 Dec. Nothing is deleted. The new prompts.since default
-- (game_day() + 2) follows the new day on its own.
update public.answer_log set day = day - 5;

-- Every question joins from day 1, and the old pins (keyed by old day numbers) go.
update public.prompts set since = 1 where since <> 1;
delete from public.schedule;
