-- Tekalahh: player feedback (missing answers after a question, question ideas from the home page).
-- Run once in the Supabase SQL editor, after the earlier migrations.
-- Same shape as answer_log: RLS on with no policies, players only get in through send_feedback(),
-- which validates every field and rate-limits per anonymous player id.
-- Read it in the Supabase table editor, or:
--   select created_at, kind, prompt_id, body from public.feedback order by created_at desc limit 100;

create table if not exists public.feedback (
  id          bigint generated always as identity primary key,
  created_at  timestamptz not null default now(),
  kind        text        not null,               -- 'answer' (missing answer for a prompt) | 'question' (new question idea)
  prompt_id   text,                               -- the prompt, for kind = 'answer'
  body        text        not null,
  player      uuid        not null,               -- random id stored in the browser, no personal data
  constraint feedback_kind_chk   check (kind in ('answer', 'question')),
  constraint feedback_prompt_chk check (prompt_id is null or prompt_id ~ '^[a-z0-9-]{1,48}$'),
  constraint feedback_body_len   check (char_length(body) between 1 and 300)
);

create index if not exists feedback_created_idx on public.feedback (created_at desc);
create index if not exists feedback_player_idx on public.feedback (player, created_at);

alter table public.feedback enable row level security;
revoke all on public.feedback from anon, authenticated;

create or replace function public.send_feedback(
  p_kind text,
  p_prompt_id text,
  p_body text,
  p_player uuid
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  clean text := left(btrim(regexp_replace(coalesce(p_body, ''), '\s+', ' ', 'g')), 300);
  recent int;
begin
  if p_player is null or clean = '' then
    raise exception 'bad feedback';
  end if;
  if p_kind not in ('answer', 'question') then
    raise exception 'bad kind';
  end if;
  if p_kind = 'answer' and (p_prompt_id is null or p_prompt_id !~ '^[a-z0-9-]{1,48}$') then
    raise exception 'bad prompt';
  end if;

  -- rate limit: 20 a day per player id
  select count(*) into recent
  from public.feedback
  where player = p_player and created_at > now() - interval '1 day';
  if recent >= 20 then
    return; -- silently drop
  end if;

  insert into public.feedback (kind, prompt_id, body, player)
  values (p_kind, case when p_kind = 'answer' then p_prompt_id else null end, clean, p_player);
end;
$$;

revoke all on function public.send_feedback(text, text, text, uuid) from public;
grant execute on function public.send_feedback(text, text, text, uuid) to anon;
