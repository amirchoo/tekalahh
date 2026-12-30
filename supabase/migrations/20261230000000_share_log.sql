-- Share tracking (Cho, 2026-12-30). Counts share-button presses and visits from shared links, so we
-- can tell whether sharing brings new players. Same shape as answer_log: RLS on with no policies,
-- the only way in is log_share(), which checks every field and rate-limits per player and network.
-- Additive only: nothing else changes. Until this runs, the client's log_share calls just fail
-- quietly (logging only; play is unaffected).

create table if not exists public.share_log (
  id          bigint generated always as identity primary key,
  created_at  timestamptz not null default now(),
  kind        text        not null,      -- 'share' (pressed a share button) | 'arrive' (opened a shared link)
  channel     text        not null,      -- 'wa' WhatsApp | 'sh' share sheet | 'copy' copied text
  day         int         not null,      -- game day (server's game_day() for arrivals)
  mode        text,                      -- 'naik' | 'turun' for shares, null for arrivals
  new_player  boolean,                   -- arrivals: this browser had never played before
  player      uuid        not null,      -- random id stored in the browser, no personal data
  net         text,                      -- salted network hash, as in answer_log
  constraint share_log_kind_chk    check (kind in ('share', 'arrive')),
  constraint share_log_channel_chk check (channel in ('wa', 'sh', 'copy')),
  constraint share_log_mode_chk    check (mode is null or mode in ('naik', 'turun'))
);

create index if not exists share_log_day_idx on public.share_log (day, kind);
create index if not exists share_log_player_day_idx on public.share_log (player, day);

alter table public.share_log enable row level security;
-- No policies on purpose: anon/authenticated cannot read or write rows directly.
revoke all on public.share_log from anon, authenticated;

create or replace function public.log_share(
  p_kind text,
  p_channel text,
  p_day int,
  p_mode text,
  p_new boolean,
  p_player uuid
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  today int := public.game_day();
  n text := private.net_hash();
  d int;
  recent int;
begin
  if p_player is null then return; end if;
  if p_kind = 'share' then
    if p_channel not in ('wa', 'sh', 'copy') or p_mode not in ('naik', 'turun')
       or p_day is null or p_day < today - 1 or p_day > today then
      return;
    end if;
    d := p_day;
  elsif p_kind = 'arrive' then
    if p_channel not in ('wa', 'sh') then return; end if;
    d := today;
  else
    return;
  end if;

  select count(*) into recent from public.share_log where player = p_player and day = d;
  if recent >= 30 then return; end if;
  if n is not null then
    select count(*) into recent from public.share_log where net = n and day = d;
    if recent >= 500 then return; end if;
  end if;

  insert into public.share_log (kind, channel, day, mode, new_player, player, net)
  values (
    p_kind,
    p_channel,
    d,
    case when p_kind = 'share' then p_mode else null end,
    case when p_kind = 'arrive' then p_new else null end,
    p_player,
    n
  );
end;
$$;

revoke all on function public.log_share(text, text, int, text, boolean, uuid) from public;
grant execute on function public.log_share(text, text, int, text, boolean, uuid) to anon;

-- Daily read-out (SQL editor):
--   select day, kind, channel, count(*) as n, count(*) filter (where new_player) as new_players
--   from public.share_log group by 1, 2, 3 order by 1 desc, 2, 3;
