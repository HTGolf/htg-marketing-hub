-- HTG Marketing Hub: AI assistant chats.
-- Run once in the Supabase SQL editor, after 0001_init.sql and 0002_calendar.sql. Safe to run again.
-- Unlike the team-wide tables, chats are private: each user sees and writes only their own
-- conversations and messages.

create table if not exists public.assistant_conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null default 'New chat',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists assistant_conversations_user_updated_idx
  on public.assistant_conversations (user_id, updated_at desc);

drop trigger if exists assistant_conversations_updated_at on public.assistant_conversations;
create trigger assistant_conversations_updated_at
before update on public.assistant_conversations
for each row execute function public.set_updated_at();

-- One row per stored turn part, in `seq` order:
--   role 'user'        content = the user's content blocks
--   role 'assistant'   content = the model's content blocks (text, thinking, tool_use) exactly as returned
--   role 'tool_result' one row per tool call; content = [tool_result block] once there is a result.
--                      Write tools wait for approval: status 'pending' until the owner approves or declines.
create table if not exists public.assistant_messages (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  conversation_id uuid not null references public.assistant_conversations (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  role text not null check (role in ('user', 'assistant', 'tool_result')),
  content jsonb,
  tool_use_id text,
  tool_name text,
  tool_input jsonb,
  status text check (status in ('auto', 'pending', 'approved', 'declined', 'skipped', 'failed')),
  summary jsonb,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  check ((role = 'tool_result') = (tool_use_id is not null and status is not null))
);

create index if not exists assistant_messages_conversation_seq_idx
  on public.assistant_messages (conversation_id, seq);
create index if not exists assistant_messages_pending_idx
  on public.assistant_messages (conversation_id) where status = 'pending';

-- ---------------------------------------------------------------- RLS: owner only
alter table public.assistant_conversations enable row level security;
alter table public.assistant_messages enable row level security;

drop policy if exists "owner access" on public.assistant_conversations;
create policy "owner access" on public.assistant_conversations
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists "owner access" on public.assistant_messages;
create policy "owner access" on public.assistant_messages
  for all to authenticated
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.assistant_conversations c
      where c.id = conversation_id and c.user_id = auth.uid()
    )
  );
-- No policies for anon: with RLS enabled, anon can do nothing.

revoke all on public.assistant_conversations, public.assistant_messages from anon;
grant select, insert, update, delete on public.assistant_conversations, public.assistant_messages to authenticated;

-- Make PostgREST pick up the new tables straight away.
notify pgrst, 'reload schema';
