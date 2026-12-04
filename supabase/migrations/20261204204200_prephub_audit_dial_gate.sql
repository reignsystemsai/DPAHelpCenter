-- The provider makes this check immediately before creating a live customer call.
create or replace function public.prephub_provider_dispatch_allowed(p_action uuid,p_phone text)
returns boolean language plpgsql stable security definer set search_path='' as $$
declare
  target record;
  zones text[];
  zone text;
  local_now timestamp;
  local_day date;
  year int;
  new_year date;
  june_19 date;
  july_4 date;
  veterans date;
  christmas date;
  next_new_year date;
begin
  if not exists(select from public.prephub_autopilot_settings s where s.id and s.calls_released and not s.paused) then return false; end if;
  select l.id,l.phone,l.zip,l.nurture_state,l.created_at,l.call_paused,l.stop_reason,l.assessment,
    l.archived_at,l.deleted_at,l.purging_at,j.step_key
  into target from public.daisy_crm_actions a
  join public.prephub_autopilot_jobs j on j.id=a.id and j.lead_id=a.lead_id
  join public.prephub_autopilot_snapshot l on l.id=j.lead_id
  join public.prephub_autopilot_settings s on s.id and (s.pilot_lead_id is null or s.pilot_lead_id=l.id)
  where a.id=p_action and a.kind='call' and a.status='executing' and a.provider_id is null
    and a.payload->>'autopilot_job_id'=a.id::text
    and a.payload#>>'{recipient,phone}'=p_phone and a.executed_at>=statement_timestamp()-interval '45 seconds'
    and j.channel='call' and j.status='working' and (j.expires_at is null or j.expires_at>statement_timestamp());
  if not found then return false; end if;
  if private.prephub_e164(target.phone) is distinct from p_phone or target.call_paused or target.stop_reason is not null
     or target.archived_at is not null or target.deleted_at is not null or target.purging_at is not null
     or p_phone in ('+16892828783','+13055189384') or target.assessment#>>'{manychat,is_test}'='true'
     or exists(select from private.prephub_sms_suppression x where x.phone=p_phone and x.stopped) then return false; end if;
  if not public.prephub_audit_can_call(target.id,p_phone) then return false; end if;
  if target.nurture_state='GA' then zones:=array['America/New_York'];
  elsif target.nurture_state='FL' then
    zones:=case when target.zip ~ '^325[0-9]{2}' then array['America/Chicago']
       when coalesce(target.zip,'') !~ '^3[0-9]{4}' or target.zip ~ '^324' then array['America/New_York','America/Chicago']
       else array['America/New_York'] end;
  else return false;
  end if;
  foreach zone in array zones loop
    local_now:=statement_timestamp() at time zone zone;
    local_day:=local_now::date;
    if local_now::time<time '10:00' or local_now::time>=time '19:00' or extract(isodow from local_day)=7 then return false; end if;
    year:=extract(year from local_day);
    new_year:=make_date(year,1,1); next_new_year:=make_date(year+1,1,1);
    june_19:=make_date(year,6,19); july_4:=make_date(year,7,4);
    veterans:=make_date(year,11,11); christmas:=make_date(year,12,25);
    if exists(select from unnest(array[new_year,next_new_year,june_19,july_4,veterans,christmas]) h(day)
        where local_day=day+case extract(isodow from day) when 6 then -1 when 7 then 1 else 0 end)
       or (extract(isodow from local_day)=1 and (
          (extract(month from local_day) in (1,2) and extract(day from local_day) between 15 and 21)
          or (extract(month from local_day)=5 and extract(day from local_day)>=25)
          or (extract(month from local_day)=9 and extract(day from local_day)<=7)
          or (extract(month from local_day)=10 and extract(day from local_day) between 8 and 14)))
       or (extract(isodow from local_day)=4 and extract(month from local_day)=11 and extract(day from local_day) between 22 and 28)
       then return false; end if;
    if exists(select from public.daisy_crm_actions a
      where a.id<>p_action and a.kind='call' and a.status in ('executing','submitted','completed','needs_review','failed')
        and (a.lead_id=target.id or private.prephub_e164(a.payload#>>'{recipient,phone}')=p_phone)
        and (a.executed_at at time zone zone)::date=local_day) then return false; end if;
  end loop;
  if exists(select from public.daisy_crm_actions a where a.id<>p_action and a.kind='call'
    and (a.lead_id=target.id or private.prephub_e164(a.payload#>>'{recipient,phone}')=p_phone)
    and (a.result->>'stop_calls'='true' or a.result->>'outcome' in ('stop','do_not_call','wrong_number','not_interested','opted_out'))) then return false;
  end if;
  return true;
end;
$$;
revoke all on function public.prephub_provider_dispatch_allowed(uuid,text) from public,anon,authenticated;
grant execute on function public.prephub_provider_dispatch_allowed(uuid,text) to service_role;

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
      or not public.prephub_audit_can_call(lead.id,p_phone)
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
