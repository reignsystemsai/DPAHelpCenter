alter table public.prephub_audit_leads add column needs_doug boolean not null default false;

create function public.prephub_confirm_doug_contact(p_lead uuid,p_method text)
returns void language plpgsql security definer set search_path='' as $$
begin
  if not exists(select from public.manager_members m where m.user_id=(select auth.uid()) and m.active and m.role='owner')
    then raise exception 'Manager owner permission required'; end if;
  if p_method not in ('phone','in_person') then raise exception 'Select phone or in person'; end if;
  update public.lead_operations set department_status=coalesce(department_status,'{}'::jsonb)
    ||jsonb_build_object('prep_fields',coalesce(department_status->'prep_fields','{}'::jsonb)
      ||jsonb_build_object('doug_connected_at',now(),'doug_connected_method',p_method,'doug_connected_by',auth.uid()))
  where lead_id=p_lead and archived_at is null and deleted_at is null and purging_at is null;
  if not found then raise exception 'Active lead not found'; end if;
  insert into public.lead_communications(lead_id,channel,direction,provider,template_key,subject,status,metadata)
  values(p_lead,'system','internal','manager','doug_connection_confirmed','Doug conversation confirmed','completed',
    jsonb_build_object('method',p_method,'confirmed_by',auth.uid()));
end;
$$;
revoke all on function public.prephub_confirm_doug_contact(uuid,text) from public,anon,authenticated;
grant execute on function public.prephub_confirm_doug_contact(uuid,text) to authenticated;

create or replace function public.prephub_run_audit(p_mode text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  report jsonb;
  urgent integer;
  missing integer;
  moves integer;
  actions integer;
  delivery jsonb;
  local_date date:=(now() at time zone 'America/New_York')::date;
begin
  if p_mode not in ('full','light','summary','weekly') then raise exception 'Invalid audit mode'; end if;
  if not pg_try_advisory_xact_lock(59209180) then return '{"busy":true}'; end if;

  insert into public.prephub_audit_leads(lead_id,first_name,last_name,track,state,score,section,stall,next_action,next_at,explanation,activity,audited_at,needs_doug)
  select l.id,l.first_name,person.last_name,l.nurture_track,l.nurture_state,l.current_readiness_score,l.next_section,
    case
      when l.stop_reason is not null or l.call_paused or l.email_paused and not permissions.sms then 'Opted out or outreach paused'
      when completed.submitted_at is not null then 'Application submitted'
      when signal.doug then 'Asked for Doug'
      when signal.reply then 'Replied and awaiting follow-up'
      when l.current_readiness_score=100 and not coalesce(l.app_started,false) then '100% ready, no application'
      when l.app_started and sections.document_open then 'Application started, documents still open in PREPHUB'
      when l.app_started then 'Application started, awaiting submission'
      when not permissions.valid_email and permissions.phone is null then 'Bad email and phone'
      when not permissions.valid_email then 'Bad email or bounced'
      when permissions.phone is null then 'Phone missing or invalid'
      when greatest(l.claimed_at,l.last_seen_at,l.section_completed_at) is null and last_email.welcome_unopened
        then 'No welcome email open recorded'
      when greatest(l.claimed_at,l.last_seen_at,l.section_completed_at) is null then 'Never logged in'
      when l.section_completed_at is null then 'Logged in, no completed sections'
      when l.next_section is not null and progress.age>=7 then
        'Stuck on '||replace(l.next_section,'_',' ')||' for '||progress.age||' days'
      when not permissions.voice or not permissions.sms then 'No current call or SMS consent'
      when last_call.outcome in ('voicemail','no-answer','no_answer') and progress.age>=7 then 'Not responding to calls'
      else 'Progress within the last seven days' end,
    case when l.stop_reason is not null or l.call_paused then 'Hold'
      when owner_contact.needed or signal.doug or signal.reply or completed.submitted_at is not null then 'Doug follow-up'
      when queued.channel is not null then queued.channel||' · '||queued.step_key
      when pending_consent.sent then 'Await written call permission'
      when not permissions.voice and permissions.email then 'Review written call permission'
      when not (permissions.email or permissions.sms or permissions.voice) then 'No eligible outreach channel'
      when l.current_readiness_score=100 then 'Review DPA next step'
      else 'Review next PREPHUB step' end,
    queued.due_at,
    case when queued.channel is not null then coalesce(queued.detail,'Pending the final consent, cadence, and release checks')
      when pending_consent.sent then 'Consent email was sent. Wait for the signed choice before auto-calling.'
      when signal.doug or signal.reply then 'Automated contact held after an inbound reply or request for Doug'
      when completed.submitted_at is not null then 'Application was submitted'
      when not (permissions.email or permissions.sms or permissions.voice) then 'No current permission on any supported channel'
      else 'No queued action. Check consent, prior touch history and progress.' end,
    jsonb_build_object('area_completion',coalesce(sections.details,'{}'::jsonb),'login_or_claim_at',l.claimed_at,
      'last_prephub_visit_at',l.last_seen_at,'last_section_completed_at',l.section_completed_at,'days_since_progress',progress.age,
      'days_in_stage',greatest(0,(now() at time zone 'UTC')::date-
        (case when l.nurture_track='dpa' then coalesce(l.dpa_entered_at,l.created_at)
         else coalesce(l.claimed_at,l.created_at) end at time zone 'UTC')::date),
      'written_call_allowed',permissions.voice,'sms_allowed',permissions.sms,'email_allowed',permissions.email,
      'call_paused',l.call_paused,'email_paused',l.email_paused,'stop_reason',l.stop_reason,
      'last_call',last_call.outcome,'last_call_at',last_call.executed_at,'last_email',last_email.status,
      'last_email_at',last_email.occurred_at,'last_text',last_sms.status,'last_text_at',last_sms.occurred_at,
      'last_text_direction',last_sms.direction,'instagram',person.assessment#>>'{manychat,ig_username}',
      'manychat_tags',person.assessment#>'{manychat,tags}'),now(),owner_contact.needed or signal.doug or signal.reply or completed.submitted_at is not null
  from public.prephub_autopilot_snapshot l
  join public.prephub_leads person on person.id=l.id
  left join public.prephub_applications completed on completed.lead_id=l.id
  left join public.lead_operations ops on ops.lead_id=l.id
  cross join lateral (select l.current_readiness_score=100 and not coalesce(l.app_started,false)
    and ops.department_status#>>'{prep_fields,doug_connected_at}' is null as needed) owner_contact
  cross join lateral(select exists(select from private.prephub_callback_consent c join public.prephub_audit_outbox x on x.lead_id=c.lead_id
    where c.lead_id=l.id and c.signed_at is null and x.purpose='consent' and x.status='sent') sent) pending_consent
  cross join lateral (select greatest(0,extract(day from now()-coalesce(l.section_completed_at,l.claimed_at,l.created_at))::int) age) progress
  cross join lateral (select private.prephub_e164(l.phone) phone,
    public.prephub_audit_can_call(l.id,private.prephub_e164(l.phone)) voice,
    coalesce(private.prephub_sms_can_send(l.id,private.prephub_e164(l.phone)),false) sms,
    public.prephub_audit_allowed_email(l.id) email,
    l.email ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
      and not exists(select from public.prephub_email_suppressions e where e.email=lower(l.email)) valid_email) permissions
  left join lateral (select jsonb_object_agg(t.task_key,t.completed) details,
    coalesce(bool_or(t.task_key='documents' and not t.completed),false) document_open
    from public.preparation_tasks t where t.lead_id=l.id) sections on true
  left join lateral (select a.executed_at,coalesce(a.result->>'outcome',a.result->>'call_status') outcome,
      coalesce(a.result->>'transfer_requested_at',a.result#>>'{transfer,requested_at}') transfer_requested
    from public.daisy_crm_actions a where a.lead_id=l.id and a.kind='call' and a.executed_at is not null
    order by a.executed_at desc limit 1) last_call on true
  left join lateral (select c.status,c.occurred_at,
    c.template_key ilike '%welcome%' and c.status not in ('opened','clicked') welcome_unopened
    from public.lead_communications c where c.lead_id=l.id and c.channel='email' and c.direction='outbound'
    order by c.occurred_at desc limit 1) last_email on true
  left join lateral (select c.status,c.occurred_at,c.direction
    from public.lead_communications c where c.lead_id=l.id and c.channel='sms'
    and c.template_key not like '%owner_forward%' order by c.occurred_at desc limit 1) last_sms on true
  cross join lateral (select last_call.transfer_requested is not null or l.callback_requested_at>now()-interval '1 day' doug,
    exists(select from private.prephub_sms_threads t where t.lead_id=l.id and pending_since is not null)
      or exists(select from public.lead_communications c where c.lead_id=l.id and c.direction='inbound'
        and c.channel='email' and c.occurred_at>now()-interval '30 days') reply) signal
  left join lateral (
    select * from (
      select j.channel,j.step_key,j.due_at,j.detail from public.prephub_autopilot_jobs j
      join public.prephub_autopilot_settings settings on settings.id and not settings.paused
      where j.lead_id=l.id and j.status in ('pending','working') and (j.expires_at is null or j.expires_at>now())
        and (settings.pilot_lead_id is null or settings.pilot_lead_id=l.id)
        and (j.channel='call' and settings.calls_released or j.channel<>'call' and settings.enabled)
      union all
      select o.channel,case when o.purpose='consent' then 'request call permission' else 'next PREPHUB step' end,
        o.available_at,o.detail
      from public.prephub_audit_outbox o where o.lead_id=l.id and o.purpose in ('consent','next_step') and o.status in ('pending','sending')
      union all
      select 'sms','next PREPHUB step',q.due_at,'Phone consent, local hours and cadence checked before sending'
      from private.prephub_sms_queue q where q.lead_id=l.id and q.status in ('queued','working') and q.expires_at>now()
    ) as all_jobs order by due_at limit 1
  ) queued on true
  where l.archived_at is null and l.deleted_at is null and l.purging_at is null
    and l.assessment#>>'{manychat,is_test}' is distinct from 'true'
    and not (lower(person.first_name)='test' and lower(person.last_name)='idontlikespam')
  on conflict(lead_id) do update set first_name=excluded.first_name,last_name=excluded.last_name,track=excluded.track,state=excluded.state,
    score=excluded.score,section=excluded.section,stall=excluded.stall,next_action=excluded.next_action,next_at=excluded.next_at,
    explanation=excluded.explanation,activity=excluded.activity,audited_at=excluded.audited_at,needs_doug=excluded.needs_doug;

  update public.prephub_audit_outbox set status='needs_review',detail='Provider receipt missing. Automatic retry disabled.'
    where status='sending' and created_at<now()-interval '20 minutes';
  select count(*) filter(where next_at is null),count(*) filter(where needs_doug)
    into missing,urgent from public.prephub_audit_leads where audited_at=now();
  select count(distinct lead_id) into moves from public.prephub_audit_leads where
    audited_at=now() and (activity->>'last_section_completed_at')::timestamptz>now()-interval '1 day';
  select count(*) into actions from public.prephub_audit_outbox where status='sent' and sent_at>now()-interval '1 day';
  select jsonb_build_object(
    'email_sent',count(*) filter(where channel='email' and provider_message_id is not null and direction='outbound'),
    'sms_sent',count(*) filter(where channel='sms' and provider_message_id is not null and direction='outbound'),
    'email_delivered',count(*) filter(where channel='email' and status in ('delivered','opened','clicked')),
    'email_opened',count(*) filter(where channel='email' and (status='opened' or metadata->>'resend_open_seen'='true')),
    'email_clicked',count(*) filter(where channel='email' and status='clicked'),
    'email_failed',count(*) filter(where channel='email' and status='failed'),
    'sms_failed',count(*) filter(where channel='sms' and status='failed')) into delivery
  from public.lead_communications where occurred_at>now()-interval '1 day' and coalesce(metadata->>'test','false')<>'true';
  report:=delivery||jsonb_build_object('moved',moves,'no_next_action',missing,'needs_doug',urgent,'owner_alerts_and_new_email',actions,
    'instagram_actions',0,
    'consent_emails_sent',(select count(*) from public.prephub_audit_outbox where purpose='consent' and status='sent' and sent_at>now()-interval '1 day'),
    'next_step_emails_sent',(select count(*) from public.prephub_audit_outbox where purpose='next_step' and status='sent' and sent_at>now()-interval '1 day'),
    'outbox_pending',(select count(*) from public.prephub_audit_outbox where status='pending'),

    'audit_dispatch_failures',(select count(*) from public.prephub_audit_outbox where status='needs_review' and created_at>now()-interval '1 day'),
    'failures',(select coalesce(jsonb_agg(c),'[]'::jsonb) from (select channel,purpose,coalesce(detail,'No provider receipt') detail
      from public.prephub_audit_outbox where status='needs_review' and created_at>now()-interval '1 day'
      order by created_at desc limit 8) c),
    'off_window_calls',(select count(*) from public.daisy_crm_actions x join public.prephub_leads l on l.id=x.lead_id
       cross join lateral(select x.executed_at at time zone case when l.nurture_state='FL' and l.zip like '325%' then 'America/Chicago' else 'America/New_York' end local_started) tz
       where x.kind='call' and x.provider_id is not null and x.executed_at>now()-interval '1 day'
         and (extract(isodow from tz.local_started)=7 or tz.local_started::time<time '10:00' or tz.local_started::time>=time '19:00')),

    'leads_checked',(select count(*) from public.prephub_audit_leads where audited_at=now()),
    'calls_placed',(select count(*) from public.daisy_crm_actions where kind='call' and provider_id is not null and executed_at>now()-interval '1 day'),
    'calls_answered',(select count(*) from public.daisy_crm_actions where kind='call' and
      (result->>'outcome' in ('interested','callback','completed','stop') or result->>'call_status'='answered')
      and provider_id is not null and executed_at>now()-interval '1 day'),
    'call_needs_review',(select count(*) from public.daisy_crm_actions where kind='call' and status='needs_review' and executed_at>now()-interval '1 day'),
    'manychat_sync_errors',(select count(*) from private.manychat_requests where http_status>=400 and not is_test and received_at>now()-interval '1 day'));
  insert into public.prephub_audit_runs(mode,summary) values(p_mode,report);

  if coalesce((report->>'off_window_calls')::int,0)>0 or coalesce((report->>'call_needs_review')::int,0)>0
      or coalesce((report->>'manychat_sync_errors')::int,0)>0 or coalesce((report->>'audit_dispatch_failures')::int,0)>0 then
    perform private.prephub_audit_alert('health:'||local_date||':'||md5((report-'leads_checked'-'no_next_action')::text),
      null,'health','PREPHUB audit found a delivery issue',
      'See Self-Audit for current call, email, text or ManyChat issues and the failed actions requiring review.');
  end if;
  if p_mode='summary' then
    perform private.prephub_audit_alert('summary:'||local_date,null,'summary','PREPHUB morning summary',
      'Past 24 hours: '||moves||' moved forward, '||missing||' have no queued step, '||urgent||
      ' need Doug, and '||actions||' audit alerts or emails were accepted. Open Self-Audit for names and reasons.');
  end if;
  return report;
end;
$$;
revoke all on function public.prephub_run_audit(text) from public,anon,authenticated;
grant execute on function public.prephub_run_audit(text) to service_role;
