-- Both Dot email releases remain disabled. Existing nurture settings are unchanged.
create table private.prephub_dot_thanks_settings (
  id boolean primary key default true check (id),
  enabled boolean not null default false,
  caller_id text check (caller_id ~ '^\+1[0-9]{10}$'),
  released_at timestamptz,
  check (not enabled or (caller_id is not null and released_at is not null))
);
insert into private.prephub_dot_thanks_settings default values;
alter table private.prephub_dot_thanks_settings enable row level security;
revoke all on private.prephub_dot_thanks_settings from public,anon,authenticated,service_role;

create table private.prephub_dot_thanks_dispatch (
  id uuid not null unique default gen_random_uuid(),
  lead_id uuid primary key,
  contact_id text not null,
  event_id text not null,
  finished_at timestamptz not null default now(),
  recipient text,
  send_date date,
  status text not null default 'pending' check (status in ('pending','reserved','sent','uncertain','skipped')),
  provider_id text,
  unique(recipient,send_date)
);
alter table private.prephub_dot_thanks_dispatch enable row level security;
revoke all on private.prephub_dot_thanks_dispatch from public,anon,authenticated,service_role;
create index on private.prephub_dot_thanks_dispatch(finished_at) where status='pending';

-- Match Dot's own completion record to a verified CRM link. Owner fixtures are ineligible.
create function private.prephub_dot_thanks_enqueue()
returns trigger language plpgsql security definer set search_path='' as $$
declare completion_id text;
begin
  select reply->>'event_id' into completion_id
  from jsonb_array_elements(coalesce(new.fields->'dot_funnel_replies','[]'::jsonb)) reply
  where reply @> '{"step":10,"advanced":true}' and nullif(reply->>'event_id','') is not null
  limit 1;
  if completion_id is null or exists(
    select from jsonb_array_elements(coalesce(old.fields->'dot_funnel_replies','[]'::jsonb)) reply
    where reply @> '{"step":10,"advanced":true}' and reply->>'event_id'=completion_id
  ) then return new; end if;
  insert into private.prephub_dot_thanks_dispatch(lead_id,contact_id,event_id)
  select l.id,new.contact_id,completion_id
  from private.dot_prephub_links verified
  join public.prephub_autopilot_snapshot l on l.id=verified.lead_id
  where verified.contact_id=new.contact_id and verified.is_test=false
    and nullif(btrim(l.email),'') is not null
    and coalesce(l.assessment->>'owner_test','')<>'true'
    and coalesce(l.assessment#>>'{test_cohort,is_test}','')<>'true'
    and new.contact_id not in ('391446899','1410084545')
  on conflict(lead_id) do nothing;
  return new;
end;
$$;
revoke all on function private.prephub_dot_thanks_enqueue() from public,anon,authenticated,service_role;
create trigger prephub_dot_thanks_completed
after update of fields on public.prephub_dot_ig_agent_thread
for each row when (old.fields->'dot_funnel_replies' is distinct from new.fields->'dot_funnel_replies')
execute function private.prephub_dot_thanks_enqueue();

create function private.prephub_dot_thanks_released()
returns boolean language sql stable set search_path='' as $$
  select exists(select from private.prephub_dot_thanks_settings where id and enabled)
    and exists(select from public.prephub_followup_settings
      where id and release_ready and not workflow_paused and workflow_mode='owner_approved')
$$;

create function private.prephub_dot_thanks_candidates(p_date date)
returns table(job_id uuid,lead_id uuid,email text,first_name text,caller_id text)
language sql stable set search_path='' as $$
  select distinct on (lower(btrim(l.email))) q.id,l.id,lower(btrim(l.email)),l.first_name,s.caller_id
  from private.prephub_dot_thanks_dispatch q
  join private.dot_prephub_links verified on verified.lead_id=q.lead_id and verified.contact_id=q.contact_id and not verified.is_test
  join public.prephub_autopilot_snapshot l on l.id=q.lead_id
  join private.prephub_dot_thanks_settings s on s.id and s.enabled
  where q.status in ('pending','reserved') and q.finished_at>=s.released_at
    and q.finished_at>=((p_date-1)::timestamp at time zone 'America/New_York')
    and public.prephub_audit_allowed_email(q.lead_id)
  order by lower(btrim(l.email)),q.finished_at,q.id
$$;

create or replace function private.prephub_dated_email_candidates(p_date date)
returns table(job_id uuid, lead_id uuid, email text, first_name text, follow_up_subject text,
  interest_token text, script jsonb, contact_id text)
language sql stable set search_path='' as $$
  select distinct on (lower(trim(l.email))) j.id,j.lead_id,lower(trim(l.email)),l.first_name,
    j.evidence->>'subject',j.interest_token,s.content,x.contact_id::text
  from public.prephub_followup_jobs j
  join private.dot_prephub_links x on x.lead_id=j.lead_id and x.contact_id::text=j.evidence->>'contact_id'
  join public.prephub_dot_ig_agent_thread t on t.contact_id=x.contact_id
  join public.prephub_outreach_scripts s on s.id=j.script_id
  join public.prephub_autopilot_snapshot l on l.id=j.lead_id
  where j.step_key like 'dot-follow-up:%'
    and j.status='pending' and j.channel='email'
    and j.due_at>=((p_date+time '00:00') at time zone 'America/New_York')
    and j.due_at<(((p_date+1)+time '00:00') at time zone 'America/New_York')
    and t.fields->>'follow_up_date'=p_date::text and j.evidence->>'subject'=t.fields->>'follow_up_subject'
    and nullif(btrim(t.fields->>'timeline'),'') is not null
    and nullif(j.evidence->>'source_event_id','') is not null
    and not coalesce(j.admin_paused,false)
    and j.evidence->>'subject' ~* '(^|[^a-z])(tax|taxes|credit|job|work|employment|income|debt)([^a-z]|$)'
    and s.script_key='prep_reminder' and s.content->>'style'='dpa_email_brand'
    and encode(sha256(convert_to(s.content::text,'UTF8')),'hex')=
      (select reviewed_content_digest from private.prephub_dated_email_release where id)
    and public.prephub_audit_allowed_email(j.lead_id)
  order by lower(trim(l.email)), j.created_at desc, j.id
$$;

create or replace function private.prephub_dated_email_prior(p_email text,p_at timestamptz)
returns boolean language sql stable set search_path='' as $$
  select exists(
    select from public.lead_communications c
    join public.prephub_leads l on l.id=c.lead_id
    where c.occurred_at>=date_trunc('day',p_at at time zone 'America/New_York') at time zone 'America/New_York' and c.occurred_at<=p_at
      and c.channel='email' and c.direction='outbound' and c.provider_message_id is not null
      and lower(trim(l.email))=p_email)
$$;

create or replace function public.prephub_dated_email_displaces_nurture(p_lead uuid)
returns boolean language plpgsql stable security definer set search_path='' as $$
declare
  eastern_date date := (now() at time zone 'America/New_York')::date;
  recipient_email text;
begin
  select lower(trim(email)) into recipient_email from public.prephub_leads where id=p_lead;
  return exists(select from private.prephub_dated_email_dispatch where recipient=recipient_email
      and send_date=eastern_date and status in ('reserved','sent','uncertain'))
    or exists(select from private.prephub_dot_thanks_dispatch where recipient=recipient_email
      and send_date=eastern_date and status in ('reserved','sent','uncertain'))
    or (private.prephub_dated_email_released() and
        exists(select from private.prephub_dated_email_candidates(eastern_date) where email=recipient_email))
    or (private.prephub_dot_thanks_released() and
        exists(select from private.prephub_dot_thanks_candidates(eastern_date) where email=recipient_email)
        and not private.prephub_dated_email_prior(recipient_email,now()));
end;
$$;

create or replace function public.prephub_dated_email_reserve_nurture(p_lead uuid,p_action uuid)
returns text language plpgsql security definer set search_path='' as $$
declare
  eastern_date date := (now() at time zone 'America/New_York')::date;
  recipient_email text;
  previous_job uuid;
begin
  if not private.prephub_dated_email_released() and not private.prephub_dot_thanks_released() then
    return case when public.prephub_dated_email_displaces_nurture(p_lead) then 'defer_day' else 'allowed' end;
  end if;
  select lower(trim(email)) into recipient_email from public.prephub_leads where id=p_lead;
  if recipient_email is null or recipient_email='' or p_action is null then return 'limited'; end if;
  perform pg_advisory_xact_lock(hashtextextended(recipient_email||'/'||eastern_date::text,1940));
  if public.prephub_dated_email_displaces_nurture(p_lead) then return 'defer_day'; end if;
  select job_id into previous_job from private.prephub_dated_email_nurture_hold
    where recipient=recipient_email and send_date=eastern_date;
  if previous_job=p_action then return 'allowed'; end if;
  if previous_job is not null or private.prephub_dated_email_prior(recipient_email,now()) then return 'limited'; end if;
  insert into private.prephub_dated_email_nurture_hold(recipient,send_date,job_id)
    values(recipient_email,eastern_date,p_action);
  return 'allowed';
end;
$$;

-- Add a local calendar day while retaining the original local clock time across DST.
create function public.prephub_defer_dot_nurture(p_at timestamptz)
returns timestamptz language sql stable set search_path='' as $$
  select ((greatest((p_at at time zone 'America/New_York')::date,(now() at time zone 'America/New_York')::date)+1)
    +coalesce((p_at at time zone 'America/New_York')::time,(now() at time zone 'America/New_York')::time))
    at time zone 'America/New_York'
$$;

create function public.prephub_dot_thanks_claim()
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  eastern_date date := (now() at time zone 'America/New_York')::date;
  candidate record;
  claimed jsonb := '[]'::jsonb;
begin
  if not private.prephub_dot_thanks_released() then return claimed; end if;
  for candidate in
    select c.* from private.prephub_dot_thanks_candidates(eastern_date) c
    join private.prephub_dot_thanks_dispatch q on q.id=c.job_id and q.status='pending'
    where not exists(select from private.prephub_dot_thanks_dispatch d where d.recipient=c.email and d.send_date=eastern_date)
      and not exists(select from private.prephub_dated_email_dispatch d where d.recipient=c.email and d.send_date=eastern_date)
      and not exists(select from private.prephub_dated_email_nurture_hold h where h.recipient=c.email and h.send_date=eastern_date)
      and not private.prephub_dated_email_prior(c.email,now())
    order by c.email limit 12
  loop
    perform pg_advisory_xact_lock(hashtextextended(candidate.email||'/'||eastern_date::text,1940));
    if (not private.prephub_dated_email_released() or not exists(
        select from private.prephub_dated_email_candidates(eastern_date) where email=candidate.email))
      and not exists(select from private.prephub_dot_thanks_dispatch where recipient=candidate.email and send_date=eastern_date)
      and not exists(select from private.prephub_dated_email_dispatch where recipient=candidate.email and send_date=eastern_date)
      and not exists(select from private.prephub_dated_email_nurture_hold where recipient=candidate.email and send_date=eastern_date)
      and not private.prephub_dated_email_prior(candidate.email,now()) then
      update private.prephub_dot_thanks_dispatch
      set recipient=candidate.email,send_date=eastern_date,status='reserved'
      where id=candidate.job_id and status='pending';
      if found then claimed:=claimed||jsonb_build_array(to_jsonb(candidate)); end if;
    end if;
  end loop;
  return claimed;
end;
$$;

create function public.prephub_dot_thanks_authorize(p_job uuid,p_email text,p_caller text)
returns boolean language sql stable security definer set search_path='' as $$
  select private.prephub_dot_thanks_released()
    and not private.prephub_dated_email_prior(p_email,now())
    and exists(select from private.prephub_dot_thanks_dispatch d
      join private.prephub_dot_thanks_candidates((now() at time zone 'America/New_York')::date) c
        on c.job_id=d.id and c.email=d.recipient and c.caller_id=p_caller
      where d.id=p_job and d.recipient=p_email and d.status='reserved'
        and d.send_date=(now() at time zone 'America/New_York')::date)
$$;

create function public.prephub_dot_thanks_finish(p_job uuid,p_status text,p_provider text,p_subject text)
returns boolean language plpgsql security definer set search_path='' as $$
declare item private.prephub_dot_thanks_dispatch;
begin
  if p_status not in ('sent','uncertain','skipped') or p_status is null
    or (p_status='sent' and coalesce(p_provider,'')='') then return false; end if;
  update private.prephub_dot_thanks_dispatch
  set status=p_status,provider_id=p_provider
  where id=p_job and status='reserved' returning * into item;
  if not found then return false; end if;
  if p_status='sent' then
    insert into public.lead_communications(id,lead_id,channel,direction,provider,template_key,subject,status,provider_message_id,metadata)
    values(item.id,item.lead_id,'email','outbound','resend','prephub_dot_thanks',p_subject,'sent',p_provider,
      jsonb_build_object('workflow_job_id',item.id,'source_event_id',item.event_id)) on conflict(id) do nothing;
  end if;
  return true;
end;
$$;

revoke all on function public.prephub_dot_thanks_claim(),public.prephub_dot_thanks_authorize(uuid,text,text),
  public.prephub_dot_thanks_finish(uuid,text,text,text),public.prephub_defer_dot_nurture(timestamptz)
  from public,anon,authenticated;
grant execute on function public.prephub_dot_thanks_claim(),public.prephub_dot_thanks_authorize(uuid,text,text),
  public.prephub_dot_thanks_finish(uuid,text,text,text),public.prephub_defer_dot_nurture(timestamptz) to service_role;

create function private.prephub_dot_thanks_tick()
returns void language plpgsql security definer set search_path='' as $$
declare eastern_date date := (now() at time zone 'America/New_York')::date;
begin
  if not private.prephub_dot_thanks_released() then return; end if;
  if exists(
    select from private.prephub_dot_thanks_candidates(eastern_date) c
    join private.prephub_dot_thanks_dispatch q on q.id=c.job_id and q.status='pending'
    where not exists(select from private.prephub_dated_email_nurture_hold h where h.recipient=c.email and h.send_date=eastern_date)
      and not exists(select from private.prephub_dated_email_dispatch d where d.recipient=c.email and d.send_date=eastern_date)
      and not exists(select from private.prephub_dot_thanks_dispatch d where d.recipient=c.email and d.send_date=eastern_date)
      and not private.prephub_dated_email_prior(c.email,now())
      and (not private.prephub_dated_email_released() or not exists(
        select from private.prephub_dated_email_candidates(eastern_date) c2 where c2.email=c.email))
  ) then
    perform net.http_post(
      url:='https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/prephub-self-audit?action=dot-thanks',
      headers:=jsonb_build_object('Content-Type','application/json','x-worker-secret',public.prephub_autopilot_secret()),
      body:='{}'::jsonb,timeout_milliseconds:=55000
    );
  end if;
end;
$$;
revoke all on function private.prephub_dot_thanks_tick() from public,anon,authenticated;
select cron.schedule('prephub-dot-thanks','*/5 * * * *','select private.prephub_dot_thanks_tick();');

create or replace function public.prephub_dated_email_claim()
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
      and not exists(select from private.prephub_dot_thanks_dispatch d where d.recipient=candidate.email
        and d.send_date=local_time::date and d.status in ('reserved','sent','uncertain'))
      and not private.prephub_dated_email_prior(candidate.email,now()) then
      insert into private.prephub_dated_email_dispatch(recipient,send_date,job_id)
      values(candidate.email,local_time::date,candidate.job_id) on conflict do nothing;
      if found then claimed:=claimed||jsonb_build_array(to_jsonb(candidate)); end if;
    end if;
  end loop;
  return claimed;
end;
$$;

create or replace function public.prephub_dated_email_authorize(p_job uuid,p_email text)
returns boolean language sql stable security definer set search_path='' as $$
  select (now() at time zone 'America/New_York')::time>=time '09:00'
    and (now() at time zone 'America/New_York')::time<time '09:15'
    and private.prephub_dated_email_released()
    and not private.prephub_dated_email_prior(p_email,now())
    and not exists(select from private.prephub_dot_thanks_dispatch d where d.recipient=p_email
      and d.send_date=(now() at time zone 'America/New_York')::date and d.status in ('reserved','sent','uncertain'))
    and exists(select from private.prephub_dated_email_dispatch d
      join private.prephub_dated_email_candidates((now() at time zone 'America/New_York')::date) c
        on c.job_id=d.job_id and c.email=d.recipient
      where d.job_id=p_job and d.recipient=p_email and d.status='reserved')
$$;

