CREATE OR REPLACE FUNCTION public.manychat_upsert(p_request uuid, p_lead jsonb, p_event timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  matched public.prephub_leads;
  matching_pairs uuid[];
  social_matches uuid[];
  active_matches bigint;
  all_matches bigint;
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

  -- Archived duplicates must not displace the active record. A single active
  -- email-and-phone match can disambiguate records that share only one field.
  with candidates as (
    select l.id,l.email,l.phone,
      lower(l.email)=p_lead->>'email' as by_email,
      private.prephub_e164(l.phone)=p_lead->>'phone' as by_phone,
      (l.assessment#>>'{manychat,ig_user_id}'=p_lead->>'ig_user_id'
        or l.assessment#>>'{manychat,manychat_contact_id}'=p_lead->>'manychat_contact_id') as by_social,
      o.archived_at is null and o.deleted_at is null and o.purging_at is null as active
    from public.prephub_leads l
    left join public.lead_operations o on o.lead_id=l.id
    where (l.lead_id like 'DPA-MC-TEST-%')=test
      and (lower(l.email)=p_lead->>'email' or
        right(regexp_replace(l.phone,'[^0-9]','','g'),10)=right(p_lead->>'phone',10) or
        l.assessment#>>'{manychat,ig_user_id}'=p_lead->>'ig_user_id' or
        l.assessment#>>'{manychat,manychat_contact_id}'=p_lead->>'manychat_contact_id')
  )
  select array_agg(id) filter(where active and by_email and by_phone),
    array_agg(id) filter(where active and by_social),
    count(*) filter(where active),
    count(*)
  into matching_pairs, social_matches, active_matches, all_matches
  from candidates
  where by_email or by_phone or by_social;

  if coalesce(cardinality(matching_pairs),0)=1
    and not exists(select 1 from unnest(social_matches) as m(id) where m.id<>matching_pairs[1]) then
    selected_id:=matching_pairs[1];
  elsif all_matches>0 then
    -- A new DM is not proof that two different active accounts belong to the same person.
    -- Do not overwrite a saved phone/email or attach the YES tap to the wrong lead.
    insert into private.manychat_requests values(p_request,now(),409,
      case when active_matches=0 then 'record_needs_review' else 'identifier_conflict' end,
      null,p_lead->>'source',p_lead->>'interest',test);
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
