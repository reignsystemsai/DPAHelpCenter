create or replace view private.prephub_weekly_75_state with (security_invoker=true) as
select l.id as lead_id,l.next_section,private.prephub_e164(l.phone) as phone,
  'next-step:weekly75:'||l.id||':'||l.next_section||':'||
    extract(epoch from stage.entered_at)::text||':'||
    case when l.current_readiness_score=75 then age.week::text else 'first' end as event_key,
  l.current_readiness_score as score
from public.prephub_autopilot_snapshot l
join public.prephub_autopilot_settings cfg on cfg.id and cfg.enabled and cfg.production_released and not cfg.paused
  and (cfg.pilot_lead_id is null or cfg.pilot_lead_id=l.id)
cross join lateral (select greatest(l.created_at,l.claimed_at,l.section_completed_at) as entered_at) stage
cross join lateral (select floor(extract(epoch from now()-stage.entered_at)/604800)::integer as week) age
where l.nurture_track='prephub' and l.current_readiness_score<100 and l.next_section is not null
  and l.archived_at is null and l.deleted_at is null and l.purging_at is null
  and l.stop_reason is null and not coalesce(l.call_paused,false) and not coalesce(l.app_started,false)
  and not private.prephub_report_cohort(l.id)
  and (l.current_readiness_score=75 or l.claimed_at is not null and age.week>=1);
create or replace function public.prephub_weekly_75_replaces_text(p_job uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select from private.prephub_sms_queue q
    join private.prephub_weekly_75_state s on s.lead_id=q.lead_id
    where q.id=p_job and q.status='working' and s.score=75 and q.kind in ('step_7','step_14','step_30'));
$$;
create or replace function private.prephub_queue_weekly_75(p_lead uuid default null)
returns integer language sql security definer set search_path='' as $$
  with planner_lock as materialized (select pg_try_advisory_xact_lock(59205075) as held),
  candidates as materialized (
    select s.*, 'Your PREPHUB readiness is '||s.score||'%. Your next section is '||
      case s.next_section
        when 'dti' then 'Income & DTI' when 'income' then 'Income & DTI'
        when 'job' then 'Employment History' when 'employment' then 'Employment History'
        when 'documents' then 'My Documents' when 'savings' then 'Savings & Fees'
        else initcap(replace(s.next_section,'_',' ')) end||'.' as message,
      public.prephub_audit_allowed_email(s.lead_id) as email_allowed
    from private.prephub_weekly_75_state s cross join planner_lock guard
    where guard.held and (p_lead is null or s.lead_id=p_lead)
      and not exists(select from public.prephub_audit_outbox o where o.event_key=s.event_key and o.channel='email')
      and not exists(select from private.prephub_sms_queue q where q.event_key=s.event_key
        or q.lead_id=s.lead_id and q.kind in ('step_7','step_14','step_30') and q.status='sent'
          and q.context->>'section'=s.next_section and q.attempted_at>now()-interval '7 days')
      and not exists(select 1 from public.lead_communications c where c.lead_id=s.lead_id
        and c.direction='outbound' and c.channel='email' and lower(c.subject)='pick up your prephub plan'
        and c.status in ('sent','accepted','delivered','opened','clicked') and c.occurred_at>now()-interval '7 days')
      and not public.prephub_access_priority_pending(s.lead_id)
    order by s.lead_id limit 100
  ), mail as (
    insert into public.prephub_audit_outbox(event_key,lead_id,channel,purpose,subject,content)
    select c.event_key,c.lead_id,'email','next_step','Pick up your PREPHUB plan',c.message
    from candidates c where c.email_allowed
    on conflict(event_key,channel) do nothing returning id
  ), texts as (
    insert into private.prephub_sms_queue(event_key,lead_id,phone,kind,due_at,expires_at,context)
    select c.event_key,c.lead_id,c.phone,'manual',now(),now()+interval '3 days',
      jsonb_build_object('body',c.message||' https://www.dpahelpcenter.com/prephub/',
        'audit_guard',true,'score',c.score,'section',c.next_section,'started',false,'weekly_75_key',c.event_key,'lead_id',c.lead_id)
    from candidates c where c.score=75 and not c.email_allowed and c.phone is not null
      and exists(select from private.prephub_sms_release where activated_at<=now())
      and public.prephub_audit_sms_spacing(c.lead_id,c.phone)
    on conflict(event_key) do nothing returning id
  )
  select (select count(*) from mail)::integer+(select count(*) from texts)::integer;
$$;
create or replace function public.prephub_enqueue_released_score_email()
returns integer language plpgsql security definer set search_path='' as $$
declare email_count integer;
begin
  with candidates as (
    select l.id,l.next_section,l.current_readiness_score,l.first_name,l.nurture_track,
      coalesce(l.app_started,false) started,
      case when l.nurture_track='dpa' then
        case when l.app_started then 'Your application is still in progress. Use the application link to continue and check which documents are needed.'
        else 'You reached 100% readiness. If you are ready to continue, open your application and take the next step.' end
      else 'Your PREPHUB readiness is '||l.current_readiness_score||'%. '||
        case when last_section.task_key is not null then 'You last completed '||replace(last_section.task_key,'_',' ')||'. ' else '' end||
        'Your next section is '||replace(l.next_section,'_',' ')||'.' end as text,
      'next-step:'||l.id||':'||l.current_readiness_score||':'||coalesce(l.next_section,'dpa')||':'||
        coalesce(l.section_completed_at::text,l.dpa_entered_at::text,'begin')||':'||coalesce(l.app_started,false) as event_key
    from public.prephub_autopilot_snapshot l
    left join public.prephub_applications application on application.lead_id=l.id
    left join lateral (select task_key from public.preparation_tasks t where t.lead_id=l.id and t.completed
      order by t.completed_at desc nulls last limit 1) last_section on true
    where l.stop_reason is null and not coalesce(l.call_paused,false) and application.submitted_at is null
      and l.nurture_track='dpa'
      and now()>=coalesce(application.updated_at,l.dpa_entered_at,l.created_at)+interval '48 hours'
    order by (l.current_readiness_score=75) desc,l.created_at
  ), email_jobs as (
    insert into public.prephub_audit_outbox(event_key,lead_id,channel,purpose,subject,content)
    select event_key,id,'email','next_step','Your DPA application next step',text
    from candidates where exists(select from public.prephub_autopilot_settings settings
      where settings.id and not settings.paused and settings.enabled
        and (settings.pilot_lead_id is null or settings.pilot_lead_id=candidates.id))
      and public.prephub_audit_consent_email_allowed(id)
      and not public.prephub_access_priority_pending(id)
      and not exists(select from public.prephub_audit_outbox o where o.lead_id=candidates.id and o.channel='email'
        and o.status in ('pending','sending','sent','needs_review') and o.created_at>now()-interval '24 hours')
      and not exists(select from public.lead_communications c where c.lead_id=candidates.id and c.channel='email'
        and c.direction='outbound' and c.occurred_at>now()-interval '24 hours')
    on conflict(event_key,channel) do nothing returning id
  )
  select count(*) into email_count from email_jobs;
  return email_count;
end;
$$;
create or replace function private.nancy_track_owns_touch(p_lead uuid,p_step text,p_due timestamptz)
returns boolean language sql stable set search_path = '' as $$
  select case
    when p_step='welcome_email' then
      now()<p_due+interval '2 days'
      or exists (select 1 from public.lead_communications c
        where c.lead_id=p_lead and c.direction='outbound' and c.channel='email'
          and (c.template_key ~ '(intake|autopilot|manychat).*welcome' or c.template_key='prephub_dpa_journey_ready')
          and c.status in ('sent','delivered','opened','clicked','accepted','queued'))
    when p_step='prephub_login' then
      now()<p_due+interval '1 day'
      or exists (select 1 from private.prephub_sms_queue q where q.lead_id=p_lead
        and q.kind in ('welcome','login_2','login_4','login_7','login_14')
        and q.status in ('queued','working','sent','uncertain') and (q.status='sent' or q.expires_at>now()))
      or exists (select 1 from public.prephub_autopilot_jobs j
        where j.lead_id=p_lead and j.step_key in ('welcome','day-2','day-5')
        and (j.status in ('sent','needs_review') or j.status in ('pending','working') and (j.expires_at is null or j.expires_at>now())))
      or exists(select 1 from public.lead_communications c where c.lead_id=p_lead
        and c.direction='outbound' and c.channel='email'
        and c.template_key in ('prephub_intake_welcome','prephub_manychat_welcome','prephub_access_recovery')
        and c.status in ('sent','delivered','opened','clicked','accepted','queued'))
    when p_step in ('application_start','application_finish') then
      (p_step='application_start' and now()<p_due+interval '1 day')
      or (p_step='application_finish' and exists(select 1 from private.prephub_dpa_journey_steps j
        where j.lead_id=p_lead and j.step in ('application_open_2d','application_open_5d')
          and now()<j.due_at+interval '1 day'))
      or exists(select 1 from public.prephub_audit_outbox o where o.lead_id=p_lead and o.channel='email'
        and o.status in ('pending','sending','sent','needs_review')
        and (o.event_key like 'dpa-journey:workshop_watched:%'
          or o.event_key like 'dpa-journey:workshop_unwatched_24h:%'
          or o.event_key like 'dpa-journey:application_open_%'
          or o.event_key like 'next-step:%' and o.subject='Your DPA application next step')
        and (p_step='application_start' or o.event_key not like 'dpa-journey:workshop_%'))
      or exists(select 1 from private.prephub_sms_queue q where q.lead_id=p_lead
        and q.status in ('queued','working','sent','uncertain') and (q.status='sent' or q.expires_at>now())
        and (q.kind in ('dpa_start','dpa_resume') or q.context->>'step' in ('workshop_watched','workshop_unwatched_24h','application_open_2d','application_open_5d'))
        and (p_step='application_start' or q.kind='dpa_resume' or q.context->>'step' like 'application_open_%'))
    when p_step='booking' then not exists (select 1 from private.doug_booking_notices n
      where n.lead_id=p_lead and n.kind='invite' and n.status='failed')
    when p_step like 'prephub_%' then true
    else false
  end
$$;
