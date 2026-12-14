create function private.prephub_section_follow_up_email_allowed(p_lead uuid,p_event_key text)
returns boolean language sql stable set search_path='' as $$
  select case when p_event_key like 'next-step:weekly75:%:0'
    then public.prephub_audit_consent_email_allowed(p_lead)
    else public.prephub_audit_allowed_email(p_lead) end
$$;
revoke all on function private.prephub_section_follow_up_email_allowed(uuid,text) from public,anon,authenticated;

create or replace function public.prephub_weekly_75_current(p_lead uuid,p_key text,p_channel text)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select from private.prephub_weekly_75_state s
    where s.lead_id=p_lead and s.event_key=p_key
      and (p_channel='email' and private.prephub_section_follow_up_email_allowed(s.lead_id,s.event_key)
        or p_channel='sms' and private.prephub_sms_can_send(s.lead_id,s.phone)));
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
      private.prephub_section_follow_up_email_allowed(s.lead_id,s.event_key) as email_allowed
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
