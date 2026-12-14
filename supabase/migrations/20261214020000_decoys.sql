-- Tekalahh: decoys (Cho, 2026-12-14). A guess people often give that is NOT a valid answer, with
-- a fact saying why, e.g. "Kopi Kenangan" for a Malaysian-brand question: "asal Indonesia". The
-- game shows the fact instead of "tiada dalam senarai"; no points, the timer keeps running.
--
-- Own table, not a flag on answers: every older reader of answers (the deployed admin, the AI
-- auto-accept publish, db_sync) would otherwise publish a decoy as a real answer. Published into
-- each prompt file as "x": [{n, k, f}] by src/lib/publish.js.
-- Same access as answers: admins through RLS, the service key for scripts, nothing for anon.

create table if not exists public.decoys (
  id          bigint generated always as identity primary key,
  prompt_id   text        not null references public.prompts (id) on update cascade on delete cascade,
  name        text        not null,
  keys        text[]      not null,                -- keyified, like answers.keys
  fact        text        not null,                -- why it doesn't count (BM), shown to the player
  deleted     boolean     not null default false,  -- soft delete, like answers
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  uuid        default auth.uid(),
  constraint decoys_name_chk check (char_length(btrim(name)) between 1 and 120),
  constraint decoys_keys_chk check (public.keys_ok(keys)),
  constraint decoys_fact_chk check (char_length(btrim(fact)) between 5 and 200)
);

create unique index if not exists decoys_name_uq on public.decoys (prompt_id, lower(name)) where not deleted;
create index if not exists decoys_prompt_idx on public.decoys (prompt_id);

-- history: prompt_id for any table that has one (decoys now too)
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
    case when tg_table_name = 'prompts' then r ->> 'id' else r ->> 'prompt_id' end,
    tg_op, o, n
  );
  return null;
end;
$$;

drop trigger if exists decoys_stamp on public.decoys;
create trigger decoys_stamp before update on public.decoys for each row execute function public.stamp();
drop trigger if exists decoys_log on public.decoys;
create trigger decoys_log after insert or update or delete on public.decoys for each row execute function public.log_revision();
-- a decoy change makes its prompt "changed since published"
drop trigger if exists decoys_touch_ins on public.decoys;
create trigger decoys_touch_ins after insert on public.decoys referencing new table as changed for each statement execute function public.touch_prompt();
drop trigger if exists decoys_touch_upd on public.decoys;
create trigger decoys_touch_upd after update on public.decoys referencing new table as changed for each statement execute function public.touch_prompt();

alter table public.decoys enable row level security;
revoke all on public.decoys from anon, authenticated, public;
grant select, insert, update on public.decoys to authenticated;
drop policy if exists decoys_admin on public.decoys;
create policy decoys_admin on public.decoys for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
