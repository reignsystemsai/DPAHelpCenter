-- The provider makes this check immediately before creating a live customer call.
create function public.prephub_provider_dispatch_allowed(p_action uuid,p_phone text)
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
  if target.step_key='manychat-welcome-call' then
    if not public.manychat_welcome_call_allowed(target.id,p_phone) then return false; end if;
  elsif target.assessment#>'{voice_consent,requested}' is distinct from 'true'::jsonb
    or target.assessment#>>'{voice_consent,disclosure_version}' is distinct from '2026-12-01'
    or target.assessment#>>'{voice_consent,capture_method}' is distinct from 'optional_web_checkbox'
    or target.assessment#>>'{voice_consent,received_at}' is null
    or private.prephub_e164(target.assessment#>>'{voice_consent,phone}') is distinct from p_phone
    or not public.prephub_outreach_access(p_phone,'call') then return false;
  end if;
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
