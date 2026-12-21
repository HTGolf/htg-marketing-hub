-- Team observations only. Video files stay on the editor's device.
create table if not exists public.studio_research (
 id uuid primary key default gen_random_uuid(),
 data jsonb not null check (jsonb_typeof(data) = 'object' and octet_length(data::text) <= 16000),
 created_at timestamptz not null default now()
);
alter table public.studio_research enable row level security;
drop policy if exists "team access" on public.studio_research;
create policy "team access" on public.studio_research for all to authenticated using (true) with check (true);
revoke all on public.studio_research from anon;
grant select,insert,update,delete on public.studio_research to authenticated;
notify pgrst, 'reload schema';
