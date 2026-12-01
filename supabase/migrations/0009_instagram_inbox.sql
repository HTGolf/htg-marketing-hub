-- HTG Marketing Hub: Instagram inbox (direct messages and comments).
-- Run once in the Supabase SQL editor, after 0001 to 0008. Safe to run again.
-- Same access model as the other team tables: any signed-in user can read/write, anon can do nothing.
--
-- Customers' messages and comments are NOT stored: the inbox reads them live from Meta. This table only records
-- what the team sent or changed from the hub (a direct message, a comment reply, hiding or showing a comment),
-- who did it and whether Instagram accepted it. Each click carries an idempotency key generated in the browser;
-- the unique index means a double click or a retried request can never send twice.

create table if not exists public.instagram_outbox (
  id uuid primary key default gen_random_uuid(),
  -- 'dm' (a direct message), 'comment_reply', 'comment_hide', 'comment_unhide'.
  kind text not null check (kind in ('dm', 'comment_reply', 'comment_hide', 'comment_unhide')),
  -- The conversation id (dm) or the comment id (the others), as Meta gives them.
  target_id text not null check (char_length(target_id) between 1 and 200),
  -- What was sent (null for hide and show).
  text text check (text is null or char_length(text) <= 2200),
  idempotency_key uuid not null,
  sent_by uuid default auth.uid() references auth.users (id) on delete set null,
  sent_by_name text check (sent_by_name is null or char_length(sent_by_name) <= 120),
  -- 'sending' while the call to Meta is in flight, then 'sent' or 'failed'.
  status text not null default 'sending' check (status in ('sending', 'sent', 'failed')),
  error text check (error is null or char_length(error) <= 1000),
  -- The message or comment id Meta returned.
  external_id text check (external_id is null or char_length(external_id) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists instagram_outbox_idempotency_key_idx on public.instagram_outbox (idempotency_key);
create index if not exists instagram_outbox_created_idx on public.instagram_outbox (created_at desc);
create index if not exists instagram_outbox_target_idx on public.instagram_outbox (target_id, created_at desc);

-- ---------------------------------------------------------------- RLS: the team, never anon
alter table public.instagram_outbox enable row level security;

drop policy if exists "team full access" on public.instagram_outbox;
create policy "team full access" on public.instagram_outbox for all to authenticated using (true) with check (true);
-- No policies for anon: with RLS enabled, anon can do nothing.

revoke all on public.instagram_outbox from anon;
grant select, insert, update, delete on public.instagram_outbox to authenticated;

-- Make PostgREST pick up the new table straight away.
notify pgrst, 'reload schema';
