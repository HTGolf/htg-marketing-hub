-- HTG Marketing Hub: agents (in-depth jobs, schedules, budgets, approvals).
-- Run once in the Supabase SQL editor, after 0001 to 0005. Safe to run again. (0006 is reserved for the SEO area.)
-- Same access model as the other team tables: any signed-in user can read/write, anon can do nothing.
-- Agent definitions (name, job, instructions, tools) live in code; only per-agent settings and run records live here.
-- Scheduled runs use the service role key on the server, which bypasses row level security by design.

-- ---------------------------------------------------------------- per-agent settings
create table if not exists public.agent_settings (
  agent_id text primary key check (char_length(agent_id) between 1 and 40),
  enabled boolean not null default true,
  -- 'off' | 'daily' | 'weekly' (weekday 0 = Sunday .. 6 = Saturday, America/Los_Angeles).
  schedule text not null default 'off' check (schedule in ('off', 'daily', 'weekly')),
  weekday smallint check (weekday is null or weekday between 0 and 6),
  monthly_budget_usd numeric(12, 2) not null default 5 check (monthly_budget_usd >= 0),
  -- When the schedule was last changed: a new schedule starts from its next slot, it never back-fills.
  schedule_set_at timestamptz not null default now(),
  updated_by uuid default auth.uid() references auth.users (id) on delete set null,
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- runs
create table if not exists public.agent_runs (
  id uuid primary key default gen_random_uuid(),
  agent_id text not null check (char_length(agent_id) between 1 and 40),
  -- 'manual' (someone pressed a button) or 'schedule' (the daily cron).
  trigger text not null check (trigger in ('manual', 'schedule')),
  status text not null default 'queued'
    check (status in ('queued', 'running', 'waiting', 'done', 'skipped', 'failed', 'budget_reached')),
  item_id uuid references public.marketing_items (id) on delete set null,
  -- The question or job, as asked (manual) or written by the app (schedule).
  task text not null check (char_length(task) between 1 and 8000),
  -- Scheduled runs: sha256 of the agent's scope input. A run with the same hash as the last finished one is skipped.
  input_hash text check (input_hash is null or char_length(input_hash) <= 128),
  -- Compact JSON the run starts from (data, never instructions).
  input jsonb,
  step_count integer not null default 0,
  tokens_used integer not null default 0,
  cost_usd numeric(12, 6) not null default 0,
  -- { summary, findings: [{ title, detail, source }], actions_note }
  report jsonb,
  note text check (note is null or char_length(note) <= 1000),
  model text,
  -- Optimistic concurrency: every claim and save bumps it, so two advances can never run the same step.
  version integer not null default 0,
  lease_until timestamptz,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_by_name text check (created_by_name is null or char_length(created_by_name) <= 120),
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz,
  updated_at timestamptz not null default now()
);

create index if not exists agent_runs_created_idx on public.agent_runs (created_at desc);
create index if not exists agent_runs_agent_created_idx on public.agent_runs (agent_id, created_at desc);

-- ---------------------------------------------------------------- step log (also the replayable conversation)
create table if not exists public.agent_run_steps (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  run_id uuid not null references public.agent_runs (id) on delete cascade,
  -- 'task' (the opening user message), 'assistant' (model output blocks), 'tool_result', 'note' (a log line only).
  role text not null check (role in ('task', 'assistant', 'tool_result', 'note')),
  content jsonb,
  tool_use_id text,
  tool_name text,
  tool_input jsonb,
  -- Plain-language line for the step log ("Read the item's plan").
  label text check (label is null or char_length(label) <= 300),
  is_error boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists agent_run_steps_run_seq_idx on public.agent_run_steps (run_id, seq);

-- ---------------------------------------------------------------- proposed actions (approval first)
create table if not exists public.agent_actions (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.agent_runs (id) on delete cascade,
  agent_id text not null,
  tool_name text not null,
  -- Validated input, stored when proposed. Approve runs exactly this, never anything the browser sends.
  tool_input jsonb not null,
  -- The card the team sees: { title, target, lines: [{ label, from, to }], warning }.
  summary jsonb not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'failed', 'dismissed')),
  result text check (result is null or char_length(result) <= 2000),
  decided_by uuid references auth.users (id) on delete set null,
  decided_by_name text check (decided_by_name is null or char_length(decided_by_name) <= 120),
  decided_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists agent_actions_status_idx on public.agent_actions (status, created_at desc);
create index if not exists agent_actions_run_idx on public.agent_actions (run_id);

-- ---------------------------------------------------------------- ai_usage: which run a call belongs to
alter table public.ai_usage add column if not exists run_id uuid references public.agent_runs (id) on delete set null;
create index if not exists ai_usage_run_idx on public.ai_usage (run_id) where run_id is not null;
create index if not exists ai_usage_agent_created_idx on public.ai_usage (agent, created_at);

-- ---------------------------------------------------------------- RLS: the team, never anon
alter table public.agent_settings enable row level security;
alter table public.agent_runs enable row level security;
alter table public.agent_run_steps enable row level security;
alter table public.agent_actions enable row level security;

drop policy if exists "team full access" on public.agent_settings;
create policy "team full access" on public.agent_settings for all to authenticated using (true) with check (true);
drop policy if exists "team full access" on public.agent_runs;
create policy "team full access" on public.agent_runs for all to authenticated using (true) with check (true);
drop policy if exists "team full access" on public.agent_run_steps;
create policy "team full access" on public.agent_run_steps for all to authenticated using (true) with check (true);
drop policy if exists "team full access" on public.agent_actions;
create policy "team full access" on public.agent_actions for all to authenticated using (true) with check (true);
-- No policies for anon: with RLS enabled, anon can do nothing.

revoke all on public.agent_settings, public.agent_runs, public.agent_run_steps, public.agent_actions from anon;
grant select, insert, update, delete on public.agent_settings, public.agent_runs, public.agent_run_steps, public.agent_actions
  to authenticated;

-- Make PostgREST pick up the new tables straight away.
notify pgrst, 'reload schema';
