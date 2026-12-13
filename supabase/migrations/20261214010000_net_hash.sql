-- Network hash (Cho, 2026-12-14). The player id is a random id the browser makes, so a script can
-- invent unlimited "players": that slipped past the per-player rate limits and could fake the
-- "2+ different players" guard on AI auto-accept. Now every log and feedback row also stores a
-- short salted hash of the network it came from, and:
--   - log_answer drops rows past NET_LOG_MAX a day per network, send_feedback past NET_FB_MAX
--   - review_queue and auto_candidates count different networks, not different browser ids
-- Limits are generous because Malaysian mobile carriers put many phones behind one shared IPv4
-- (CGNAT). Nothing about play changes: logging was already fire-and-forget.
--
-- Privacy: the raw IP is never stored. The hash is HMAC-SHA256 with a secret salt (private schema,
-- no API access), cut to 16 hex chars. IPv6 is cut to its /64 first (one home or phone), so
-- rotating addresses inside one IPv6 range still counts as one network.
-- IP source: cf-connecting-ip, set by Cloudflare in front of Supabase (clients can't forge it);
-- checked 2026-12-14. Rows logged before this have net = null and count by browser id as before.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table if not exists private.secrets (
  k text primary key,
  v text not null
);
revoke all on private.secrets from public, anon, authenticated;
insert into private.secrets (k, v)
values ('net_salt', encode(extensions.gen_random_bytes(32), 'hex'))
on conflict (k) do nothing;

-- Hash of the caller's network, or null when there is no request (SQL editor, cron).
create or replace function private.net_hash()
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  raw text := (nullif(current_setting('request.headers', true), '')::json) ->> 'cf-connecting-ip';
  ip inet;
  norm text;
begin
  if raw is null then return null; end if;
  begin
    ip := btrim(raw)::inet;
  exception when others then
    return null;
  end;
  norm := case when family(ip) = 6 then network(set_masklen(ip, 64))::text else host(ip) end;
  return left(encode(extensions.hmac(norm, (select v from private.secrets where k = 'net_salt'), 'sha256'), 'hex'), 16);
end;
$$;
revoke all on function private.net_hash() from public, anon, authenticated;

alter table public.answer_log add column if not exists net text;
alter table public.feedback add column if not exists net text;
create index if not exists answer_log_net_day_idx on public.answer_log (net, day) where net is not null;
create index if not exists feedback_net_idx on public.feedback (net, created_at) where net is not null;

-- log_answer: same as 20261213000000_day_reset.sql, plus the network hash and per-network limit.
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
  n text := private.net_hash();
  recent int;
begin
  if p_day is null or p_day < today - 1 or p_day > today then
    raise exception 'bad day';
  end if;
  if p_player is null then
    raise exception 'bad player';
  end if;
  -- per browser id: 80 a day
  select count(*) into recent
  from public.answer_log
  where player = p_player and day = p_day;
  if recent >= 80 then
    return;
  end if;
  -- per network: 2000 a day (about 25 heavy players behind one shared IP)
  if n is not null then
    select count(*) into recent
    from public.answer_log
    where net = n and day = p_day;
    if recent >= 2000 then
      return;
    end if;
  end if;
  insert into public.answer_log (day, mode, prompt_id, kind, answer, tier, score, player, net)
  values (
    p_day,
    p_mode,
    p_prompt_id,
    p_kind,
    nullif(left(btrim(coalesce(p_answer, '')), 40), ''),
    case when p_kind = 'hit' then p_tier else null end,
    case when p_kind = 'hit' then coalesce(p_score, 0) else 0 end,
    p_player,
    n
  );
end;
$$;
revoke all on function public.log_answer(int, text, text, text, text, smallint, smallint, uuid) from public;
grant execute on function public.log_answer(int, text, text, text, text, smallint, smallint, uuid) to anon;

-- send_feedback: same as 20261210000000_feedback.sql, plus the network hash and per-network limit.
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
  n text := private.net_hash();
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
  -- per browser id: 20 a day
  select count(*) into recent
  from public.feedback
  where player = p_player and created_at > now() - interval '1 day';
  if recent >= 20 then
    return;
  end if;
  -- per network: 100 a day
  if n is not null then
    select count(*) into recent
    from public.feedback
    where net = n and created_at > now() - interval '1 day';
    if recent >= 100 then
      return;
    end if;
  end if;
  insert into public.feedback (kind, prompt_id, body, player, net)
  values (p_kind, case when p_kind = 'answer' then p_prompt_id else null end, clean, p_player, n);
end;
$$;
revoke all on function public.send_feedback(text, text, text, uuid) from public;
grant execute on function public.send_feedback(text, text, text, uuid) to anon;

-- review_queue: "players" now counts different networks (old rows without one count by browser id),
-- so a script inventing ids from one connection can't push its guesses to the front.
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
           coalesce(l.net, 'p:' || l.player::text) as who
    from public.answer_log l
    where l.kind = 'wrong'
      and l.answer is not null
      and l.created_at > now() - interval '30 days'
  )
  select g.prompt_id, g.guess, count(distinct g.who) as players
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

-- auto_candidates: same as 20261213010000_ai_auto_accept.sql, "players" = different networks.
create or replace function public.auto_candidates(p_limit int default 50)
returns table (id bigint, prompt_id text, guess text, verdict text, name text, alias_of text,
               players bigint, cat text)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, s.prompt_id, s.guess, s.verdict, s.name, s.alias_of,
         (select count(distinct coalesce(l.net, 'p:' || l.player::text)) from public.answer_log l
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
