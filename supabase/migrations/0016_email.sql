-- Server-only. No browser grants, including authenticated clients. Run as a single transaction.
begin;
create table public.email_contacts (
  email text primary key check (email = lower(trim(email))),
  first_name text not null default '',
  status text not null check (status in ('subscribed','unknown','blocked')),
  buyer boolean not null default false,
  prelaunch boolean not null default false,
  source text not null,
  consent_at text,
  updated_at timestamptz not null default now()
);
create table public.email_campaigns (
  id uuid primary key default gen_random_uuid(),
  draft jsonb not null,
  state text not null default 'draft' check(state in ('draft','scheduled','active','stopped')),
  revision int not null default 1,
  starts_at timestamptz,
  owner_id uuid not null,
  approved_by uuid,
  updated_at timestamptz not null default now()
);
create unique index email_one_welcome on public.email_campaigns(state) where state='active';
create table public.email_deliveries (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.email_campaigns,
  email text not null references public.email_contacts,
  token uuid not null unique default gen_random_uuid(),
  state text not null default 'pending' check(state in ('pending','sending','accepted','failed','skipped')),
  claimed_at timestamptz,
  attempts int not null default 0,
  provider_id text unique,
  delivered boolean not null default false,
  bounced boolean not null default false,
  complained boolean not null default false,
  opted_out boolean not null default false,
  unique(campaign_id,email)
);
create index email_waiting on public.email_deliveries(state,claimed_at) where state in ('pending','sending');
alter table public.email_contacts enable row level security;
alter table public.email_campaigns enable row level security;
alter table public.email_deliveries enable row level security;
revoke all on public.email_contacts,public.email_campaigns,public.email_deliveries from public,anon,authenticated;
grant select,insert,update on public.email_contacts,public.email_campaigns,public.email_deliveries to service_role;

-- Suppression wins over every import. Unknown consent cannot promote a contact.
create function public.email_import(rows_in jsonb, origin text) returns void
language plpgsql set search_path=public as $$
declare r record; prior text; current_status text;
begin
  for r in select * from jsonb_to_recordset(rows_in) as x(email text,first_name text,status text,buyer boolean,prelaunch boolean,consent_at text) order by email loop
    perform pg_advisory_xact_lock(hashtextextended(r.email,0));
    select status into prior from email_contacts where email=r.email for update;
    insert into email_contacts as c(email,first_name,status,buyer,prelaunch,source,consent_at)
    values(r.email,r.first_name,r.status,r.buyer,r.prelaunch,origin,r.consent_at)
    on conflict(email) do update set
      first_name=coalesce(nullif(excluded.first_name,''),c.first_name),
      status=case when c.status='blocked' then c.status else excluded.status end,
      buyer=c.buyer or excluded.buyer, prelaunch=c.prelaunch or excluded.prelaunch,
      source=case when c.status='blocked' then c.source else excluded.source end,
      consent_at=case when c.status='blocked' then c.consent_at else excluded.consent_at end, updated_at=now()
    returning status into current_status;
    if origin='shopify' and current_status='subscribed' and prior is distinct from 'subscribed' then
      insert into email_deliveries(campaign_id,email)
      select id,r.email from email_campaigns where state='active' and starts_at<=r.consent_at::timestamptz
      on conflict do nothing;
    end if;
  end loop;
end $$;

-- Compare the revision and expected size and freeze the audience in the same transaction.
create function public.email_approve(cid uuid, rev int, expected int, due timestamptz, actor uuid) returns void
language plpgsql set search_path=public as $$
declare seg text; n int;
begin
  select draft->>'segment' into seg from email_campaigns where id=cid and state='draft' and revision=rev for update;
  if not found then raise exception 'Draft changed'; end if;
  if seg<>'welcome' then
    insert into email_deliveries(campaign_id,email)
    select cid,email from email_contacts where status='subscribed' and
      (seg='all' or (seg='buyers' and buyer) or (seg='prelaunch' and prelaunch));
    get diagnostics n=row_count;
    if n=0 or n<>expected then raise exception 'Audience changed'; end if;
  end if;
  update email_campaigns set starts_at=coalesce(due,now()),approved_by=actor,updated_at=now(),
    state=case when seg='welcome' then 'active' else 'scheduled' end where id=cid;
end $$;

create function public.email_claim() returns jsonb
language plpgsql set search_path=public as $$
declare job record;
begin
  -- Retry stalled calls only inside the provider's deduplication window.
  update email_deliveries set state='failed' where state='sending' and claimed_at < now()-interval '5 minutes'
    and (attempts>=3 or claimed_at < now()-interval '6 hours');
  update email_deliveries d set state='skipped' from email_campaigns c,email_contacts p
    where c.id=d.campaign_id and p.email=d.email and (d.state='pending' or (d.state='sending' and claimed_at<now()-interval '5 minutes'))
    and (p.status<>'subscribed' or c.state='stopped');
  select d.id,d.token,c.draft,p.email,p.first_name into job from email_deliveries d
    join email_contacts p on p.email=d.email join email_campaigns c on c.id=d.campaign_id
    where (d.state='pending' or (d.state='sending' and claimed_at<now()-interval '5 minutes'))
      and c.state in ('active','scheduled') and c.starts_at<=now() and p.status='subscribed'
    order by c.starts_at,d.id limit 1 for update of d skip locked;
  if not found then return null; end if;
  update email_deliveries set state='sending',claimed_at=now(),attempts=attempts+1 where id=job.id;
  return to_jsonb(job);
end $$;

create function public.email_feedback(event_name text, provider text, unsubscribe_token uuid) returns boolean
language plpgsql set search_path=public as $$
declare address text;
begin
  update email_deliveries set
    delivered=delivered or event_name='delivered', bounced=bounced or event_name='bounced',
    complained=complained or event_name='complained', opted_out=opted_out or event_name='unsubscribe'
  where (event_name='unsubscribe' and token=unsubscribe_token)
    or (event_name in ('delivered','bounced','complained') and provider_id=provider)
  returning email into address;
  if not found then return false; end if;
  if event_name<>'delivered' then
    update email_contacts set status='blocked',source=event_name,updated_at=now() where email=address;
  end if;
  return true;
end $$;

create function public.email_dashboard() returns jsonb language sql stable set search_path=public as $$
  select jsonb_build_object('counts',(select jsonb_build_object(
    'all',count(*) filter(where status='subscribed'),
    'buyers',count(*) filter(where status='subscribed' and buyer),
    'prelaunch',count(*) filter(where status='subscribed' and prelaunch),
    'blocked',count(*) filter(where status='blocked'),
    'unknown',count(*) filter(where status='unknown')) from email_contacts),
    'campaigns',coalesce((select jsonb_agg(to_jsonb(t) order by t.updated_at desc) from (
      select c.id,c.draft,c.state,c.revision,c.starts_at,c.updated_at,
        count(d.id) as total,count(*) filter(where d.state='accepted') as accepted,
        count(*) filter(where d.state='failed') as failed,count(*) filter(where d.state='skipped') as skipped,
        count(*) filter(where d.delivered) as delivered,count(*) filter(where d.bounced) as bounced,
        count(*) filter(where d.complained) as complained,count(*) filter(where d.opted_out) as opted_out
      from email_campaigns c left join email_deliveries d on c.id=d.campaign_id group by c.id
      order by (c.state='active') desc,c.updated_at desc limit 100
    ) t),'[]'::jsonb))
$$;
revoke execute on function public.email_import(jsonb,text),public.email_approve(uuid,int,int,timestamptz,uuid),
  public.email_claim(),public.email_feedback(text,text,uuid),public.email_dashboard() from public,anon,authenticated;
grant execute on function public.email_import(jsonb,text),public.email_approve(uuid,int,int,timestamptz,uuid),
  public.email_claim(),public.email_feedback(text,text,uuid),public.email_dashboard() to service_role;
commit;
