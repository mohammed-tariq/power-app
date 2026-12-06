-- Power App cloud sync.
--
-- The phone keeps its SQLite database (offline use); every row change is mirrored here as
-- one JSON document per (table, primary key). Rows are private to their owner via RLS.
-- Run this once in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.

create table if not exists public.sync_rows (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  tbl text not null,            -- local table name, or 'kv' for app settings
  pk text not null,             -- local primary key ("id", or "a|b" for composite keys)
  data jsonb,                   -- the row as JSON; null when deleted
  deleted boolean not null default false,
  client_changed_at bigint,     -- when the phone made the change (ms)
  updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, tbl, pk)
);

create index if not exists sync_rows_user_updated on public.sync_rows (user_id, updated_at);

-- Server time on every write: devices pull "everything changed after my last cursor".
create or replace function public.sync_rows_touch()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := clock_timestamp();
  return new;
end;
$$;

drop trigger if exists sync_rows_touch on public.sync_rows;
create trigger sync_rows_touch
  before insert or update on public.sync_rows
  for each row execute function public.sync_rows_touch();

-- Newer projects don't auto-grant SQL-created tables to API roles. Signed-in users get table
-- access; RLS below still limits each of them to their own rows. `anon` gets nothing.
grant select, insert, update, delete on public.sync_rows to authenticated;
revoke all on public.sync_rows from anon;

alter table public.sync_rows enable row level security;

drop policy if exists "own rows: read" on public.sync_rows;
create policy "own rows: read" on public.sync_rows
  for select using (user_id = auth.uid());

drop policy if exists "own rows: insert" on public.sync_rows;
create policy "own rows: insert" on public.sync_rows
  for insert with check (user_id = auth.uid());

drop policy if exists "own rows: update" on public.sync_rows;
create policy "own rows: update" on public.sync_rows
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "own rows: delete" on public.sync_rows;
create policy "own rows: delete" on public.sync_rows
  for delete using (user_id = auth.uid());
