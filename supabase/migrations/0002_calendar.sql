-- HTG Marketing Hub: marketing calendar.
-- Run once in the Supabase SQL editor, after 0001_init.sql.
-- Same access model as 0001: any authenticated user can read/write, anon can do nothing.
-- Shoot dates are not stored here: the app derives them from marketing_items.shoot_date.

create table if not exists public.calendar_entries (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  channel text not null check (channel in (
    'Social ads', 'Google and search ads', 'TV ads', 'Email', 'Organic social', 'Other promotion'
  )),
  start_date date not null,
  end_date date null check (end_date is null or end_date >= start_date),
  status text not null default 'Planned' check (status in ('Planned', 'Live', 'Done')),
  notes text,
  item_id uuid null references public.marketing_items (id) on delete set null,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists calendar_entries_start_date_idx on public.calendar_entries (start_date);
create index if not exists calendar_entries_item_id_idx on public.calendar_entries (item_id);

drop trigger if exists calendar_entries_updated_at on public.calendar_entries;
create trigger calendar_entries_updated_at
before update on public.calendar_entries
for each row execute function public.set_updated_at();

alter table public.calendar_entries enable row level security;

drop policy if exists "team full access" on public.calendar_entries;
create policy "team full access" on public.calendar_entries
  for all to authenticated using (true) with check (true);
-- No policies for anon: with RLS enabled, anon can do nothing.

revoke all on public.calendar_entries from anon;
grant select, insert, update, delete on public.calendar_entries to authenticated;

-- Make PostgREST pick up the new table straight away.
notify pgrst, 'reload schema';
