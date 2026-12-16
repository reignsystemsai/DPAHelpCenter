-- DPA Ready handoff steps: Application (16), Live call (17), Meetup (18), Lender pre-approval (19).
-- Adds action 19 so a Manager can record a lender pre-approval the same way as a live call or meetup.
alter table public.manager_prephub_activity drop constraint if exists manager_prephub_activity_action_check;
alter table public.manager_prephub_activity add constraint manager_prephub_activity_action_check check (action between 0 and 19);

create or replace function public.manager_record_prephub_agent_contact(p_lead uuid,p_action integer)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not coalesce(private.is_manager(),false) then
    raise exception 'Manager access required' using errcode='42501';
  end if;
  if p_action is null or p_action not in (17,18,19) then raise exception 'Unknown agent contact action'; end if;
  if not exists (
    select 1 from public.prephub_leads l left join public.lead_operations o on o.lead_id=l.id
    where l.id=p_lead and o.archived_at is null and o.deleted_at is null and o.purging_at is null
      and not private.prephub_report_cohort(l.id)
  ) then raise exception 'PrepHub lead unavailable'; end if;
  insert into public.prephub_workflow_events(lead_id,event_key,event_type,data)
  values (p_lead,'manager-agent-contact:' || p_lead || ':' || p_action,
    case p_action when 17 then 'manager_spoke_with_agent' when 18 then 'manager_met_agent' else 'manager_lender_preapproval' end,
    jsonb_build_object('actor_id',auth.uid()))
  on conflict (event_key) do nothing;
end;
$$;
revoke all on function public.manager_record_prephub_agent_contact(uuid,integer) from public, anon, authenticated;
grant execute on function public.manager_record_prephub_agent_contact(uuid,integer) to authenticated;

create or replace function private.manager_prephub_signals(p_lead uuid default null)
returns table(lead_id uuid, action integer, occurred_at timestamptz)
language sql stable set search_path = '' as $$
  with leads as materialized (
    select l.id,l.created_at,l.claimed_at
    from public.prephub_leads l
    where p_lead is null or l.id=p_lead
  ), communications as (
    select c.lead_id,s.action,coalesce(c.occurred_at,c.created_at) as at
    from public.lead_communications c join leads l on l.id=c.lead_id
    cross join lateral (values
      (1,c.channel='email' and c.direction='outbound' and
        (c.status='opened' or c.metadata->>'resend_open_seen'='true' or c.metadata->>'prephub_open_seen'='true') and not (c.metadata ? 'prephub_open_at')),
      (2,c.channel='email' and c.direction='outbound' and c.status='clicked' and not (c.metadata ? 'prephub_click_at')),
      (3,c.channel='email' and c.direction='inbound' and c.provider<>'prephub'),
      (4,c.channel='sms' and c.direction='inbound'),
      (6,c.channel='call' and c.direction='outbound' and c.provider='helux'
        and (c.status='answered' or c.metadata->>'client_response_recorded'='true')),
      (7,c.channel='call' and c.direction='inbound' and
        (c.status in ('answered','completed') or c.metadata->>'client_response_recorded'='true')),
      (14,c.channel='call' and coalesce(c.metadata->>'doug_transfer_status',c.metadata->>'transfer_result') in ('bridged','answered'))
    ) s(action,verified)
    where s.verified and c.status not in ('failed','queued','canceled')
  ), signals as (
    select * from communications
    union all select l.id,0,l.created_at from leads l
    union all select a.lead_id,s.action,s.at from private.prephub_email_activity a join leads l on l.id=a.lead_id
      cross join lateral (values (1,a.opened_at),(2,a.clicked_at)) s(action,at)
    union all select c.lead_id,5,m.occurred_at from public.ig_dm_conversations c join leads l on l.id=c.lead_id
      join public.ig_dm_messages m on m.conversation_id=c.id where c.is_test is not true and m.direction='inbound'
    union all select d.lead_id,5,t.last_inbound_at from private.dot_prephub_links d join leads l on l.id=d.lead_id
      join public.prephub_dot_ig_agent_thread t on t.contact_id=d.contact_id where d.is_test is not true
    union all select h.lead_id,6,h.last_call_at from public.helux_cases h join leads l on l.id=h.lead_id
      where h.direction='outbound' and lower(h.ai_agent)='daisy'
        and h.metadata->>'deleted_at' is null and h.metadata->>'archived_at' is null
        and (h.metadata->>'client_response_recorded'='true' or
          regexp_replace(lower(h.last_call_result),'[[:space:]-]+','_','g') in
          ('answered','connected','interested','callback_requested','callback_scheduled','human_answered','conversation_completed'))
    union all select w.lead_id,8,w.started_at from public.webinar_watch_sessions w join leads l on l.id=w.lead_id
      where w.kind='on_demand' and w.watched_seconds>0
    union all select l.id,9,l.claimed_at from leads l
    union all select p.lead_id,9,p.seen_at from public.prephub_page_presence p join leads l on l.id=p.lead_id
      where p.user_id is not null
    union all select p.lead_id,10,p.seen_at from public.prephub_page_presence p join leads l on l.id=p.lead_id
      where p.user_id is not null and p.visible and p.tab in ('credit','income','employment','taxes')
    union all select t.lead_id,11,t.completed_at from public.preparation_tasks t join leads l on l.id=t.lead_id
      where t.completed and t.task_key in ('credit','dti','job','taxes')
    union all select d.lead_id,12,coalesce(d.saved_at,d.created_at)
      from public.prephub_documents d join leads l on l.id=d.lead_id where d.state='saved'
    union all select r.lead_id,12,r.created_at from public.prephub_credit_reports r join leads l on l.id=r.lead_id
    union all select b.lead_id,s.action,s.at from private.doug_live_bookings b join leads l on l.id=b.lead_id
      cross join lateral (values (13,b.booked_at),(14,b.completed_at)) s(action,at)
    union all select w.lead_id,15,w.joined_at from private.prephub_live_joins w join leads l on l.id=w.lead_id
    union all select a.lead_id,16,a.occurred_at from public.prephub_application_audit a join leads l on l.id=a.lead_id
      where a.event in ('created','submitted')
    union all select a.lead_id,16,a.created_at from public.prephub_application_starts a join leads l on l.id=a.lead_id
    union all select a.lead_id,16,coalesce(a.submitted_at,a.updated_at)
      from public.prephub_applications a join leads l on l.id=a.lead_id
      where not exists(select 1 from public.prephub_application_audit audit
        where audit.lead_id=a.lead_id and audit.event in ('created','submitted'))
    union all select o.lead_id,16,o.updated_at from public.lead_operations o join leads l on l.id=o.lead_id
      where o.app_started and not exists(select 1 from public.prephub_applications a where a.lead_id=o.lead_id)
        and not exists(select 1 from public.prephub_application_starts a where a.lead_id=o.lead_id)
        and not exists(select 1 from public.prephub_application_audit a where a.lead_id=o.lead_id and a.event in ('created','submitted'))
    union all select r.lead_id,8,r.attended_at from public.webinar_registrations r join leads l on l.id=r.lead_id
      where r.watched_percent>0

    union all select e.lead_id,s.action,e.created_at from public.prephub_workflow_events e join leads l on l.id=e.lead_id
      join (values ('manager_track_opened',10),('manager_spoke_with_agent',17),('manager_met_agent',18),('manager_lender_preapproval',19)) s(kind,action)
        on s.kind=e.event_type
  )
  select distinct s.lead_id,s.action,s.at from signals s
  where s.at is not null;
$$;
revoke all on function private.manager_prephub_signals(uuid) from public, anon, authenticated;
