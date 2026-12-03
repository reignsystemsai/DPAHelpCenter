-- Store opt-in evidence separately from the website intake checkbox.
alter table private.prephub_sms_instagram_consent add column if not exists disclosure_text text;

CREATE OR REPLACE FUNCTION public.prephub_sms_record_manychat(p_lead text, p_phone text, p_contact text, p_version text, p_event_at timestamp with time zone)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare matched uuid;
begin
  if p_version is null or p_event_at is null or p_version not in ('2026-12-03-ig-sms','2026-12-03-ig-call-sms') or p_event_at>now()+interval '5 minutes' or p_event_at<now()-interval '1 day' then
    raise exception 'Fresh ManyChat SMS consent required';
  end if;
  select id into matched from public.prephub_leads where lead_id=p_lead and private.prephub_e164(phone)=private.prephub_e164(p_phone)
    and assessment #>> '{manychat,manychat_contact_id}'=p_contact and coalesce(assessment #>> '{manychat,is_test}','false')<>'true';
  if matched is null then raise exception 'ManyChat consent record did not match'; end if;
  insert into private.prephub_sms_instagram_consent(lead_id,phone,contact_id,disclosure_version,recorded_at,disclosure_text)
  values(matched,private.prephub_e164(p_phone),p_contact,p_version,p_event_at,
    case when p_version='2026-12-03-ig-call-sms' then $disclosure$Want calls and texts from Doug's team? Tap YES to agree to receive calls (including automated and AI-voice calls from Daisy, Doug's AI assistant) and recurring automated texts from DPA Help Center at the number you gave, about your PREPHUB prep, account access, webinars, appointments, and callbacks. Msg frequency varies. Msg & data rates may apply. Reply STOP to opt out, HELP for help. Consent is optional and not required to get services. Privacy: dpahelpcenter.com/privacy Terms: dpahelpcenter.com/sms-terms/$disclosure$ end)
  on conflict(lead_id,phone) do update set
    contact_id=excluded.contact_id, disclosure_version=excluded.disclosure_version,
    recorded_at=excluded.recorded_at, disclosure_text=excluded.disclosure_text
  where prephub_sms_instagram_consent.recorded_at<=excluded.recorded_at
    and (excluded.disclosure_version='2026-12-03-ig-call-sms' or prephub_sms_instagram_consent.disclosure_version<>'2026-12-03-ig-call-sms');
end;
$function$;

create table private.manychat_welcome_voice_opt_in (
 lead_id uuid not null references public.prephub_leads(id) on delete cascade,
 phone text not null,
 contact_id text not null,
 disclosure_version text not null,
 disclosure_text text not null,
 opted_in_at timestamptz not null,
 received_at timestamptz not null default now(),
 primary key(lead_id,phone)
);
alter table private.manychat_welcome_voice_opt_in enable row level security;
revoke all on private.manychat_welcome_voice_opt_in from public,anon,authenticated;

create function public.manychat_welcome_call_allowed(p_lead uuid,p_phone text)
returns boolean language sql stable security definer set search_path='' as $$
 select p_phone not in ('+16892828783','+13055189384')
   and not exists(select 1 from public.prephub_phone_suppressions where phone=p_phone)
   and not exists(select 1 from private.prephub_sms_suppression where phone=p_phone and stopped)
   and not exists(select 1 from public.prephub_leads n join public.prephub_contact_preferences p on p.lead_id=n.id
     where private.prephub_e164(n.phone)=p_phone and p.call_paused)
   and exists(select 1 from private.manychat_welcome_voice_opt_in c
     join public.prephub_autopilot_snapshot l on l.id=c.lead_id
     where c.lead_id=p_lead and c.phone=p_phone and c.disclosure_version='2026-12-03-ig-call-sms'
       and private.prephub_e164(l.phone)=p_phone and l.assessment#>>'{manychat,manychat_contact_id}'=c.contact_id
       and l.nurture_track='prephub' and l.archived_at is null and l.deleted_at is null and l.purging_at is null
       and coalesce(l.assessment#>>'{manychat,is_test}','false')<>'true');
$$;
revoke all on function public.manychat_welcome_call_allowed(uuid,text) from public,anon,authenticated;
grant execute on function public.manychat_welcome_call_allowed(uuid,text) to service_role;

insert into public.daisy_call_scripts(created_by,title,category,direction,content)
select user_id,'PREPHUB welcome — Instagram','General','outbound',jsonb_build_object(
 'objective','Welcome a PREPHUB user and help them access their account after the opt-in on Instagram.',
 'opening','Hi, this is Daisy, Doug’s AI assistant at the DPA Help Center. I’m following up on your PREPHUB setup from Instagram. Were you able to open PREPHUB?',
 'key_points',jsonb_build_array('Confirm the intended recipient first. Use the PREPHUB snapshot and help with the next step.'),
 'boundaries',jsonb_build_array('This is account support only. No offers, prices, webinar promotion or application solicitation. Never claim an email was delivered. Respect all stop requests.'),
 'recording_requested',true,
 'script_text','[Confirm the intended recipient before mentioning account details.] Hi, this is Daisy, Doug’s AI assistant at the DPA Help Center. I’m following up on your PREPHUB setup from Instagram. [Use known PREPHUB sign-in status and next section. If they need access, offer to help them sign in. If they already signed in, use the recorded next section. Account support only. No ads, prices, promotions, application pitches or voicemail.]')
from public.manager_members where active and role='owner' order by user_id limit 1;

CREATE OR REPLACE FUNCTION public.manychat_upsert(p_request uuid, p_lead jsonb, p_event timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  matched public.prephub_leads;
  email_match uuid;
  phone_match uuid;
  instagram_match uuid;
  contact_match uuid;
  selected_id uuid;
  action text := 'updated';
  test boolean := coalesce((p_lead->>'is_test')::boolean,false);
  source_label constant text := 'Instagram (ManyChat)';
  profiles jsonb;
  optin jsonb := p_lead->'sms_consent';
  lead_stage text;
  call_script int;
  call_due timestamptz;
  local_clock timestamp;
  opens time;
  tz text;
begin
  -- Handle simultaneous deliveries before checking all contact identifiers.
  perform pg_advisory_xact_lock(24560,1793);

  select l.id into email_match from public.prephub_leads l
  where lower(l.email)=p_lead->>'email' and (l.lead_id like 'DPA-MC-TEST-%')=test
  order by (l.user_id is not null) desc,l.created_at desc,l.id limit 1;

  select l.id into phone_match from public.prephub_leads l
  where l.phone<>'' and right(regexp_replace(l.phone,'[^0-9]','','g'),10)=right(p_lead->>'phone',10)
    and (l.lead_id like 'DPA-MC-TEST-%')=test
  order by (l.id=email_match) desc nulls last,(l.user_id is not null) desc,l.created_at desc,l.id limit 1;

  select l.id into instagram_match from public.prephub_leads l
  where l.assessment ? 'manychat' and l.assessment#>>'{manychat,ig_user_id}'=p_lead->>'ig_user_id'
    and (l.lead_id like 'DPA-MC-TEST-%')=test
  limit 1;

  select l.id into contact_match from public.prephub_leads l
  where l.assessment ? 'manychat' and l.assessment#>>'{manychat,manychat_contact_id}'=p_lead->>'manychat_contact_id'
    and (l.lead_id like 'DPA-MC-TEST-%')=test
  limit 1;

  selected_id:=coalesce(email_match,phone_match,instagram_match,contact_match);
  if exists(select 1 from unnest(array[email_match,phone_match,instagram_match,contact_match]) as m(id)
    where m.id is not null and m.id<>selected_id) then
    insert into private.manychat_requests values(p_request,now(),409,'identifier_conflict',null,p_lead->>'source',p_lead->>'interest',test);
    return jsonb_build_object('ok',false,'conflict',true);
  end if;

  if selected_id is not null then
    select * into matched from public.prephub_leads where id=selected_id for update;
    if exists(select 1 from public.lead_operations where lead_id=selected_id
      and (archived_at is not null or deleted_at is not null or purging_at is not null))
      or (matched.assessment#>>'{manychat,ig_user_id}' is not null and matched.assessment#>>'{manychat,ig_user_id}'<>p_lead->>'ig_user_id')
      or (matched.assessment#>>'{manychat,manychat_contact_id}' is not null and matched.assessment#>>'{manychat,manychat_contact_id}'<>p_lead->>'manychat_contact_id') then
      insert into private.manychat_requests values(p_request,now(),409,'record_needs_review',null,p_lead->>'source',p_lead->>'interest',test);
      return jsonb_build_object('ok',false,'conflict',true);
    end if;
  end if;

  profiles:=coalesce(matched.assessment->'manychat','{}'::jsonb)||
    jsonb_build_object('ig_user_id',p_lead->>'ig_user_id','ig_username',p_lead->>'ig_username',
      'manychat_contact_id',p_lead->>'manychat_contact_id','source',p_lead->>'source','interest',p_lead->>'interest','is_test',test)
    ||case when p_lead ? 'state_raw' then jsonb_build_object(
      'state_raw',p_lead->>'state_raw','state_unknown',p_lead->>'state'='unknown') else '{}'::jsonb end
    ||case when p_lead->>'interest'='live' and (selected_id is null or lower(matched.email)=p_lead->>'email')
      then jsonb_build_object('live_requested_at',now(),'live_email',p_lead->>'email') else '{}'::jsonb end;

  if selected_id is null then
    action:='created';
    profiles:=profiles||jsonb_build_object('awaiting_readiness',true);
    insert into public.prephub_leads(lead_id,email,first_name,last_name,phone,route,assessment)
    values ('DPA-MC-'||case when test then 'TEST-' else '' end||gen_random_uuid(),
      p_lead->>'email',p_lead->>'first_name',p_lead->>'last_name',p_lead->>'phone','prephub',
      jsonb_build_object('state',p_lead->>'state','source',source_label,'manychat',profiles))
    returning * into matched;
  else
    -- Keep the existing email, phone, recorded consent and score on matched accounts.
    update public.prephub_leads
      set first_name=coalesce(nullif(first_name,''),p_lead->>'first_name'),
          last_name=coalesce(nullif(last_name,''),p_lead->>'last_name'),
          assessment=assessment||jsonb_build_object('state',p_lead->>'state','source',source_label,'manychat',profiles)
      where id=selected_id returning * into matched;
  end if;

  if not test then
    if jsonb_typeof(optin)='object' then
      perform public.prephub_sms_record_manychat(matched.lead_id,p_lead->>'phone',p_lead->>'manychat_contact_id',optin->>'version',(optin->>'selectedAt')::timestamptz);
      if optin->>'version'='2026-12-03-ig-call-sms' then
        insert into private.manychat_welcome_voice_opt_in(lead_id,phone,contact_id,disclosure_version,disclosure_text,opted_in_at)
        values(matched.id,p_lead->>'phone',p_lead->>'manychat_contact_id',optin->>'version',$disclosure$Want calls and texts from Doug's team? Tap YES to agree to receive calls (including automated and AI-voice calls from Daisy, Doug's AI assistant) and recurring automated texts from DPA Help Center at the number you gave, about your PREPHUB prep, account access, webinars, appointments, and callbacks. Msg frequency varies. Msg & data rates may apply. Reply STOP to opt out, HELP for help. Consent is optional and not required to get services. Privacy: dpahelpcenter.com/privacy Terms: dpahelpcenter.com/sms-terms/$disclosure$,(optin->>'selectedAt')::timestamptz)
        on conflict(lead_id,phone) do update set contact_id=excluded.contact_id,opted_in_at=excluded.opted_in_at,received_at=excluded.received_at
        where manychat_welcome_voice_opt_in.opted_in_at<excluded.opted_in_at;
      end if;
    end if;
    select case when l.nurture_track='dpa' then case when l.app_started then 'applied' else 'ready' end
      when greatest(l.claimed_at,l.last_seen_at,l.section_completed_at) is null then 'new' else 'engaged' end
    into lead_stage from public.prephub_autopilot_snapshot l where l.id=matched.id;
    insert into public.prephub_autopilot_leads(lead_id,stage) values(matched.id,lead_stage)
      on conflict(lead_id) do nothing;
    if lead_stage in ('new','engaged') and matched.nurture_state in ('FL','GA')
      and public.manychat_welcome_call_allowed(matched.id,p_lead->>'phone') then
      select script_number into call_script from public.daisy_call_scripts where title='PREPHUB welcome — Instagram'
        and archived_at is null and deleted_at is null and direction='outbound' order by script_number limit 1;
      if call_script is not null then
        tz:=case when matched.nurture_state='FL' and matched.zip ~ '^325[0-9]{2}' then 'America/Chicago' else 'America/New_York' end;
        opens:=case when matched.nurture_state='FL' and (coalesce(matched.zip,'') !~ '^3[0-9]{4}' or matched.zip ~ '^324') then time '11:00' else time '10:00' end;
        local_clock:=now() at time zone tz;
        call_due:=case when local_clock::time<opens then (local_clock::date+opens) at time zone tz
          when local_clock::time>=time '19:00' then (local_clock::date+1+opens) at time zone tz else now() end;
        if extract(isodow from call_due at time zone tz)=7 then
          call_due:=((call_due at time zone tz)::date+1+opens) at time zone tz;
        end if;
        insert into public.prephub_autopilot_jobs(lead_id,step_key,stage,channel,script_number,due_at,expires_at)
        values(matched.id,'manychat-welcome-call',lead_stage,'call',call_script,call_due,call_due+interval '7 days')
        on conflict(lead_id,step_key) do nothing;
      end if;
    end if;
    if lower(matched.email)=p_lead->>'email' then
      insert into private.manychat_mail(lead_id,step,recipient)
      values(matched.id,'welcome',matched.email) on conflict do nothing;
    end if;
    -- A registration invitation requires the submitted DM email to match the record.
    if p_lead->>'interest'='live' and matched.nurture_track='prephub'
        and lower(matched.email)=p_lead->>'email' and p_event>now() then
      insert into private.manychat_mail(lead_id,step,event_at,recipient)
      values(matched.id,'live-'||extract(epoch from p_event)::bigint,p_event,matched.email) on conflict do nothing;
    end if;
  end if;

  insert into private.manychat_requests values (p_request,now(),200,action,matched.id,p_lead->>'source',p_lead->>'interest',test);
  return jsonb_build_object('ok',true,'lead_id',matched.lead_id,
    'created',action='created','updated',action='updated','track',matched.nurture_track);
end;
$function$;

CREATE OR REPLACE FUNCTION public.prephub_autopilot_reserve_call(p_job uuid, p_phone text, p_payload jsonb, p_zones text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare job public.prephub_autopilot_jobs; lead public.prephub_autopilot_snapshot; owner_id uuid; phone_state jsonb; zone text; local_now timestamp;
begin
  if not pg_try_advisory_xact_lock(59209025) then return '{"reserved":false,"reason":"worker_busy"}'; end if;
  select * into job from public.prephub_autopilot_jobs where id=p_job and status='working' and channel='call' for update;
  if job.id is null or not exists(select 1 from public.prephub_autopilot_settings s where id and calls_released and not paused
      and (s.pilot_lead_id is null or s.pilot_lead_id=job.lead_id)) then return '{"reserved":false,"reason":"paused"}'; end if;
  select * into lead from public.prephub_autopilot_snapshot where id=job.lead_id;
  if lead.id is null or (lead.nurture_track='dpa' and (lead.app_started or job.stage<>'ready'))
      or (lead.nurture_track='prephub' and job.stage<>(case when greatest(lead.claimed_at,lead.last_seen_at,lead.section_completed_at) is null then 'new' else 'engaged' end))
      or lead.archived_at is not null or lead.deleted_at is not null or lead.purging_at is not null or lead.call_paused is true
      or private.prephub_e164(lead.phone) is distinct from p_phone or p_phone in ('+16892828783','+13055189384')
      or coalesce(lead.assessment#>>'{manychat,is_test}','false')='true'
      or (case when job.step_key='manychat-welcome-call' then not public.manychat_welcome_call_allowed(lead.id,p_phone)
        else (
          lead.assessment#>'{voice_consent,requested}' is distinct from 'true'::jsonb
          or lead.assessment#>>'{voice_consent,disclosure_version}' is distinct from '2026-12-01'
          or lead.assessment#>>'{voice_consent,capture_method}' is distinct from 'optional_web_checkbox'
          or lead.assessment#>>'{voice_consent,received_at}' is null
          or private.prephub_e164(lead.assessment#>>'{voice_consent,phone}') is distinct from p_phone
          or not public.prephub_outreach_access(p_phone,'call')
        ) end)
      or exists(select 1 from private.prephub_sms_suppression where phone=p_phone and stopped)
      then return '{"reserved":false,"reason":"permission_or_stage"}'; end if;

  phone_state:=public.daisy_phone_contact_state(p_phone);
  if coalesce((phone_state->>'blocked')::boolean,false) or coalesce((phone_state->>'inactive')::boolean,false) then
    return '{"reserved":false,"reason":"do_not_call"}';
  end if;
  if coalesce((phone_state->>'active_call')::boolean,false)
     or exists(select 1 from public.daisy_crm_actions where payload ? 'autopilot_job_id' and status in ('executing','submitted')
       and executed_at>now()-interval '1 hour') then return '{"reserved":false,"reason":"active_call"}'; end if;
  if cardinality(p_zones)<1 or not p_zones <@ array['America/New_York','America/Chicago'] then return '{"reserved":false,"reason":"unknown_timezone"}'; end if;
  foreach zone in array p_zones loop
    local_now:=now() at time zone zone;
    if local_now::time < time '10:00' or local_now::time >= time '19:00' or extract(isodow from local_now)=7 then
      return '{"reserved":false,"reason":"quiet_hours"}';
    end if;
    if exists(select 1 from public.daisy_crm_actions a
      left join public.prephub_leads l on l.id=a.lead_id
      where a.kind='call' and a.executed_at is not null and a.status in ('executing','submitted','completed','needs_review','failed')
        and (a.lead_id=lead.id or private.prephub_e164(coalesce(a.payload#>>'{recipient,phone}',l.phone))=p_phone)
        and (a.executed_at at time zone zone)::date=local_now::date)
      then return '{"reserved":false,"reason":"daily_limit"}'; end if;
  end loop;
  if now()<lead.created_at+interval '14 days' and (
    select count(*) from public.daisy_crm_actions a left join public.prephub_leads l on l.id=a.lead_id
    where a.kind='call' and a.executed_at>=now()-interval '14 days' and a.status in ('executing','submitted','completed','needs_review','failed')
      and (a.lead_id=lead.id or private.prephub_e164(coalesce(a.payload#>>'{recipient,phone}',l.phone))=p_phone)
  )>=4 then return '{"reserved":false,"reason":"first_14_days_limit"}'; end if;
  if exists(select 1 from public.daisy_crm_actions a where a.kind='call' and a.lead_id=lead.id
    and (a.result->>'stop_calls'='true' or a.result->>'outcome' in ('stop','do_not_call','wrong_number','not_interested','opted_out'))) then
    return '{"reserved":false,"reason":"do_not_call"}';
  end if;
  select user_id into owner_id from public.manager_members where active and role='owner' order by user_id limit 1;
  if owner_id is null then return '{"reserved":false,"reason":"owner_unavailable"}'; end if;
  insert into public.daisy_crm_actions(id,created_by,lead_id,kind,status,reason,payload,result,executed_at)
  values(job.id,owner_id,lead.id,'call','executing','Doug-approved PREPHUB calling release',
    p_payload||jsonb_build_object('autopilot_job_id',job.id,'recipient',jsonb_build_object('phone',p_phone,'name',lead.first_name)),
    jsonb_build_object('call_status','dispatching'),now())
  on conflict(id) do nothing;
  if not found then return '{"reserved":false,"reason":"already_reserved"}'; end if;
  return jsonb_build_object('reserved',true,'owner',owner_id);
end;
$function$;
