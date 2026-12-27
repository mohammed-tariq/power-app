-- Sabr Mail: emails the user's own Google Apps Script sends in (reading list + inbox headers).
-- Written only by the `mail-ingest` edge function (service role). The app reads its own rows.
-- Run once in SQL Editor after 0003_search_path.sql.

create table if not exists public.mail_items (
  user_id uuid not null references auth.users (id) on delete cascade,
  msg_id text not null,            -- Gmail message id (hex)
  thread_id text not null,         -- Gmail thread id (hex), for the "open in Gmail" link
  kind text not null check (kind in ('read', 'inbox')),
  from_name text,
  from_addr text,
  subject text,
  sent_at timestamptz not null,
  snippet text,                    -- first ~300 chars, for inbox triage
  body text,                       -- reading only: trimmed plain text, cleared after 21 days
  post_url text,                   -- reading only: the post's web link when the email has one
  created_at timestamptz not null default now(),
  primary key (user_id, msg_id)
);

create index if not exists mail_items_user_created on public.mail_items (user_id, created_at);

alter table public.mail_items enable row level security;

drop policy if exists "read own mail items" on public.mail_items;
create policy "read own mail items" on public.mail_items
  for select using (user_id = auth.uid());

revoke all on public.mail_items from anon, authenticated;
grant select on public.mail_items to authenticated;
grant select, insert, update, delete on public.mail_items to service_role;
