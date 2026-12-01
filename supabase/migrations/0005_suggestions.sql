-- HTG Marketing Hub: saved AI suggestions ("How to improve").
-- Run once in the Supabase SQL editor, after 0001 to 0004. Safe to run again.
-- Same access model as the other team tables: any signed-in user can read/write, anon can do nothing.
--
-- One row per (scope, scope_key), e.g. ('home', '30d|previous'), ('item', '<item id>'), ('calendar', 'upcoming').
-- Pages only ever read this table. A new row (or a replacement) is written only when someone asks for
-- suggestions, and input_hash records exactly which data they were written from, so the page can say
-- "data has changed" without calling the model.

create table if not exists public.ai_suggestions (
  id uuid primary key default gen_random_uuid(),
  scope text not null check (char_length(scope) between 1 and 40),
  scope_key text not null check (char_length(scope_key) between 1 and 200),
  -- sha256 of the compact input summary the suggestions were written from.
  input_hash text not null check (char_length(input_hash) between 1 and 128),
  -- [{ title, why, action, impact: 'high' | 'medium' | 'low' }]
  suggestions jsonb not null default '[]'::jsonb check (jsonb_typeof(suggestions) = 'array'),
  -- Set when the model said there was too little data to advise.
  note text check (note is null or char_length(note) <= 600),
  model text not null,
  usage_id uuid references public.ai_usage (id) on delete set null,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  -- Display name at the time ("sam" from sam@…), so the page can say who without reading auth.users.
  created_by_name text check (created_by_name is null or char_length(created_by_name) <= 120),
  created_at timestamptz not null default now(),
  unique (scope, scope_key)
);

alter table public.ai_suggestions add column if not exists note text;
alter table public.ai_suggestions add column if not exists created_by_name text;

create index if not exists ai_suggestions_scope_created_idx on public.ai_suggestions (scope, created_at desc);

alter table public.ai_suggestions enable row level security;

drop policy if exists "team full access" on public.ai_suggestions;
create policy "team full access" on public.ai_suggestions
  for all to authenticated using (true) with check (true);
-- No policies for anon: with RLS enabled, anon can do nothing.

revoke all on public.ai_suggestions from anon;
grant select, insert, update, delete on public.ai_suggestions to authenticated;

-- Make PostgREST pick up the new table straight away.
notify pgrst, 'reload schema';
