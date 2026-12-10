-- Tekalahh: questions and answers live here instead of scripts/overrides.json.
-- Run once in the Supabase SQL editor, after the earlier migrations. Then follow "Content in
-- Supabase" in README.md (admins, bucket check, import).
--
-- Who can do what:
--   anon (players)   nothing on these tables. Players read the published JSON files from the
--                    public "data" Storage bucket, never the database.
--   admins           sign in (Supabase Auth, email + password, users made by hand in the
--                    dashboard), then read and write everything here through RLS. Only users
--                    listed in public.admins pass is_admin().
--   service_role     scripts/db_sync.mjs (your laptop only, key in .env.local).
-- Every change is kept in public.revisions (who, when, before, after) by triggers.

-- ---------- admins ----------

create table if not exists public.admins (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 40),
  created_at  timestamptz not null default now()
);

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.admins where user_id = (select auth.uid()));
$$;
revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated;

alter table public.admins enable row level security;
revoke all on public.admins from anon, authenticated;
grant select on public.admins to authenticated;
-- admins see each other's names (shown in the history); adding one is done in the SQL editor
drop policy if exists admins_read on public.admins;
create policy admins_read on public.admins for select to authenticated using ((select public.is_admin()));

-- ---------- helpers ----------

-- Game day number (day 1 = 8 Dec 2026, Malaysia time). Same as todayNumber() in src/lib/game.js.
create or replace function public.game_day()
returns int
language sql
stable
set search_path = ''
as $$
  select (((now() at time zone 'Asia/Kuala_Lumpur')::date - date '2026-12-08') + 1);
$$;

-- Answer keys are what keyify() in src/lib/match.js makes: lowercase a-z, 0-9 and single spaces.
create or replace function public.keys_ok(k text[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select cardinality(k) between 1 and 60
     and not exists (select 1 from unnest(k) x where x !~ '^[a-z0-9]+( [a-z0-9]+)*$' or char_length(x) > 120);
$$;

-- ---------- prompts ----------

create table if not exists public.prompts (
  id            text primary key,
  q             text        not null,
  strip         text[]      not null default '{}',   -- words ignored when matching (keyify)
  cat           text,                                -- topic, src/lib/categories.js
  since         int         not null default (public.game_day() + 2), -- day it joins the schedule
  hidden        boolean     not null default false,  -- "Padam soalan": out of the game, file kept
  source        text        not null default 'manual', -- 'script' (builder output) | 'manual'
  created_at    timestamptz not null default now(),
  created_by    uuid        default auth.uid(),
  updated_at    timestamptz not null default now(),  -- bumped by any change to it or its answers
  updated_by    uuid        default auth.uid(),
  published_at  timestamptz,                         -- last time its file went to Storage
  constraint prompts_id_chk     check (id ~ '^[a-z0-9-]{1,48}$'),
  constraint prompts_q_chk      check (char_length(btrim(q)) between 5 and 200),
  constraint prompts_cat_chk    check (cat is null or cat ~ '^[a-z]{1,20}$'),
  constraint prompts_strip_chk  check (cardinality(strip) <= 30),
  constraint prompts_since_chk  check (since between 1 and 100000),
  constraint prompts_source_chk check (source in ('script', 'manual'))
);

-- ---------- answers ----------

create table if not exists public.answers (
  id          bigint generated always as identity primary key,
  prompt_id   text        not null references public.prompts (id) on update cascade on delete cascade,
  name        text        not null,
  keys        text[]      not null,                -- every accepted spelling, already keyified
  tier        smallint    not null default 60,     -- rank hint; the published tier is worked out
  pinned      boolean     not null default false,  -- tier set by hand: published exactly as set
  fact        text,
  example     text,                                -- peribahasa that uses it (game shows this instead of fact)
  pos         double precision not null default 0, -- list order within its tier (most common first)
  source      text        not null default 'manual', -- 'script' | 'manual'
  edited      boolean     not null default false,  -- touched in the admin: db_sync leaves it alone
  deleted     boolean     not null default false,  -- "Buang": kept so db_sync doesn't bring it back
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  uuid        default auth.uid(),
  constraint answers_name_chk    check (char_length(btrim(name)) between 1 and 120),
  constraint answers_keys_chk    check (public.keys_ok(keys)),
  constraint answers_tier_chk    check (tier in (10, 30, 60, 85, 100)),
  constraint answers_fact_chk    check (fact is null or char_length(fact) <= 400),
  constraint answers_example_chk check (example is null or char_length(example) <= 200),
  constraint answers_source_chk  check (source in ('script', 'manual'))
);

create unique index if not exists answers_name_uq on public.answers (prompt_id, lower(name)) where not deleted;
create index if not exists answers_prompt_idx on public.answers (prompt_id);

-- ---------- schedule (pinned daily slots, was "_schedule" in overrides.json) ----------

create table if not exists public.schedule (
  day         int primary key check (day between 1 and 100000),
  slots       text[] not null check (cardinality(slots) <= 7), -- prompt id or null (= auto)
  updated_at  timestamptz not null default now(),
  updated_by  uuid default auth.uid()
);

-- ---------- history ----------

create table if not exists public.revisions (
  id          bigint generated always as identity primary key,
  at          timestamptz not null default now(),
  by          uuid,                     -- null = a script with the service key
  tbl         text        not null,
  row_id      text        not null,
  prompt_id   text,
  action      text        not null,     -- INSERT | UPDATE | DELETE
  old         jsonb,
  new         jsonb
);
create index if not exists revisions_prompt_idx on public.revisions (prompt_id, at desc);

create or replace function public.log_revision()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  o jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  n jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  r jsonb := coalesce(n, o);
begin
  -- publishing only stamps published_at: not a content change
  if tg_op = 'UPDATE' and (o - 'published_at' - 'updated_at' - 'updated_by') = (n - 'published_at' - 'updated_at' - 'updated_by') then
    return null;
  end if;
  insert into public.revisions (by, tbl, row_id, prompt_id, action, old, new)
  values (
    auth.uid(), tg_table_name,
    coalesce(r ->> 'id', r ->> 'day'),
    case tg_table_name when 'prompts' then r ->> 'id' when 'answers' then r ->> 'prompt_id' end,
    tg_op, o, n
  );
  return null;
end;
$$;

-- Stamp who/when on every write, and mark an answer as edited by hand when a person (not a
-- script) changes it, so db_sync.mjs never overwrites it.
create or replace function public.stamp()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_table_name = 'prompts' and (to_jsonb(new) - 'published_at' - 'updated_at' - 'updated_by') = (to_jsonb(old) - 'published_at' - 'updated_at' - 'updated_by')
     and new.updated_at = old.updated_at then
    return new; -- only published_at changed
  end if;
  new.updated_at := now();
  new.updated_by := auth.uid();
  if tg_table_name = 'answers' and auth.uid() is not null then
    new.edited := true;
  end if;
  return new;
end;
$$;

-- Any answer change makes its prompt "changed since published".
create or replace function public.touch_prompt()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.prompts set updated_at = now(), updated_by = auth.uid()
  where id in (select distinct prompt_id from changed);
  return null;
end;
$$;

drop trigger if exists prompts_stamp on public.prompts;
create trigger prompts_stamp before update on public.prompts for each row execute function public.stamp();
drop trigger if exists answers_stamp on public.answers;
create trigger answers_stamp before update on public.answers for each row execute function public.stamp();
drop trigger if exists schedule_stamp on public.schedule;
create trigger schedule_stamp before update on public.schedule for each row execute function public.stamp();

drop trigger if exists prompts_log on public.prompts;
create trigger prompts_log after insert or update or delete on public.prompts for each row execute function public.log_revision();
drop trigger if exists answers_log on public.answers;
create trigger answers_log after insert or update or delete on public.answers for each row execute function public.log_revision();
drop trigger if exists schedule_log on public.schedule;
create trigger schedule_log after insert or update or delete on public.schedule for each row execute function public.log_revision();

drop trigger if exists answers_touch_ins on public.answers;
create trigger answers_touch_ins after insert on public.answers referencing new table as changed for each statement execute function public.touch_prompt();
drop trigger if exists answers_touch_upd on public.answers;
create trigger answers_touch_upd after update on public.answers referencing new table as changed for each statement execute function public.touch_prompt();

-- ---------- RLS ----------

alter table public.prompts   enable row level security;
alter table public.answers   enable row level security;
alter table public.schedule  enable row level security;
alter table public.revisions enable row level security;

revoke all on public.prompts, public.answers, public.schedule, public.revisions from anon, authenticated;
grant select, insert, update on public.prompts, public.answers to authenticated;
grant select, insert, update, delete on public.schedule to authenticated;
grant select on public.revisions to authenticated;
-- No delete on prompts/answers for anyone signed in: "delete" is hidden/deleted = true, so it can
-- always be undone and the history stays whole.

drop policy if exists prompts_admin on public.prompts;
create policy prompts_admin on public.prompts for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
drop policy if exists answers_admin on public.answers;
create policy answers_admin on public.answers for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
drop policy if exists schedule_admin on public.schedule;
create policy schedule_admin on public.schedule for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
drop policy if exists revisions_admin on public.revisions;
create policy revisions_admin on public.revisions for select to authenticated using ((select public.is_admin()));

-- ---------- writes that must be all-or-nothing ----------

-- Save one answer (p_id null = new). Its keys win: they are taken off any other answer of the
-- same prompt, like added aliases did in overrides.py. Returns the answer id.
create or replace function public.save_answer(
  p_prompt text, p_id bigint, p_name text, p_keys text[], p_tier smallint, p_pinned boolean,
  p_fact text, p_pos double precision default null
) returns bigint
language plpgsql
security invoker -- RLS applies: only admins get through
set search_path = ''
as $$
declare
  k text[] := array(select distinct x from unnest(p_keys) x where x <> '' order by 1);
  rid bigint;
begin
  if not public.is_admin() then raise exception 'not admin'; end if;
  if p_id is null then
    insert into public.answers (prompt_id, name, keys, tier, pinned, fact, pos, source, edited)
    values (p_prompt, btrim(p_name), k, p_tier, p_pinned, nullif(btrim(coalesce(p_fact, '')), ''),
            coalesce(p_pos, (select coalesce(max(pos), 0) + 1 from public.answers where prompt_id = p_prompt)),
            'manual', true)
    returning id into rid;
  else
    update public.answers
    set name = btrim(p_name), keys = k, tier = p_tier, pinned = p_pinned,
        fact = case when example is not null then fact else nullif(btrim(coalesce(p_fact, '')), '') end,
        pos = coalesce(p_pos, pos), deleted = false
    where id = p_id and prompt_id = p_prompt
    returning id into rid;
    if rid is null then raise exception 'answer not found'; end if;
  end if;
  -- take these keys off the other answers; one left with no keys can't be typed, so it goes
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
revoke all on function public.save_answer(text, bigint, text, text[], smallint, boolean, text, double precision) from public, anon;
grant execute on function public.save_answer(text, bigint, text, text[], smallint, boolean, text, double precision) to authenticated;

-- "Tampal senarai": this list (most common first) becomes the whole answer set. p_ids are
-- existing answers in order, p_new are new names (placed where they were in the list, given
-- by p_new_at = index in the full list), p_new_keys their keys joined with '|'. Answers not
-- listed are deleted (soft). Tiers come from p_tiers (the shape for that order) and stop
-- being pinned.
create or replace function public.paste_order(
  p_prompt text, p_ids bigint[], p_new text[], p_new_keys text[], p_new_at int[], p_tiers smallint[]
) returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  i int;
  n int := cardinality(p_ids) + cardinality(p_new);
  at_new int := 1;
  at_old int := 1;
begin
  if not public.is_admin() then raise exception 'not admin'; end if;
  if cardinality(p_tiers) <> n or cardinality(p_new_keys) <> cardinality(p_new) or cardinality(p_new_at) <> cardinality(p_new) then
    raise exception 'bad paste';
  end if;
  update public.answers set deleted = true
  where prompt_id = p_prompt and not deleted and id <> all (p_ids);
  for i in 0 .. n - 1 loop
    if at_new <= cardinality(p_new) and p_new_at[at_new] = i then
      insert into public.answers (prompt_id, name, keys, tier, pinned, pos, source, edited)
      values (p_prompt, btrim(p_new[at_new]), string_to_array(p_new_keys[at_new], '|'), p_tiers[i + 1], false, i, 'manual', true);
      at_new := at_new + 1;
    else
      update public.answers set tier = p_tiers[i + 1], pinned = false, pos = i
      where id = p_ids[at_old] and prompt_id = p_prompt;
      at_old := at_old + 1;
    end if;
  end loop;
end;
$$;
revoke all on function public.paste_order(text, bigint[], text[], text[], int[], smallint[]) from public, anon;
grant execute on function public.paste_order(text, bigint[], text[], text[], int[], smallint[]) to authenticated;

-- ---------- Storage: the files players read ----------
-- Public bucket "data": index.json and p/<id>.json. Anyone can read (that's the game). Only
-- admins can write, and only those two kinds of name, as JSON, up to 1 MB each.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('data', 'data', true, 1048576, array['application/json'])
on conflict (id) do update set public = true, file_size_limit = 1048576, allowed_mime_types = array['application/json'];

drop policy if exists data_admin_insert on storage.objects;
create policy data_admin_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'data' and (select public.is_admin()) and (name = 'index.json' or name ~ '^p/[a-z0-9-]{1,48}\.json$'));
drop policy if exists data_admin_update on storage.objects;
create policy data_admin_update on storage.objects for update to authenticated
  using (bucket_id = 'data' and (select public.is_admin()))
  with check (bucket_id = 'data' and (select public.is_admin()) and (name = 'index.json' or name ~ '^p/[a-z0-9-]{1,48}\.json$'));
-- upsert needs to see the row it replaces
drop policy if exists data_admin_select on storage.objects;
create policy data_admin_select on storage.objects for select to authenticated
  using (bucket_id = 'data' and (select public.is_admin()));

-- Answers per prompt, for index.json. Admins only (RLS on answers applies).
create or replace function public.answer_counts()
returns table (prompt_id text, n bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select prompt_id, count(*) from public.answers where not deleted group by prompt_id;
$$;
revoke all on function public.answer_counts() from public, anon;
grant execute on function public.answer_counts() to authenticated;
