create or replace function public.prephub_audit_sms_spacing(p_lead uuid,p_phone text,p_job uuid default null)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select from public.prephub_autopilot_snapshot l
    where l.id=p_lead and l.stop_reason is null and not coalesce(l.call_paused,false)
      and private.prephub_sms_can_send(l.id,p_phone)
      and not exists(select from private.prephub_sms_threads t where t.lead_id=l.id and t.pending_since is not null)
      and not exists(select from public.lead_communications c where c.lead_id=l.id and c.channel='email'
        and c.direction='inbound' and c.occurred_at>now()-interval '30 days')
      and not exists(select from private.prephub_sms_queue q where q.phone=p_phone
        and q.id is distinct from p_job and not q.is_test and q.kind<>'owner_forward'
        and (p_job is null and q.status='queued' and q.due_at<=now() or
          q.status in ('sent','working','uncertain') and q.attempted_at>now()-interval '3 days'))
      and (l.created_at+interval '14 days'<=now() or (select count(*) from private.prephub_sms_queue q
        where q.phone=p_phone and q.id is distinct from p_job and not q.is_test and q.kind<>'owner_forward'
          and q.status in ('sent','working','uncertain') and q.attempted_at>now()-interval '14 days')<4));
$$;

create or replace function public.prephub_audit_sms_guard(p_job uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select from private.prephub_sms_queue q where q.id=p_job and (
    q.kind='owner_forward'
    or (q.kind='manual' and not coalesce((q.context->>'audit_guard')::boolean,false)
      and not q.context ? 'call_action_id')
    or (public.prephub_audit_sms_spacing(q.lead_id,q.phone,q.id)
      and (not coalesce((q.context->>'audit_guard')::boolean,false)
        or exists(select from public.prephub_autopilot_snapshot l
          left join public.prephub_applications a on a.lead_id=l.id
          where l.id=q.lead_id and l.current_readiness_score=(q.context->>'score')::integer
            and l.next_section is not distinct from q.context->>'section'
            and coalesce(l.app_started,false)=coalesce((q.context->>'started')::boolean,false)
            and a.submitted_at is null)))));
$$;
