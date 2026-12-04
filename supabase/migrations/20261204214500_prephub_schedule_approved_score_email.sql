create function public.prephub_enqueue_released_score_email()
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
      and (l.current_readiness_score=75 and l.next_section is not null
        or l.nurture_track='dpa' and now()>=coalesce(application.updated_at,l.dpa_entered_at,l.created_at)+interval '48 hours')
    order by (l.current_readiness_score=75) desc,l.created_at
  ), email_jobs as (
    insert into public.prephub_audit_outbox(event_key,lead_id,channel,purpose,subject,content)
    select event_key,id,'email','next_step',case when nurture_track='dpa' then 'Your DPA application next step'
      else 'Pick up your PREPHUB plan' end,text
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
revoke all on function public.prephub_enqueue_released_score_email() from public,anon,authenticated;
grant execute on function public.prephub_enqueue_released_score_email() to service_role;

select cron.schedule('prephub-score-email','*/5 * * * *',$cron$
  select public.prephub_enqueue_released_score_email();
$cron$);
