-- HTG Marketing Hub: SEO area (site audits, tracked AI-search questions, press releases and backlinks).
-- Run once in the Supabase SQL editor, after 0001 to 0005. Safe to run again.
-- Same access model as the other team tables: any signed-in user can read/write, anon can do nothing.

-- ---------------------------------------------------------------- seo_audits
-- One row per audit run. While running, `state` holds the resumable crawl state; when done it is cleared
-- and the results live in summary/issues/pages/site. The app keeps the newest 20 runs.
create table if not exists public.seo_audits (
  id uuid primary key default gen_random_uuid(),
  status text not null default 'running' check (status in ('running', 'done', 'failed')),
  site_url text not null,
  phase text check (phase is null or phase in ('site', 'pages', 'links', 'finalize')),
  pages_done integer not null default 0,
  pages_planned integer not null default 0,
  score integer check (score is null or score between 0 and 100),
  summary jsonb,
  issues jsonb,
  pages jsonb,
  site jsonb,
  state jsonb,
  error text,
  -- Optimistic lock so two browser tabs can't run the same step at once.
  version integer not null default 0,
  lease_until timestamptz,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  updated_at timestamptz not null default now()
);

create index if not exists seo_audits_started_idx on public.seo_audits (started_at desc);

drop trigger if exists seo_audits_updated_at on public.seo_audits;
create trigger seo_audits_updated_at
before update on public.seo_audits
for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------- tracked AI-search questions
create table if not exists public.seo_questions (
  id uuid primary key default gen_random_uuid(),
  question text not null check (char_length(question) between 1 and 300),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.seo_question_results (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.seo_questions (id) on delete cascade,
  checked_on date not null,
  engine text not null check (engine in ('ChatGPT', 'Google AI Overviews', 'Gemini', 'Perplexity', 'Claude', 'Copilot', 'Other')),
  mentioned boolean not null,
  notes text not null default '' check (char_length(notes) <= 1000),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists seo_question_results_question_idx on public.seo_question_results (question_id, checked_on desc);

-- ---------------------------------------------------------------- press releases (drafted here, submitted by hand)
create table if not exists public.seo_press_releases (
  id uuid primary key default gen_random_uuid(),
  item_id uuid references public.marketing_items (id) on delete set null,
  topic text not null default '' check (char_length(topic) <= 2000),
  headline text not null default '' check (char_length(headline) <= 300),
  subheadline text not null default '' check (char_length(subheadline) <= 500),
  dateline text not null default '' check (char_length(dateline) <= 200),
  body text not null default '' check (char_length(body) <= 20000),
  boilerplate text not null default '' check (char_length(boilerplate) <= 3000),
  contact text not null default '' check (char_length(contact) <= 1000),
  -- [{ "text": "...", "url": "https://..." }]
  anchors jsonb not null default '[]'::jsonb,
  -- ["...", ...]
  keywords jsonb not null default '[]'::jsonb,
  status text not null default 'draft' check (status in ('draft', 'submitted', 'published')),
  submitted_on date,
  cost_usd numeric(10, 2) check (cost_usd is null or cost_usd >= 0),
  package_name text not null default '' check (char_length(package_name) <= 200),
  report_url text not null default '' check (char_length(report_url) <= 1000),
  drafted_at timestamptz,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists seo_press_releases_created_idx on public.seo_press_releases (created_at desc);

drop trigger if exists seo_press_releases_updated_at on public.seo_press_releases;
create trigger seo_press_releases_updated_at
before update on public.seo_press_releases
for each row execute function public.set_updated_at();

create table if not exists public.seo_backlinks (
  id uuid primary key default gen_random_uuid(),
  press_id uuid not null references public.seo_press_releases (id) on delete cascade,
  url text not null check (char_length(url) <= 2000),
  outlet text not null default '' check (char_length(outlet) <= 200),
  found_on date,
  dofollow text not null default 'unknown' check (dofollow in ('yes', 'no', 'unknown')),
  check_status text not null default 'unchecked' check (check_status in ('unchecked', 'live', 'no_link', 'gone', 'error', 'refused')),
  check_rel text,
  check_detail text,
  checked_at timestamptz,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists seo_backlinks_press_idx on public.seo_backlinks (press_id, created_at);

-- ---------------------------------------------------------------- RLS: team full access, anon nothing
alter table public.seo_audits enable row level security;
alter table public.seo_questions enable row level security;
alter table public.seo_question_results enable row level security;
alter table public.seo_press_releases enable row level security;
alter table public.seo_backlinks enable row level security;

drop policy if exists "team full access" on public.seo_audits;
create policy "team full access" on public.seo_audits for all to authenticated using (true) with check (true);
drop policy if exists "team full access" on public.seo_questions;
create policy "team full access" on public.seo_questions for all to authenticated using (true) with check (true);
drop policy if exists "team full access" on public.seo_question_results;
create policy "team full access" on public.seo_question_results for all to authenticated using (true) with check (true);
drop policy if exists "team full access" on public.seo_press_releases;
create policy "team full access" on public.seo_press_releases for all to authenticated using (true) with check (true);
drop policy if exists "team full access" on public.seo_backlinks;
create policy "team full access" on public.seo_backlinks for all to authenticated using (true) with check (true);
-- No policies for anon: with RLS enabled, anon can do nothing.

revoke all on public.seo_audits, public.seo_questions, public.seo_question_results, public.seo_press_releases, public.seo_backlinks from anon;
grant select, insert, update, delete on public.seo_audits, public.seo_questions, public.seo_question_results,
  public.seo_press_releases, public.seo_backlinks to authenticated;

-- Make PostgREST pick up the new tables straight away.
notify pgrst, 'reload schema';
