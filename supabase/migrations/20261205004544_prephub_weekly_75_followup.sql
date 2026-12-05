create view private.prephub_weekly_75_state with (security_invoker=true) as
select l.id as lead_id,l.next_section,private.prephub_e164(l.phone) as phone,
  'next-step:weekly75:'||l.id||':'||l.next_section||':'||
    extract(epoch from stage.entered_at)::text||':'||age.week as event_key
from public.prephub_autopilot_snapshot l
join public.prephub_autopilot_settings cfg on cfg.id and cfg.enabled and cfg.production_released and not cfg.paused
  and (cfg.pilot_lead_id is null or cfg.pilot_lead_id=l.id)
cross join lateral (select greatest(l.created_at,l.claimed_at,l.section_completed_at) as entered_at) stage
cross join lateral (select floor(extract(epoch from now()-stage.entered_at)/604800)::integer as week) age
where l.nurture_track='prephub' and l.current_readiness_score=75 and l.next_section is not null
  and l.archived_at is null and l.deleted_at is null and l.purging_at is null
  and l.stop_reason is null and not coalesce(l.call_paused,false) and not coalesce(l.app_started,false)
  and not private.prephub_report_cohort(l.id) and age.week>=1;
revoke all on private.prephub_weekly_75_state from public,anon,authenticated;

create function public.prephub_weekly_75_current(p_lead uuid,p_key text,p_channel text)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select from private.prephub_weekly_75_state s
    where s.lead_id=p_lead and s.event_key=p_key
      and (p_channel='email' and public.prephub_audit_allowed_email(s.lead_id)
        or p_channel='sms' and private.prephub_sms_can_send(s.lead_id,s.phone)));
$$;
revoke all on function public.prephub_weekly_75_current(uuid,text,text) from public,anon,authenticated;
grant execute on function public.prephub_weekly_75_current(uuid,text,text) to service_role;

create function public.prephub_weekly_75_replaces_text(p_job uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select from private.prephub_sms_queue q
    join private.prephub_weekly_75_state s on s.lead_id=q.lead_id
    where q.id=p_job and q.status='working' and q.kind in ('step_7','step_14','step_30'));
$$;
revoke all on function public.prephub_weekly_75_replaces_text(uuid) from public,anon,authenticated;
grant execute on function public.prephub_weekly_75_replaces_text(uuid) to service_role;

create function private.prephub_queue_weekly_75(p_lead uuid default null)
returns integer language sql security definer set search_path='' as $$
  with planner_lock as materialized (select pg_try_advisory_xact_lock(59205075) as held),
  candidates as materialized (
    select s.*, 'Your PREPHUB readiness is 75%. Your next section is '||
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
        'audit_guard',true,'score',75,'section',c.next_section,'started',false,'weekly_75_key',c.event_key,'lead_id',c.lead_id)
    from candidates c where not c.email_allowed and c.phone is not null
      and exists(select from private.prephub_sms_release where activated_at<=now())
      and public.prephub_audit_sms_spacing(c.lead_id,c.phone)
    on conflict(event_key) do nothing returning id
  )
  select (select count(*) from mail)::integer+(select count(*) from texts)::integer;
$$;
revoke all on function private.prephub_queue_weekly_75(uuid) from public,anon,authenticated;

select cron.schedule('prephub-weekly-75-followup','*/10 * * * *',
  $job$select private.prephub_queue_weekly_75()$job$);
