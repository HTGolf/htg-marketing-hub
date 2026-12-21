-- Apply after 0016. Retire the worker that retried ambiguous sends.
begin;
drop function if exists public.email_claim();
-- Use a versioned RPC so the new app cannot queue mail against a legacy worker.
alter function public.email_approve(uuid,int,int,timestamptz,uuid) rename to email_approve_ses;
create index email_pending_by_campaign on public.email_deliveries(campaign_id,id) where state='pending';

create function public.email_claim_ses() returns jsonb
language plpgsql set search_path=public as $$
declare job record;
begin
  update email_deliveries set state='failed' where state='sending' and claimed_at<now()-interval '5 minutes';
  update email_deliveries d set state='skipped' from email_campaigns c
    where c.state='stopped' and d.campaign_id=c.id and d.state='pending';
  loop
    -- Walk the partial queue index instead of sorting every remaining recipient.
    select d.id,d.token,c.draft,p.email,p.first_name,p.status into job
    from email_campaigns c cross join lateral (
      select id,token,email from email_deliveries where campaign_id=c.id and state='pending'
      order by id limit 1 for update skip locked
    ) d join email_contacts p on p.email=d.email
    where c.state in ('active','scheduled') and c.starts_at<=now()
    order by c.starts_at limit 1;
    if not found then return null; end if;
    if job.status='subscribed' then
      update email_deliveries set state='sending',claimed_at=now(),attempts=attempts+1 where id=job.id;
      return to_jsonb(job);
    end if;
    update email_deliveries set state='skipped' where id=job.id;
  end loop;
end $$;

-- The SES tag lets a late receipt reconcile even a send that timed out on the Hub.
create function public.email_ses_feedback(event_name text,provider text,job_id uuid) returns boolean
language plpgsql set search_path=public as $$
begin
  if event_name not in ('delivered','bounced','complained') or nullif(provider,'') is null then return false; end if;
  update email_deliveries set state='accepted',provider_id=provider
    where id=job_id and state in ('sending','failed','accepted') and (provider_id is null or provider_id=provider);
  if not found then return false; end if;
  return email_feedback(event_name,provider,null);
end $$;
revoke execute on function public.email_claim_ses(),public.email_ses_feedback(text,text,uuid) from public,anon,authenticated;
grant execute on function public.email_claim_ses(),public.email_ses_feedback(text,text,uuid) to service_role;
commit;
