-- Power App AI: per-user provider settings and a usage log.
-- The API key is WRITE-ONLY for the app: signed-in users can set it but never read it back.
-- Only the `ai` edge function (service role) reads it to call the provider.
-- Run once in SQL Editor after 0001_sync.sql.

create table if not exists public.ai_settings (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  provider text not null default 'anthropic',          -- 'anthropic' | 'openai_compatible'
  base_url text,                                       -- openai_compatible only, e.g. https://openrouter.ai/api/v1
  model_fast text not null default 'claude-haiku-5-5', -- quick actions, chat, logging
  model_smart text not null default 'claude-sonnet-5-5', -- reviews, course plans, book analysis
  monthly_cap_usd numeric(8, 2) not null default 5,
  api_key text,                                        -- never selectable by the app
  key_hint text,                                       -- e.g. "…a1b2", shown in Admin
  updated_at timestamptz not null default now()
);

alter table public.ai_settings enable row level security;

drop policy if exists "own ai settings" on public.ai_settings;
create policy "own ai settings" on public.ai_settings
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Column privileges: everything except api_key is readable; all columns writable.
revoke all on public.ai_settings from anon, authenticated;
grant select (user_id, provider, base_url, model_fast, model_smart, monthly_cap_usd, key_hint, updated_at)
  on public.ai_settings to authenticated;
grant insert, update on public.ai_settings to authenticated;

create table if not exists public.ai_usage (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  feature text not null,          -- 'assistant', 'weekly_review', 'book', ...
  model text not null,
  input_tokens integer not null default 0,
  output_tokens integer not null default 0,
  cost_usd numeric(10, 6) not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists ai_usage_user_month on public.ai_usage (user_id, created_at);

alter table public.ai_usage enable row level security;

drop policy if exists "read own ai usage" on public.ai_usage;
create policy "read own ai usage" on public.ai_usage
  for select using (user_id = auth.uid());

-- Users can read their usage; only the edge function (service role) writes it.
revoke all on public.ai_usage from anon, authenticated;
grant select on public.ai_usage to authenticated;

-- The `ai` edge function runs as service_role. Newer projects don't auto-grant new tables to it.
grant select on public.ai_settings to service_role;
grant select, insert on public.ai_usage to service_role;
