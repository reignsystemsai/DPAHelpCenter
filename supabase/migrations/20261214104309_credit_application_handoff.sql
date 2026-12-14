-- A credit completion is the task that promoted readiness to 100%, not a score
-- inferred from a request for help or a lead who arrived already at 100%.
create function private.prephub_credit_completed_at_handoff(p_lead uuid, p_entered timestamptz)
returns boolean language sql stable set search_path = '' as $$
  select exists (
    select 1 from public.preparation_tasks t
    where t.lead_id = p_lead and t.task_key = 'credit' and t.completed and t.completed_at = p_entered
  ) and not exists (
    select 1 from public.preparation_tasks t
    where t.lead_id = p_lead and t.task_key <> 'credit' and t.completed and t.completed_at >= p_entered
  )
$$;
revoke all on function private.prephub_credit_completed_at_handoff(uuid, timestamptz) from public, anon, authenticated;

create function private.prephub_credit_application_pending(p_lead uuid)
returns boolean language sql stable set search_path = '' as $$
  select exists (
    select 1 from public.prephub_autopilot_snapshot l
    where l.id=p_lead and l.current_readiness_score=100 and l.nurture_track='dpa'
      and l.archived_at is null and l.deleted_at is null and l.purging_at is null
      and l.stop_reason is null and not coalesce(l.call_paused,false)
      and not coalesce(l.app_started,false)
      and not private.prephub_report_cohort(l.id)
      and not exists (select 1 from public.prephub_applications a where a.lead_id=l.id)
      and not exists (select 1 from public.prephub_application_starts a where a.lead_id=l.id)
      and not exists (select 1 from public.prephub_application_access a where a.lead_id=l.id and a.started_at is not null)
      and not exists (select 1 from private.prephub_sms_threads t where t.lead_id=l.id and t.pending_since is not null)
      and not exists (select 1 from public.lead_communications c where c.lead_id=l.id
        and c.direction='inbound' and c.channel='email' and c.occurred_at>=l.dpa_entered_at)
  )
$$;
revoke all on function private.prephub_credit_application_pending(uuid) from public, anon, authenticated;

create function public.prephub_credit_handoff(p_lead uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'first_name', coalesce(nullif(l.first_name,''),'Homebuyer'), 'readiness_score', l.current_readiness_score,
    'pending', private.prephub_credit_application_pending(l.id),
    'submitted', exists (select 1 from public.prephub_applications a
      where a.lead_id=l.id and a.submitted_at is not null),
    'ready_email', case
      when l.credit_plan_request->>'plan_key' in ('self','review','full','sweep') then 'a-100-email'
      when exists (select 1 from public.prephub_credit_workbooks w where w.lead_id=l.id) then 'c-100-email'
      else 'handoff-100-email'
    end
  )
  from public.prephub_autopilot_snapshot l
  where l.id=p_lead and l.nurture_track='dpa' and l.current_readiness_score=100
    and private.prephub_credit_completed_at_handoff(l.id,l.dpa_entered_at)
$$;
revoke all on function public.prephub_credit_handoff(uuid) from public, anon, authenticated;
grant execute on function public.prephub_credit_handoff(uuid) to service_role;

create or replace view private.prephub_dpa_journey_steps with (security_invoker=true) as
select s.*, steps.step, steps.due_at, steps.priority
from private.prephub_dpa_journey_state s
cross join lateral (
  select 'ready'::text as step, s.ready_at as due_at, 10 as priority
  where s.submitted_at is null and s.application_opened_at is null
    and (case when private.prephub_credit_completed_at_handoff(s.lead_id,s.ready_at)
      then private.prephub_credit_application_pending(s.lead_id)
      else s.workshop_id is not null and s.watched_seconds=0 end)
  union all
  select 'workshop_watched', s.ready_at, 20
  where s.submitted_at is null and s.application_opened_at is null and s.watched_seconds>0
    and not private.prephub_credit_completed_at_handoff(s.lead_id,s.ready_at)
  union all
  select 'workshop_unwatched_24h', s.ready_at+interval '24 hours', 30
  where s.workshop_id is not null and s.submitted_at is null and s.application_opened_at is null and s.watched_seconds=0
    and not private.prephub_credit_completed_at_handoff(s.lead_id,s.ready_at)
  union all
  select 'application_open_2d', s.application_opened_at+interval '2 days', 40
  where s.submitted_at is null and s.application_opened_at is not null
    and now()<s.application_opened_at+interval '5 days'
  union all
  select 'application_open_5d', s.application_opened_at+interval '5 days', 50
  where s.submitted_at is null and s.application_opened_at is not null
  union all
  select 'application_submitted', s.submitted_at, 60
  where s.submitted_at>=s.ready_at
) steps;

create or replace function public.prephub_enqueue_released_score_email()
returns integer language plpgsql security definer set search_path='' as $$
declare email_count integer;
begin
  with candidates as (
    select l.id,l.next_section,l.current_readiness_score,l.first_name,l.nurture_track,
      coalesce(l.app_started,false) started, credit.pending as credit_pending,
      case when l.nurture_track='dpa' then
        case when l.app_started then 'Your application is still in progress. Use the application link to continue and check which documents are needed.'
        else 'You reached 100% readiness. If you are ready to continue, open your application and take the next step.' end
      else 'Your PREPHUB readiness is '||l.current_readiness_score||'%. '||
        case when last_section.task_key is not null then 'You last completed '||replace(last_section.task_key,'_',' ')||'. ' else '' end||
        'Your next section is '||replace(l.next_section,'_',' ')||'.' end as text,
      case when credit.pending then 'next-step:credit-application:'||l.id||':'||
        floor(extract(epoch from (now()-l.dpa_entered_at-interval '48 hours'))/604800)::text
      else 'next-step:'||l.id||':'||l.current_readiness_score||':'||coalesce(l.next_section,'dpa')||':'||
        coalesce(l.section_completed_at::text,l.dpa_entered_at::text,'begin')||':'||coalesce(l.app_started,false) end as event_key
    from public.prephub_autopilot_snapshot l
    left join public.prephub_applications application on application.lead_id=l.id
    cross join lateral (select private.prephub_credit_completed_at_handoff(l.id,l.dpa_entered_at)
      and private.prephub_credit_application_pending(l.id) as pending) credit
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
      and (not candidates.credit_pending or not exists(
      select 1 from public.prephub_audit_outbox o
      where o.lead_id=candidates.id and o.event_key like 'next-step:credit-application:%'
        and (o.status in ('pending','sending') or
          o.status in ('sent','needs_review') and coalesce(o.sent_at,o.created_at)>now()-interval '7 days')))
      and not exists(select from public.lead_communications c where c.lead_id=candidates.id and c.channel='email'
        and c.direction='outbound' and c.occurred_at>now()-interval '24 hours')
    on conflict(event_key,channel) do nothing returning id
  )
  select count(*) into email_count from email_jobs;
  return email_count;
end;
$$;
