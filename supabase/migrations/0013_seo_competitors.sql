-- HTG Marketing Hub: competitor grading in the SEO area (other websites graded with the same audit as the store,
-- compared side by side, with saved AI takeaways). Run once in the Supabase SQL editor, after 0006. Safe to run again.
-- Same access model as the other team tables: any signed-in user can read/write, anon can do nothing.

-- ---------------------------------------------------------------- seo_competitors
-- The websites the team wants to compare against. One row per site (its https origin).
create table if not exists public.seo_competitors (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  site_url text not null check (char_length(site_url) between 1 and 300),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create unique index if not exists seo_competitors_site_idx on public.seo_competitors (site_url);

-- ---------------------------------------------------------------- seo_competitor_audits
-- One row per grading run of a competitor. The same columns as seo_audits (the same resumable crawl), plus the
-- competitor it belongs to and the saved AI takeaways. The app keeps the newest 3 runs per competitor.
-- Takeaways are written only when someone presses the button, and reused while neither audit changed
-- (takeaways_hash is the hash of the comparison the model was given).
create table if not exists public.seo_competitor_audits (
  id uuid primary key default gen_random_uuid(),
  competitor_id uuid not null references public.seo_competitors (id) on delete cascade,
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
  version integer not null default 0,
  lease_until timestamptz,
  takeaways jsonb,
  takeaways_hash text check (takeaways_hash is null or char_length(takeaways_hash) <= 128),
  takeaways_usage_id uuid,
  takeaways_at timestamptz,
  takeaways_by_name text check (takeaways_by_name is null or char_length(takeaways_by_name) <= 120),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  updated_at timestamptz not null default now()
);

create index if not exists seo_competitor_audits_competitor_idx on public.seo_competitor_audits (competitor_id, started_at desc);

drop trigger if exists seo_competitor_audits_updated_at on public.seo_competitor_audits;
create trigger seo_competitor_audits_updated_at
before update on public.seo_competitor_audits
for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------- RLS: team full access, anon nothing
alter table public.seo_competitors enable row level security;
alter table public.seo_competitor_audits enable row level security;

drop policy if exists "team full access" on public.seo_competitors;
create policy "team full access" on public.seo_competitors for all to authenticated using (true) with check (true);
drop policy if exists "team full access" on public.seo_competitor_audits;
create policy "team full access" on public.seo_competitor_audits for all to authenticated using (true) with check (true);

revoke all on public.seo_competitors, public.seo_competitor_audits from anon;
grant select, insert, update, delete on public.seo_competitors, public.seo_competitor_audits to authenticated;

notify pgrst, 'reload schema';
