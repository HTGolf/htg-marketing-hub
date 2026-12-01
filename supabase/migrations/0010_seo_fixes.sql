-- HTG Marketing Hub: acting on the site audit (the fix list, ticks, Fix in Shopify with Undo, saved AI drafts).
-- Run once in the Supabase SQL editor, after 0001 to 0009. Safe to run again.
-- Same access model as the other team tables: any signed-in user can read/write, anon can do nothing.
--
-- Without this script the fix list and its downloads still work; ticking items off, Fix and Draft say to run it.

-- ---------------------------------------------------------------- seo_fix_changes
-- The audit log of every change the hub made in Shopify: one row per Approve (action 'apply') and per Undo
-- (action 'undo', pointing at the change it reverses). The row is claimed before Shopify is called, keyed by the
-- browser's idempotency key (unique), so a double click or a retried request can never change the store twice.
create table if not exists public.seo_fix_changes (
  id uuid primary key default gen_random_uuid(),
  idempotency_key uuid not null,
  action text not null default 'apply' check (action in ('apply', 'undo')),
  -- For an undo: the change it reverses.
  undo_of uuid references public.seo_fix_changes (id) on delete set null,
  -- The audited site (SEO_SITE_URL origin) and the page the change was made for.
  site_url text not null check (char_length(site_url) between 1 and 300),
  page_url text not null check (char_length(page_url) between 1 and 2000),
  -- What was changed in Shopify.
  resource_type text not null check (resource_type in ('product', 'collection', 'page', 'article')),
  resource_id text not null check (char_length(resource_id) between 1 and 200),
  resource_title text check (resource_title is null or char_length(resource_title) <= 500),
  field text not null check (field in ('seo_title', 'seo_description', 'image_alt')),
  -- Image alt text only: the media, collection image or article image id.
  image_id text check (image_id is null or char_length(image_id) <= 200),
  old_value text not null default '' check (char_length(old_value) <= 5000),
  new_value text not null default '' check (char_length(new_value) <= 5000),
  -- 'applying' while the call to Shopify is in flight, then 'applied' or 'failed'.
  status text not null default 'applying' check (status in ('applying', 'applied', 'failed')),
  error text check (error is null or char_length(error) <= 1000),
  applied_by uuid default auth.uid() references auth.users (id) on delete set null,
  applied_by_name text check (applied_by_name is null or char_length(applied_by_name) <= 120),
  -- Set on an applied change once an undo of it was applied.
  undone_at timestamptz,
  undone_by_name text check (undone_by_name is null or char_length(undone_by_name) <= 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists seo_fix_changes_idempotency_key_idx on public.seo_fix_changes (idempotency_key);
create index if not exists seo_fix_changes_created_idx on public.seo_fix_changes (created_at desc);
create index if not exists seo_fix_changes_resource_idx on public.seo_fix_changes (resource_id, field, created_at desc);

-- ---------------------------------------------------------------- seo_fix_ticks
-- "Done" ticks on the fix list, per site, by issue and page. The next audit shows each as confirmed fixed (gone)
-- or still present. Unticking deletes the row.
create table if not exists public.seo_fix_ticks (
  id uuid primary key default gen_random_uuid(),
  site_url text not null check (char_length(site_url) between 1 and 300),
  issue_code text not null check (char_length(issue_code) between 1 and 80),
  page_url text not null check (char_length(page_url) between 1 and 2000),
  ticked_by uuid default auth.uid() references auth.users (id) on delete set null,
  ticked_by_name text check (ticked_by_name is null or char_length(ticked_by_name) <= 120),
  ticked_at timestamptz not null default now()
);

create unique index if not exists seo_fix_ticks_unique_idx on public.seo_fix_ticks (site_url, issue_code, page_url);

-- ---------------------------------------------------------------- seo_fix_drafts
-- AI drafts (written only when someone presses Draft or Draft all), saved so they are never regenerated for the
-- same content. One per Shopify resource and field. `draft` is {"text": "..."} for a title or description and
-- {"alts": {"<image id>": "..."}} for image alt text. `source_hash` is a hash of the store content it was written
-- from. A draft only fills the box in the Fix panel: nothing is applied without a person's Approve.
create table if not exists public.seo_fix_drafts (
  id uuid primary key default gen_random_uuid(),
  resource_id text not null check (char_length(resource_id) between 1 and 200),
  field text not null check (field in ('seo_title', 'seo_description', 'image_alt')),
  resource_type text not null check (resource_type in ('product', 'collection', 'page', 'article')),
  page_url text not null check (char_length(page_url) between 1 and 2000),
  draft jsonb not null,
  source_hash text not null check (char_length(source_hash) <= 128),
  usage_id uuid references public.ai_usage (id) on delete set null,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_by_name text check (created_by_name is null or char_length(created_by_name) <= 120),
  created_at timestamptz not null default now()
);

create unique index if not exists seo_fix_drafts_unique_idx on public.seo_fix_drafts (resource_id, field);

-- ---------------------------------------------------------------- RLS: the team, never anon
alter table public.seo_fix_changes enable row level security;
alter table public.seo_fix_ticks enable row level security;
alter table public.seo_fix_drafts enable row level security;

drop policy if exists "team full access" on public.seo_fix_changes;
create policy "team full access" on public.seo_fix_changes for all to authenticated using (true) with check (true);
drop policy if exists "team full access" on public.seo_fix_ticks;
create policy "team full access" on public.seo_fix_ticks for all to authenticated using (true) with check (true);
drop policy if exists "team full access" on public.seo_fix_drafts;
create policy "team full access" on public.seo_fix_drafts for all to authenticated using (true) with check (true);
-- No policies for anon: with RLS enabled, anon can do nothing.

revoke all on public.seo_fix_changes from anon;
revoke all on public.seo_fix_ticks from anon;
revoke all on public.seo_fix_drafts from anon;
grant select, insert, update, delete on public.seo_fix_changes to authenticated;
grant select, insert, update, delete on public.seo_fix_ticks to authenticated;
grant select, insert, update, delete on public.seo_fix_drafts to authenticated;

-- Make PostgREST pick up the new tables straight away.
notify pgrst, 'reload schema';
