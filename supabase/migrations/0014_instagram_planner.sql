-- HTG Marketing Hub: Instagram planner and on-time publishing.
-- Run once in the Supabase SQL editor, after 0008 (and the others). Safe to run again.
--
-- 1. instagram_posts.planned_at: the day and time a draft is planned for, so drafts sit on the Plan calendar before
--    anyone approves them. Scheduling copies the scheduled time here, and unscheduling keeps it, so a post never
--    falls off the calendar.
-- 2. instagram_scheduler: one row the publisher writes after every check (when it last ran and what it did), so the
--    pages can say whether on-time publishing is really running.
-- 3. On-time publishing with pg_cron and pg_net (both available on every Supabase plan): a job that calls the hub's
--    /api/cron/instagram every minute with the CRON_SECRET, so a post scheduled for 3:15 pm goes out at about 3:15 pm
--    instead of at the next daily Vercel cron. The hub turns it on from the Plan page ("Turn on on-time publishing");
--    the URL and secret are kept in Supabase Vault, never in the job's text. The three functions below can only be
--    called with the service role key (the hub's server), never by signed-in users or anon.

-- ---------------------------------------------------------------- planned time
alter table public.instagram_posts add column if not exists planned_at timestamptz;
create index if not exists instagram_posts_planned_idx on public.instagram_posts (planned_at);

-- ---------------------------------------------------------------- heartbeat
create table if not exists public.instagram_scheduler (
  id smallint primary key default 1 check (id = 1),
  -- On-time publishing (the pg_cron job) is on, every this many minutes.
  enabled boolean not null default false,
  every_minutes smallint check (every_minutes is null or every_minutes between 1 and 60),
  enabled_by_name text check (enabled_by_name is null or char_length(enabled_by_name) <= 120),
  enabled_at timestamptz,
  -- Written by the publisher (any caller: pg_cron, Vercel's daily cron, an outside scheduler).
  last_check_at timestamptz,
  last_result jsonb,
  updated_at timestamptz not null default now()
);

alter table public.instagram_scheduler enable row level security;
drop policy if exists "team read" on public.instagram_scheduler;
create policy "team read" on public.instagram_scheduler for select to authenticated using (true);
-- Writes come only from the hub's server with the service role key (it bypasses row level security).
revoke all on public.instagram_scheduler from anon, authenticated;
grant select on public.instagram_scheduler to authenticated;

-- ---------------------------------------------------------------- pg_cron + pg_net
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

-- Turns on (or updates) the every-minute job. p_url is the hub's address (https://…), p_secret its CRON_SECRET.
create or replace function public.instagram_scheduler_enable(p_url text, p_secret text, p_every_minutes int default 1)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text := rtrim(coalesce(p_url, ''), '/');
  v_schedule text;
begin
  if v_url !~ '^https://[A-Za-z0-9.-]+(:[0-9]+)?$' then
    raise exception 'The hub address must be https://your-domain with no path.';
  end if;
  if coalesce(length(p_secret), 0) < 16 then
    raise exception 'CRON_SECRET must be at least 16 characters.';
  end if;
  if p_every_minutes is null or p_every_minutes < 1 or p_every_minutes > 60 then
    raise exception 'Choose between 1 and 60 minutes.';
  end if;
  v_schedule := case when p_every_minutes = 1 then '* * * * *' else '*/' || p_every_minutes || ' * * * *' end;

  delete from vault.secrets where name in ('htg_instagram_cron_url', 'htg_instagram_cron_secret');
  perform vault.create_secret(v_url || '/api/cron/instagram', 'htg_instagram_cron_url', 'HTG hub: Instagram publisher address');
  perform vault.create_secret(p_secret, 'htg_instagram_cron_secret', 'HTG hub: CRON_SECRET for the Instagram publisher');

  -- Same name: cron.schedule replaces the existing job.
  perform cron.schedule(
    'htg-instagram-publisher',
    v_schedule,
    $job$
      select net.http_get(
        url := (select decrypted_secret from vault.decrypted_secrets where name = 'htg_instagram_cron_url'),
        headers := jsonb_build_object(
          'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'htg_instagram_cron_secret')
        ),
        timeout_milliseconds := 300000
      );
    $job$
  );
  return jsonb_build_object('ok', true, 'schedule', v_schedule);
end;
$$;

create or replace function public.instagram_scheduler_disable()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from cron.job where jobname = 'htg-instagram-publisher') then
    perform cron.unschedule('htg-instagram-publisher');
  end if;
  delete from vault.secrets where name in ('htg_instagram_cron_url', 'htg_instagram_cron_secret');
  return jsonb_build_object('ok', true);
end;
$$;

-- Whether the job exists and is active (the hub checks this before saying publishing is on time).
create or replace function public.instagram_scheduler_status()
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'job', exists (select 1 from cron.job where jobname = 'htg-instagram-publisher'),
    'active', coalesce((select active from cron.job where jobname = 'htg-instagram-publisher' limit 1), false),
    'schedule', (select schedule from cron.job where jobname = 'htg-instagram-publisher' limit 1)
  );
$$;

revoke all on function public.instagram_scheduler_enable(text, text, int) from public, anon, authenticated;
revoke all on function public.instagram_scheduler_disable() from public, anon, authenticated;
revoke all on function public.instagram_scheduler_status() from public, anon, authenticated;
grant execute on function public.instagram_scheduler_enable(text, text, int) to service_role;
grant execute on function public.instagram_scheduler_disable() to service_role;
grant execute on function public.instagram_scheduler_status() to service_role;

notify pgrst, 'reload schema';
