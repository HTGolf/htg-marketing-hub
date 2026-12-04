-- HTG Marketing Hub: the slide designer for Instagram posts.
-- Run once in the Supabase SQL editor, after 0008. Safe to run again. (0011 is the media library, if you have it;
-- the two don't depend on each other.)
--
-- 1. instagram_post_media.design: the layers a designed slide was made from (photos, text, shapes, in fractions of
--    the slide), so it can be opened and changed again. The rendered slide itself is the media row's original, so
--    publishing, scheduling and downloading work exactly as for an uploaded photo.
-- 2. instagram_design_templates: saved looks the team reuses for new slides and new posts. Their photos live in
--    the instagram-media bucket under templates/<template id>/.

alter table public.instagram_post_media add column if not exists design jsonb;
alter table public.instagram_post_media drop constraint if exists instagram_post_media_design_size;
alter table public.instagram_post_media add constraint instagram_post_media_design_size
  check (design is null or octet_length(design::text) <= 100000);

create table if not exists public.instagram_design_templates (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  -- The ratio it was designed at ('1:1', '4:5', '1.91:1'); it renders at any of them.
  crop_ratio text not null default '4:5' check (crop_ratio in ('1:1', '4:5', '1.91:1')),
  design jsonb not null check (octet_length(design::text) <= 100000),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_by_name text check (created_by_name is null or char_length(created_by_name) <= 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists instagram_design_templates_created_idx on public.instagram_design_templates (created_at desc);

alter table public.instagram_design_templates enable row level security;
drop policy if exists "team full access" on public.instagram_design_templates;
create policy "team full access" on public.instagram_design_templates for all to authenticated using (true) with check (true);
revoke all on public.instagram_design_templates from anon;
grant select, insert, update, delete on public.instagram_design_templates to authenticated;

notify pgrst, 'reload schema';
