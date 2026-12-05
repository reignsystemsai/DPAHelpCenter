create function public.prephub_daisy_application_followup(p_action uuid,p_channel text)
returns boolean language plpgsql security definer set search_path='' as $$
declare target record; followup_key text;
begin
  if p_channel not in ('email','sms','owner') then return false; end if;
  if not exists(select from public.prephub_autopilot_settings where id and calls_released and not paused) then return false; end if;
  select l.id,l.current_readiness_score,l.nurture_track,private.prephub_e164(l.phone) as phone,
    coalesce(op.app_started,false) or app.lead_id is not null as app_started,
    op.department_status#>>'{prep_fields,doug_connected_at}' is not null as doug_connected
    into target
  from public.daisy_crm_actions a
  join public.prephub_autopilot_jobs j on j.id=a.id and j.lead_id=a.lead_id and j.channel='call'
  join public.prephub_autopilot_snapshot l on l.id=a.lead_id
  left join public.lead_operations op on op.lead_id=l.id
  left join public.prephub_applications app on app.lead_id=l.id
  where a.id=p_action and a.kind='call' and a.status='submitted' and a.provider_id is not null
    and a.payload->>'autopilot_job_id'=j.id::text and a.executed_at>now()-interval '30 minutes'
    and a.payload->>'test_only' is distinct from 'true' and a.payload->>'rehearsal_recording' is distinct from 'true'
    and l.assessment#>>'{test_cohort,is_test}' is distinct from 'true'
    and private.prephub_e164(a.payload#>>'{recipient,phone}')=private.prephub_e164(l.phone)
    and public.prephub_audit_can_call(l.id,private.prephub_e164(l.phone));
  if not found then return false; end if;

  if p_channel='owner' then
    if not target.app_started or target.doug_connected then return false; end if;
    perform private.prephub_audit_alert('daisy-application-handoff:'||target.id,target.id,'handoff',
      'Daisy application follow-up','The buyer has started their application and confirmed they have not connected with Doug. Review the lead in Manager.');
    return true;
  end if;

  if target.app_started or target.nurture_track is distinct from 'dpa' or target.current_readiness_score is distinct from 100
    then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_action::text,172));
  followup_key:='daisy-application:'||p_action;
  if p_channel='email' and public.prephub_audit_allowed_email(target.id) then
    insert into public.prephub_audit_outbox(event_key,lead_id,channel,purpose,subject,content)
    values(followup_key,target.id,'email','next_step','Your personal DPA application link',
      'Congratulations on reaching 100% PREPHUB readiness. Use the personal application link below to start your application.')
    on conflict(event_key,channel) do nothing;
    return true;
  end if;
  if p_channel='sms' and public.prephub_daisy_can_text(target.id,target.phone) then
    insert into private.prephub_sms_queue(lead_id,phone,event_key,kind,due_at,expires_at,context)
    values(target.id,target.phone,followup_key,'manual',now(),now()+interval '1 day',
      jsonb_build_object('body','Here is the application link you requested: https://www.dpahelpcenter.com/application/',
        'call_action_id',p_action,'daisy_application_link',true))
    on conflict(event_key) do nothing;
    return true;
  end if;
  return false;
end;
$$;
revoke all on function public.prephub_daisy_application_followup(uuid,text) from public,anon,authenticated;
grant execute on function public.prephub_daisy_application_followup(uuid,text) to service_role;
