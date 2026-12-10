-- Players so far, for the home page: devices (the random id each browser keeps in localStorage)
-- that have logged at least one answer. Returns only the number; answer_log stays closed to anon.
-- Clearing site data or a new browser counts as a new player.

create or replace function public.player_count()
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select count(distinct player) from public.answer_log;
$$;

revoke all on function public.player_count() from public;
grant execute on function public.player_count() to anon, authenticated;
