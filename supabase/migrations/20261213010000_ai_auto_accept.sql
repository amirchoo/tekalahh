-- AI auto-accept (Cho, 2026-12-13). The review-guesses edge function now runs every 2 hours and
-- applies a suggestion by itself only when ALL of these hold (the rest stay in Cadangan AI):
--   confidence 'high' (yakin), 2+ different players typed that guess (counted live, so a guess
--   first reviewed with 1 player is applied once a second player types it), the question is not
--   in 'politik', and a new answer goes in with tier Auto and no fact.
-- Run in the Supabase SQL editor after 20261209000000_answer_suggestion.sql and 20261211000000_content.sql.

-- Who the AI is in revisions.by / answers.updated_by. Not a real login: nobody can sign in as it.
-- The admin shows this id as "AI" in Sejarah, and Undo works like any other change.
-- 00000000-0000-4000-8000-00000000a1a1

-- Pending yakin suggestions with how many different players have typed the guess so far.
create or replace function public.auto_candidates(p_limit int default 50)
returns table (id bigint, prompt_id text, guess text, verdict text, name text, alias_of text,
               players bigint, cat text)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, s.prompt_id, s.guess, s.verdict, s.name, s.alias_of,
         (select count(distinct l.player) from public.answer_log l
           where l.prompt_id = s.prompt_id and l.kind = 'wrong' and l.answer is not null
             and lower(regexp_replace(btrim(l.answer), '\s+', ' ', 'g')) = s.guess) as players,
         p.cat
  from public.answer_suggestion s
  join public.prompts p on p.id = s.prompt_id and not p.hidden
  where s.status = 'pending' and s.confidence = 'high' and s.verdict in ('new', 'alias')
  order by s.created_at
  limit least(greatest(coalesce(p_limit, 50), 1), 200);
$$;
revoke all on function public.auto_candidates(int) from public, anon, authenticated;
grant execute on function public.auto_candidates(int) to service_role;

-- save_answer for the AI: same writes, no is_admin() check, service_role only. auth.uid() is set to
-- the AI id for this transaction, so the stamp/revision triggers record "AI" (and mark the answer
-- edited, so db_sync.mjs --base never overwrites it).
create or replace function public.ai_save_answer(
  p_prompt text, p_id bigint, p_name text, p_keys text[], p_tier smallint, p_pinned boolean
) returns bigint
language plpgsql
security invoker
set search_path = ''
as $$
declare
  k text[] := array(select distinct x from unnest(p_keys) x where x <> '' order by 1);
  rid bigint;
begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000a1a1', true);
  if cardinality(k) = 0 then raise exception 'no keys'; end if;
  if p_id is null then
    insert into public.answers (prompt_id, name, keys, tier, pinned, pos, source, edited)
    values (p_prompt, btrim(p_name), k, p_tier, p_pinned,
            (select coalesce(max(pos), 0) + 1 from public.answers where prompt_id = p_prompt),
            'manual', true)
    returning id into rid;
  else
    update public.answers
    set keys = k, edited = true
    where id = p_id and prompt_id = p_prompt and not deleted
    returning id into rid;
    if rid is null then raise exception 'answer not found'; end if;
  end if;
  -- same as save_answer: these keys come off the prompt's other answers
  update public.answers a
  set keys = array(select x from unnest(a.keys) x where x <> all (k))
  where a.prompt_id = p_prompt and a.id <> rid and not a.deleted and a.keys && k
    and cardinality(array(select x from unnest(a.keys) x where x <> all (k))) > 0;
  update public.answers a
  set deleted = true
  where a.prompt_id = p_prompt and a.id <> rid and not a.deleted and a.keys <@ k;
  return rid;
end;
$$;
revoke all on function public.ai_save_answer(text, bigint, text, text[], smallint, boolean) from public, anon, authenticated;
grant execute on function public.ai_save_answer(text, bigint, text, text[], smallint, boolean) to service_role;

-- The edge function publishes after applying, and needs the counts like the admin does.
grant execute on function public.answer_counts() to service_role;
