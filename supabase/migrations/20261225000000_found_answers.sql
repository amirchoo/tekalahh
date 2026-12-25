-- Tekalahh: one Satu dalam Sejuta per question (Cho, 2026-12-25).
-- The game asks which of a question's rare answers some player has already found, so it can make
-- the rarest unfound one the question's only Satu dalam Sejuta. Returns only names the caller sent
-- that have a hit in answer_log; answer_log stays closed to anon.

create index if not exists answer_log_hit_idx on public.answer_log (prompt_id, answer) where kind = 'hit';

create or replace function public.found_answers(p_prompt_id text, p_names text[])
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(distinct l.answer), '{}')
  from public.answer_log l
  where p_prompt_id ~ '^[a-z0-9-]{1,48}$'
    and coalesce(cardinality(p_names), 0) <= 3000
    and l.prompt_id = p_prompt_id
    and l.kind = 'hit'
    and l.answer = any(p_names);
$$;

revoke all on function public.found_answers(text, text[]) from public;
grant execute on function public.found_answers(text, text[]) to anon, authenticated;
