-- Calls use their own release switch; the owner can pause the worker immediately.
create or replace function public.prephub_autopilot_claim(p_channels text[],p_limit integer)
returns setof public.prephub_autopilot_jobs language sql set search_path='' as $$
  with due as (
    select j.id from public.prephub_autopilot_jobs j
    join public.prephub_autopilot_settings s on s.id and not s.paused
    join public.prephub_autopilot_leads l on l.lead_id=j.lead_id
    join public.prephub_leads lead on lead.id=j.lead_id
    where j.status='pending' and j.due_at<=now() and (j.expires_at is null or j.expires_at>now())
      and (l.stage=j.stage or (j.step_key like 'webinar-live-%' and lead.nurture_track='prephub')
        or (j.step_key='dpa-welcome' and lead.nurture_track='dpa'))
      and j.channel=any(p_channels) and (s.pilot_lead_id is null or s.pilot_lead_id=j.lead_id)
      and ((j.channel='call' and s.calls_released) or (j.channel<>'call' and s.enabled))
      and (j.channel<>'sms' or (s.sms_released and j.step_key like 'webinar-live-%'))
    order by case when j.step_key like 'webinar-live-%' then 0 when j.step_key='watch-no-login' then 1 else 2 end,j.due_at,j.id
    for update of j skip locked limit greatest(0,least(12,p_limit))
  )
  update public.prephub_autopilot_jobs j set status='working', attempts=j.attempts+1,updated_at=now()
  from due where j.id=due.id returning j.*
$$;

create or replace function public.prephub_autopilot_reserve_call(p_job uuid,p_phone text,p_payload jsonb,p_zones text[])
returns jsonb language plpgsql security definer set search_path='' as $$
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
      or lead.assessment#>'{voice_consent,requested}' is distinct from 'true'::jsonb
      or lead.assessment#>>'{voice_consent,disclosure_version}' is distinct from '2026-12-01'
      or lead.assessment#>>'{voice_consent,capture_method}' is distinct from 'optional_web_checkbox'
      or lead.assessment#>>'{voice_consent,received_at}' is null
      or private.prephub_e164(lead.assessment#>>'{voice_consent,phone}') is distinct from p_phone
      or not public.prephub_outreach_access(p_phone,'call')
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
$$;
revoke all on function public.prephub_autopilot_reserve_call(uuid,text,jsonb,text[]) from public,anon,authenticated;
grant execute on function public.prephub_autopilot_reserve_call(uuid,text,jsonb,text[]) to service_role;
