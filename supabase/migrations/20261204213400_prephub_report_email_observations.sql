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
      'manychat_tags',person.assessment#>'{manychat,tags}'),now(),coalesce(owner_contact.needed or signal.doug or signal.reply or completed.submitted_at is not null,false)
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
    and l.lead_id<>'prep-autopilot-test-20261202'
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
    'email_opened',count(*) filter(where channel='email' and (status='opened' or metadata->>'resend_open_seen'='true' or metadata->>'prephub_open_seen'='true')),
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

create or replace function public.prephub_half_hour_report(p_slot timestamptz)
returns jsonb language plpgsql security definer set search_path='' as $$
declare since timestamptz:=p_slot-interval '30 minutes';
  prior timestamptz;
  activity jsonb;
  lead_contacts jsonb;
  changes jsonb;
  next_push text;
  audit jsonb;
  report jsonb;
  email_message text;
  sms_message text;
  lead_summary text;
  failures_text text;
  changed_text text;
begin
  if p_slot>now() or p_slot<now()-interval '2 hours' then raise exception 'Report slot is outside the active reporting window'; end if;
  if not pg_try_advisory_xact_lock(59209435) then return '{"busy":true}'; end if;
  if exists(select from public.prephub_half_hour_reports h where h.slot_at=p_slot) then return '{"duplicate":true}'; end if;

  perform public.prephub_audit_enqueue_steps();
  perform public.prephub_engagement_first_touch();
  audit:=public.prephub_run_audit('light');

  select coalesce(max(slot_at),current_date::timestamptz) into prior from public.prephub_half_hour_reports;
  select coalesce(jsonb_agg(to_jsonb(p) order by p.priority),'[]'::jsonb) into changes
    from public.prephub_build_progress p where p.changed_at>prior;
  select item into next_push from public.prephub_build_progress
    where status in ('In progress','Next') order by priority limit 1;

  select coalesce(jsonb_agg(to_jsonb(lead) order by lead.score desc,lead.name),'[]'::jsonb) into lead_contacts
  from (
    select trim(concat_ws(' ',a.first_name,a.last_name)) name,a.score,a.stall,private.prephub_e164(l.phone) phone
    from public.prephub_audit_leads a join public.prephub_leads l on l.id=a.lead_id
    where a.audited_at=(select max(audited_at) from public.prephub_audit_leads) and a.needs_doug
    order by a.score desc,a.last_name limit 12
  ) lead;
  select coalesce(string_agg((d->>'name')||coalesce(' '||(d->>'phone'),'')||' · '||(d->>'stall'),E'\n'),'None')
    into lead_summary from jsonb_array_elements(lead_contacts) d;

  select jsonb_build_object(
    'email_sent',count(*) filter(where channel='email' and direction='outbound' and provider_message_id is not null),
    'email_delivered',count(*) filter(where channel='email' and direction='outbound' and status in ('delivered','opened','clicked')),
    'opened',count(*) filter(where channel='email' and direction='outbound' and (status='opened' or metadata->>'resend_open_seen'='true')),
    'clicked',count(*) filter(where channel='email' and direction='outbound' and status='clicked'),
    'texts',count(*) filter(where channel='sms' and direction='outbound' and provider_message_id is not null and template_key not like '%owner_forward%'),
    'replies',count(*) filter(where direction='inbound' and channel in ('email','sms') and coalesce(metadata->>'keyword','MESSAGE')='MESSAGE'),
    'failed',count(*) filter(where direction='outbound' and status='failed' and channel in ('email','sms')))
  into activity from public.lead_communications where occurred_at>=since and occurred_at<p_slot and metadata->>'test' is distinct from 'true';
  activity:=activity||jsonb_build_object(
    'opened',coalesce((activity->>'opened')::int,0)
      +(select count(*) from private.prephub_email_activity a join public.lead_communications c
        on c.provider_message_id=a.provider_message_id and c.channel='email'
        where a.opened_at>=since and a.opened_at<p_slot and c.metadata->>'test' is distinct from 'true'
          and not (c.occurred_at>=since and c.occurred_at<p_slot and (c.status='opened' or coalesce(c.metadata->>'resend_open_seen'='true',false)))),
    'clicked',coalesce((activity->>'clicked')::int,0)
      +(select count(*) from private.prephub_email_activity a join public.lead_communications c
        on c.provider_message_id=a.provider_message_id and c.channel='email'
        where a.clicked_at>=since and a.clicked_at<p_slot and c.metadata->>'test' is distinct from 'true'
          and not (c.occurred_at>=since and c.occurred_at<p_slot and c.status='clicked')));
  activity:=activity||jsonb_build_object(
    'logged_in',(select count(distinct lead_id) from public.prephub_page_presence where seen_at>=since and seen_at<p_slot),
    'moved_up',(select count(distinct lead_id) from public.prephub_funnel_milestones where reached_at>=since and reached_at<p_slot),
    'calls',(select count(*) from public.daisy_crm_actions where kind='call' and executed_at>=since and executed_at<p_slot and provider_id is not null),
    'answered',(select count(*) from public.daisy_crm_actions where kind='call' and executed_at>=since and executed_at<p_slot
      and provider_id is not null and result->>'outcome' in ('interested','callback','completed','stop')),
    'ig_sends',0,
    'ig_feed_available',false,
    'manychat_intake',(select count(*) from private.manychat_requests where not is_test and received_at>=since and received_at<p_slot and http_status<400),
    'audit_receipt_failures',(select count(*) from public.prephub_audit_outbox where status='needs_review' and created_at>=since and created_at<p_slot),
    'applied_fixes',(select count(*) from public.prephub_engagement_proposals where status in ('applied','verified') and last_seen_at>=since and last_seen_at<p_slot),
    'leads_checked',audit->'leads_checked');
  report:=activity||jsonb_build_object('audited_at',now(),'slot',p_slot,'open_and_click_scope','First-party observations in the interval plus native events on emails sent in the interval; disabled native tracking contributes no opens or clicks.');

  insert into public.prephub_half_hour_reports(slot_at,metrics,need_doug,changes,next_push)
  values(p_slot,report,lead_contacts,changes,next_push);

  failures_text:='Delivery failures '||(activity->>'failed')||', missing provider receipts '||(activity->>'audit_receipt_failures')||
     ', automatic fixes recorded '||(activity->>'applied_fixes')||'.';
  sms_message:='PREPHUB '||to_char(p_slot at time zone 'America/New_York','FMHH12:MI AM')||' ET. '||
    'Email '||(activity->>'email_sent')||' sent/'||(activity->>'email_delivered')||' delivered, '||
    (activity->>'opened')||' open/'||(activity->>'clicked')||' click. '||
    (activity->>'replies')||' replies, '||(activity->>'logged_in')||' logins, '||(activity->>'moved_up')||' moved, '||
    (activity->>'calls')||' calls, '||(activity->>'texts')||' texts, '||(activity->>'ig_sends')||' IG.'||E'\n'||
    failures_text||E'\nNeed Doug: '||left(lead_summary,245)||E'\nBuild next: '||coalesce(next_push,'Review Self-Audit');
  select coalesce(string_agg(p.area||' · '||p.item||' · '||p.status||': '||p.detail,E'\n' order by p.priority),'')
    into changed_text from public.prephub_build_progress p;
  email_message:=sms_message||E'\n\nLead activity: '||(activity->>'leads_checked')||' checked. '||
    (activity->>'answered')||' Daisy calls answered. '||(activity->>'manychat_intake')||' ManyChat intake events.'||
    E'\n\nNeed Doug\n'||lead_summary||E'\n\nBuild Progress\n'||changed_text||E'\n\nChanges since the last report: '||
    jsonb_array_length(changes)||'. The complete changes are in Self-Audit.';
  insert into public.prephub_audit_outbox(event_key,channel,purpose,subject,content)
  values('half-hour:'||p_slot,'email','summary','PREPHUB 30-minute results and build progress',email_message),
        ('half-hour:'||p_slot,'sms','summary','PREPHUB 30-minute results',sms_message)
  on conflict(event_key,channel) do nothing;
  return report;
end;
$$;
revoke all on function public.prephub_half_hour_report(timestamptz) from public,anon,authenticated;
grant execute on function public.prephub_half_hour_report(timestamptz) to service_role;
