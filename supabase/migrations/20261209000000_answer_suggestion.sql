-- Tekalahh: nightly AI review of wrong guesses.
-- Run once in the Supabase SQL editor, after 20261208000000_answer_log.sql.
--
-- The review-guesses edge function (supabase/functions/review-guesses) reads the queue below,
-- asks Gemini whether each wrong guess is really a valid answer, and stores one row per guess
-- here. You approve or reject them in the local admin (/admin, "Cadangan AI").
-- Players never see this table: RLS on, no policies, no grants to anon/authenticated.
-- Only service_role (the edge function) can read or write it.

create table if not exists public.answer_suggestion (
  id          bigint generated always as identity primary key,
  created_at  timestamptz not null default now(),
  prompt_id   text        not null,
  guess       text        not null,               -- normalised wrong guess (lowercase, single spaces)
  players     int         not null default 1,     -- distinct players who typed it, when reviewed
  verdict     text        not null,               -- 'new' answer | 'alias' of an existing one | 'invalid'
  name        text,                               -- display name for a new answer
  alias_of    text,                               -- existing answer name the guess means
  tier        smallint,                           -- suggested rarity for a new answer
  fact        text,                               -- suggested fun fact (BM) for a new answer
  confidence  text,                               -- 'high' | 'medium' | 'low'
  reason      text,                               -- one line from the model, for you
  model       text,
  status      text        not null default 'pending',  -- 'pending' | 'approved' | 'rejected'
  decided_at  timestamptz,                        -- null + rejected = rejected by the AI, not by you
  constraint answer_suggestion_once      unique (prompt_id, guess), -- each guess is reviewed (and paid for) once
  constraint answer_suggestion_prompt    check (prompt_id ~ '^[a-z0-9-]{1,48}$'),
  constraint answer_suggestion_guess     check (char_length(guess) between 1 and 40),
  constraint answer_suggestion_verdict   check (verdict in ('new', 'alias', 'invalid')),
  constraint answer_suggestion_status    check (status in ('pending', 'approved', 'rejected')),
  constraint answer_suggestion_conf      check (confidence is null or confidence in ('high', 'medium', 'low')),
  constraint answer_suggestion_tier      check (tier is null or tier in (10, 30, 60, 85, 100)),
  constraint answer_suggestion_lengths   check (
    coalesce(char_length(name), 0) <= 120 and coalesce(char_length(alias_of), 0) <= 120 and
    coalesce(char_length(fact), 0) <= 400 and coalesce(char_length(reason), 0) <= 300 and
    coalesce(char_length(model), 0) <= 60
  )
);

create index if not exists answer_suggestion_status_idx on public.answer_suggestion (status, created_at desc);
create index if not exists answer_log_wrong_idx on public.answer_log (prompt_id, created_at) where kind = 'wrong';

alter table public.answer_suggestion enable row level security;
revoke all on public.answer_suggestion from anon, authenticated;

-- Wrong guesses from the last 30 days that have not been reviewed yet, most players first.
-- The limit is the cost cap: anyone can log junk guesses, so the function never sends more
-- than this many to Gemini in one night.
create or replace function public.review_queue(p_limit int default 150)
returns table (prompt_id text, guess text, players bigint)
language sql
stable
security definer
set search_path = ''
as $$
  with g as (
    select l.prompt_id,
           lower(regexp_replace(btrim(l.answer), '\s+', ' ', 'g')) as guess,
           l.player
    from public.answer_log l
    where l.kind = 'wrong'
      and l.answer is not null
      and l.created_at > now() - interval '30 days'
  )
  select g.prompt_id, g.guess, count(distinct g.player) as players
  from g
  where g.guess <> ''
    and not exists (
      select 1 from public.answer_suggestion s
      where s.prompt_id = g.prompt_id and s.guess = g.guess
    )
  group by g.prompt_id, g.guess
  order by players desc, g.prompt_id, g.guess
  limit least(greatest(coalesce(p_limit, 150), 1), 500);
$$;

revoke all on function public.review_queue(int) from public, anon, authenticated;
grant execute on function public.review_queue(int) to service_role;

-- The nightly schedule (pg_cron + pg_net) holds a secret, so it is NOT in this file.
-- See "AI review" in README.md for the one-off SQL to paste.
