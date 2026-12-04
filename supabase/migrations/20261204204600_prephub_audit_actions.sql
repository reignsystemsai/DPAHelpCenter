create function public.prephub_audit_sms_spacing(p_lead uuid,p_phone text,p_job uuid default null)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select from public.prephub_autopilot_snapshot l
    where l.id=p_lead and l.stop_reason is null and not coalesce(l.call_paused,false)
      and private.prephub_sms_can_send(l.id,p_phone)
      and not exists(select from private.prephub_sms_threads t where t.lead_id=l.id and t.pending_since is not null)
      and not exists(select from public.lead_communications c where c.lead_id=l.id and c.channel='email'
        and c.direction='inbound' and c.occurred_at>now()-interval '30 days')
      and not exists(select from private.prephub_sms_queue q where q.phone=p_phone
        and q.id is distinct from p_job and not q.is_test and q.kind<>'owner_forward'
        and (q.status='queued' and q.due_at<=now() or
          q.status in ('sent','working','uncertain') and q.attempted_at>now()-interval '3 days'))
      and (l.created_at+interval '14 days'<=now() or (select count(*) from private.prephub_sms_queue q
        where q.phone=p_phone and q.id is distinct from p_job and not q.is_test and q.kind<>'owner_forward'
          and q.status in ('sent','working','uncertain') and q.attempted_at>now()-interval '14 days')<4));
$$;

create function public.prephub_audit_enqueue_steps()
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  email_count integer;
  sms_count integer;
begin
  if not pg_try_advisory_xact_lock(59209181) then return '{"busy":true}'; end if;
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
    from candidates where public.prephub_audit_allowed_email(id)
      and not exists(select from public.prephub_audit_outbox o where o.lead_id=candidates.id and o.channel='email'
        and o.status in ('pending','sending','sent','needs_review') and o.created_at>now()-interval '24 hours')
      and not exists(select from public.lead_communications c where c.lead_id=candidates.id and c.channel='email'
        and c.direction='outbound' and c.occurred_at>now()-interval '24 hours')
    on conflict(event_key,channel) do nothing returning id
  ), sms_jobs as (
    insert into private.prephub_sms_queue(lead_id,phone,event_key,kind,due_at,expires_at,context)
    select c.id,private.prephub_e164(l.phone),c.event_key,'manual',now(),now()+interval '3 days',
      jsonb_build_object('body',c.text||' '||case when c.nurture_track='dpa' then 'https://www.dpahelpcenter.com/application/'
        else 'https://www.dpahelpcenter.com/prephub/' end,'audit_guard',true,'score',c.current_readiness_score,'section',c.next_section,'started',c.started)
    from candidates c join public.prephub_leads l on l.id=c.id
    where exists(select from private.prephub_sms_release where singleton and activated_at is not null)
      and public.prephub_audit_sms_spacing(c.id,private.prephub_e164(l.phone))
    on conflict (event_key) do nothing returning id
  )
  select (select count(*) from email_jobs),(select count(*) from sms_jobs) into email_count,sms_count;
  return jsonb_build_object('email_queued',email_count,'sms_queued',sms_count);
end;
$$;

create function public.prephub_audit_sms_guard(p_job uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select from private.prephub_sms_queue q where q.id=p_job and (
    not coalesce((q.context->>'audit_guard')::boolean,false)
    or exists(select from public.prephub_autopilot_snapshot l
      left join public.prephub_applications a on a.lead_id=l.id
      where l.id=q.lead_id and l.current_readiness_score=(q.context->>'score')::integer
        and l.next_section is not distinct from q.context->>'section'
        and coalesce(l.app_started,false)=coalesce((q.context->>'started')::boolean,false)
        and a.submitted_at is null and public.prephub_audit_sms_spacing(q.lead_id,q.phone,q.id))));
$$;

revoke all on function public.prephub_audit_sms_spacing(uuid,text,uuid),public.prephub_audit_enqueue_steps(),public.prephub_audit_sms_guard(uuid) from public,anon,authenticated;
grant execute on function public.prephub_audit_sms_spacing(uuid,text,uuid),public.prephub_audit_enqueue_steps(),public.prephub_audit_sms_guard(uuid) to service_role;
