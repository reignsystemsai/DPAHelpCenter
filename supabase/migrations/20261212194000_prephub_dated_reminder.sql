-- Install the check-in in a disabled state. Existing nurture settings are untouched.
create table private.prephub_dated_email_release (
  id boolean primary key default true check (id),
  enabled boolean not null default false,
  reviewed_content_digest text not null check (reviewed_content_digest ~ '^[0-9a-f]{64}$')
);
-- This records approval of the displayed copy without releasing either sender.
insert into private.prephub_dated_email_release(reviewed_content_digest)
values ('79a126f5f22d896cd4159d708fe712842f392fe1d2e88bf606502696cb67b823');
alter table private.prephub_dated_email_release enable row level security;
revoke all on private.prephub_dated_email_release from public,anon,authenticated,service_role;

create table private.prephub_dated_email_dispatch (
  recipient text not null,
  send_date date not null,
  job_id uuid not null unique references public.prephub_followup_jobs(id),
  status text not null default 'reserved' check (status in ('reserved','sent','uncertain','skipped')),
  reserved_at timestamptz not null default now(),
  provider_id text,
  primary key (recipient,send_date)
);
alter table private.prephub_dated_email_dispatch enable row level security;
revoke all on private.prephub_dated_email_dispatch from public,anon,authenticated,service_role;

-- Scheduled nurture and check-ins use the same recipient/date advisory lock.
create table private.prephub_dated_email_nurture_hold (
  recipient text not null,
  send_date date not null,
  job_id uuid not null,
  primary key (recipient,send_date)
);
alter table private.prephub_dated_email_nurture_hold enable row level security;
revoke all on private.prephub_dated_email_nurture_hold from public,anon,authenticated,service_role;

create function private.prephub_dated_email_released()
returns boolean language sql stable set search_path='' as $$
  select exists(select from private.prephub_dated_email_release where id and enabled)
    and exists(select from public.prephub_followup_settings
      where id and release_ready and not workflow_paused and workflow_mode='owner_approved')
$$;

create function private.prephub_dated_email_candidates(p_date date)
returns table(job_id uuid, lead_id uuid, email text, first_name text, follow_up_subject text,
  interest_token text, script jsonb, contact_id text)
language sql stable set search_path='' as $$
  select distinct on (lower(trim(l.email))) j.id,j.lead_id,lower(trim(l.email)),l.first_name,
    t.fields->>'follow_up_subject',j.interest_token,s.content,t.contact_id
  from public.prephub_followup_jobs j
  join private.dot_prephub_links x on x.lead_id=j.lead_id and x.contact_id::text=j.evidence->>'contact_id'
  join public.prephub_dot_ig_agent_thread t on t.contact_id=x.contact_id
  join public.prephub_outreach_scripts s on s.id=j.script_id
  join public.prephub_autopilot_snapshot l on l.id=j.lead_id
  where j.step_key like 'dot-follow-up:%'
    and j.status='pending' and j.channel='email'
    and j.due_at>=((p_date+time '00:00') at time zone 'America/New_York')
    and j.due_at<(((p_date+1)+time '00:00') at time zone 'America/New_York')
    and t.fields->>'follow_up_date'=p_date::text
    and j.evidence->>'subject'=t.fields->>'follow_up_subject'
    and t.fields->>'follow_up_subject' ~* '(^|[^a-z])(tax|taxes|credit|job|work|employment|income|debt)([^a-z]|$)'
    and lower(trim(t.fields->>'follow_up_subject')) not in ('','prephub')
    and s.script_key='prep_reminder' and s.content->>'style'='dpa_email_brand'
    and encode(sha256(convert_to(s.content::text,'UTF8')),'hex')=
      (select reviewed_content_digest from private.prephub_dated_email_release where id)
    and public.prephub_audit_allowed_email(j.lead_id)
  order by lower(trim(l.email)), j.created_at, j.id
$$;

create function private.prephub_dated_email_prior(p_email text,p_at timestamptz)
returns boolean language sql stable set search_path='' as $$
  select exists(
    select from public.lead_communications c
    join public.prephub_leads l on l.id=c.lead_id
    where c.occurred_at>p_at-interval '24 hours' and c.occurred_at<=p_at
      and c.channel='email' and c.direction='outbound' and c.provider_message_id is not null
      and lower(trim(l.email))=p_email)
$$;

create function public.prephub_dated_email_displaces_nurture(p_lead uuid)
returns boolean language plpgsql stable security definer set search_path='' as $$
declare
  eastern_date date := (now() at time zone 'America/New_York')::date;
  recipient_email text;
begin
  if not private.prephub_dated_email_released()
    and not exists(select from private.prephub_dated_email_dispatch where send_date=eastern_date
      and status in ('reserved','sent','uncertain')) then
    return false;
  end if;
  select lower(trim(email)) into recipient_email from public.prephub_leads where id=p_lead;
  if exists(select from private.prephub_dated_email_dispatch
    where recipient=recipient_email and send_date=eastern_date and status in ('reserved','sent','uncertain')) then
    return true;
  end if;
  return private.prephub_dated_email_released() and
    exists(select from private.prephub_dated_email_candidates(eastern_date) c where c.email=recipient_email);
end;
$$;

create function public.prephub_dated_email_reserve_nurture(p_lead uuid,p_action uuid)
returns text language plpgsql security definer set search_path='' as $$
declare
  eastern_date date := (now() at time zone 'America/New_York')::date;
  recipient_email text;
  previous_job uuid;
begin
  if not private.prephub_dated_email_released() then
    return case when public.prephub_dated_email_displaces_nurture(p_lead) then 'replaced' else 'allowed' end;
  end if;
  select lower(trim(email)) into recipient_email from public.prephub_leads where id=p_lead;
  if recipient_email is null or recipient_email='' or p_action is null then return 'limited'; end if;
  perform pg_advisory_xact_lock(hashtextextended(recipient_email||'/'||eastern_date::text,1940));
  if public.prephub_dated_email_displaces_nurture(p_lead) then return 'replaced'; end if;
  select job_id into previous_job from private.prephub_dated_email_nurture_hold
    where recipient=recipient_email and send_date=eastern_date;
  if previous_job=p_action then return 'allowed'; end if;
  if previous_job is not null or private.prephub_dated_email_prior(recipient_email,now()) then return 'limited'; end if;
  insert into private.prephub_dated_email_nurture_hold(recipient,send_date,job_id)
    values(recipient_email,eastern_date,p_action);
  return 'allowed';
end;
$$;

create function public.prephub_dated_email_claim()
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  local_time timestamp := now() at time zone 'America/New_York';
  candidate record;
  claimed jsonb := '[]'::jsonb;
begin
  if local_time::time<time '09:00' or local_time::time>=time '09:15'
     or not private.prephub_dated_email_released() then return claimed; end if;
  for candidate in
    select c.* from private.prephub_dated_email_candidates(local_time::date) c
    where not exists(select from private.prephub_dated_email_dispatch d where d.recipient=c.email
      and d.send_date=local_time::date)
    order by c.email limit 12
  loop
    -- A job already handed to the nurture worker still counts while its provider outcome is unknown.
    perform pg_advisory_xact_lock(hashtextextended(candidate.email||'/'||local_time::date::text,1940));
    if not exists(select from private.prephub_dated_email_nurture_hold h
        where h.recipient=candidate.email and h.send_date=local_time::date)
      and not private.prephub_dated_email_prior(candidate.email,now()) then
      insert into private.prephub_dated_email_dispatch(recipient,send_date,job_id)
      values(candidate.email,local_time::date,candidate.job_id) on conflict do nothing;
      if found then claimed:=claimed||jsonb_build_array(to_jsonb(candidate)); end if;
    end if;
  end loop;
  return claimed;
end;
$$;

create function public.prephub_dated_email_authorize(p_job uuid,p_email text)
returns boolean language sql stable security definer set search_path='' as $$
  select (now() at time zone 'America/New_York')::time>=time '09:00'
    and (now() at time zone 'America/New_York')::time<time '09:15'
    and private.prephub_dated_email_released()
    and not private.prephub_dated_email_prior(p_email,now())
    and exists(select from private.prephub_dated_email_dispatch d
      join private.prephub_dated_email_candidates((now() at time zone 'America/New_York')::date) c
        on c.job_id=d.job_id and c.email=d.recipient
      where d.job_id=p_job and d.recipient=p_email and d.status='reserved')
$$;

create function public.prephub_dated_email_finish(p_job uuid,p_status text,p_provider text,p_subject text)
returns boolean language plpgsql security definer set search_path='' as $$
declare item private.prephub_dated_email_dispatch; job public.prephub_followup_jobs;
begin
  if p_status not in ('sent','uncertain','skipped') or p_status is null
    or (p_status='sent' and coalesce(p_provider,'')='') then return false; end if;
  update private.prephub_dated_email_dispatch set status=p_status,provider_id=p_provider
  where job_id=p_job and status='reserved' returning * into item;
  if not found then return false; end if;
  select * into strict job from public.prephub_followup_jobs where id=p_job;
  if p_status='sent' then
    update public.prephub_followup_jobs set status='completed',provider_id=p_provider,updated_at=now()
    where id=p_job and status='pending';
    update public.prephub_followup_jobs set status='skipped',reason='Covered by the dated PREPHUB check-in',updated_at=now()
    where id<>job.id and lead_id=job.lead_id and channel='email' and status='pending'
      and step_key like 'dot-follow-up:%' and (due_at at time zone 'America/New_York')::date=item.send_date;
    insert into public.lead_communications(id,lead_id,channel,direction,provider,template_key,subject,status,provider_message_id,metadata)
    values(p_job,job.lead_id,'email','outbound','resend','prephub_dated_reminder',p_subject,'sent',p_provider,
      jsonb_build_object('workflow_job_id',p_job,'follow_up_date',item.send_date)) on conflict(id) do nothing;
  elsif p_status='uncertain' then
    update public.prephub_followup_jobs set status='needs_review',reason='Reminder delivery outcome unconfirmed',updated_at=now()
    where id=p_job and status='pending';
  end if;
  return true;
end;
$$;

revoke all on function public.prephub_dated_email_displaces_nurture(uuid),public.prephub_dated_email_reserve_nurture(uuid,uuid),public.prephub_dated_email_claim(),
  public.prephub_dated_email_authorize(uuid,text),public.prephub_dated_email_finish(uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.prephub_dated_email_displaces_nurture(uuid),public.prephub_dated_email_reserve_nurture(uuid,uuid),public.prephub_dated_email_claim(),
  public.prephub_dated_email_authorize(uuid,text),public.prephub_dated_email_finish(uuid,text,text,text) to service_role;

create function private.prephub_dated_email_tick()
returns void language plpgsql security definer set search_path='' as $$
declare local_time timestamp := now() at time zone 'America/New_York';
begin
  if local_time::time<time '09:00' or local_time::time>=time '09:15'
    or not private.prephub_dated_email_released() then return; end if;
  if exists(select from private.prephub_dated_email_candidates(local_time::date)) then
    perform net.http_post(
      url:='https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/prephub-self-audit?action=dated-reminder',
      headers:=jsonb_build_object('Content-Type','application/json','x-worker-secret',public.prephub_autopilot_secret()),
      body:='{}'::jsonb,timeout_milliseconds:=55000
    );
  end if;
end;
$$;
revoke all on function private.prephub_dated_email_tick() from public,anon,authenticated;
select cron.schedule('prephub-dated-reminder-eastern','0,5,10 13,14 * * *','select private.prephub_dated_email_tick();');
