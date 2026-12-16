-- PrepHub list archival is a reporting state. It never changes the contact's
-- nurture enrollment, consent, DPA record or Manager Trash status.
create function private.record_prephub_track_visit()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.visible and new.tab in ('credit','income','employment','taxes') then
    insert into public.prephub_workflow_events(lead_id,event_key,event_type,data,created_at)
    values (new.lead_id, 'manager-track:' || new.session_id || ':' || new.tab,
      'manager_track_opened', jsonb_build_object('track',new.tab),new.seen_at)
    on conflict (event_key) do nothing;
  end if;
  return new;
end;
$$;
revoke all on function private.record_prephub_track_visit() from public, anon, authenticated;
create trigger manager_prephub_track_visit
after insert or update of tab,visible on public.prephub_page_presence
for each row execute function private.record_prephub_track_visit();

create function public.manager_record_prephub_agent_contact(p_lead uuid,p_action integer)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not coalesce(private.is_manager(),false) then
    raise exception 'Manager access required' using errcode='42501';
  end if;
  if p_action is null or p_action not in (17,18) then raise exception 'Unknown agent contact action'; end if;
  if not exists (
    select 1 from public.prephub_leads l left join public.lead_operations o on o.lead_id=l.id
    where l.id=p_lead and o.archived_at is null and o.deleted_at is null and o.purging_at is null
      and not private.prephub_report_cohort(l.id)
  ) then raise exception 'PrepHub lead unavailable'; end if;
  insert into public.prephub_workflow_events(lead_id,event_key,event_type,data)
  values (p_lead,'manager-agent-contact:' || p_lead || ':' || p_action,
    case p_action when 17 then 'manager_spoke_with_agent' else 'manager_met_agent' end,
    jsonb_build_object('actor_id',auth.uid()))
  on conflict (event_key) do nothing;
end;
$$;
revoke all on function public.manager_record_prephub_agent_contact(uuid,integer) from public, anon, authenticated;
grant execute on function public.manager_record_prephub_agent_contact(uuid,integer) to authenticated;

create function public.manager_prephub_section_evidence()
returns jsonb
language sql stable security definer set search_path = '' as $$
  with leads as materialized (
    select l.id,l.claimed_at
    from public.prephub_leads l
    left join public.lead_operations o on o.lead_id=l.id
    where (select auth.uid()) is not null and (select private.is_manager())
      and o.archived_at is null and o.deleted_at is null and o.purging_at is null
      and not private.prephub_report_cohort(l.id)
      and l.assessment#>>'{manychat,is_test}' is distinct from 'true'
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
    union all select p.lead_id,10,p.seen_at from public.prephub_page_presence p join leads l on l.id=p.lead_id
      where p.visible and p.tab in ('credit','income','employment','taxes')
    union all select t.lead_id,11,t.completed_at from public.preparation_tasks t join leads l on l.id=t.lead_id
      where t.completed and t.task_key in ('credit','dti','job','taxes')
    union all select d.lead_id,12,coalesce(d.saved_at,d.created_at)
      from public.prephub_documents d join leads l on l.id=d.lead_id where d.state='saved'
    union all select r.lead_id,12,r.created_at from public.prephub_credit_reports r join leads l on l.id=r.lead_id
    union all select b.lead_id,s.action,s.at from private.doug_live_bookings b join leads l on l.id=b.lead_id
      cross join lateral (values (13,b.booked_at),(14,b.completed_at)) s(action,at)
    union all select w.lead_id,15,w.joined_at from private.prephub_live_joins w join leads l on l.id=w.lead_id
    union all select a.lead_id,16,a.occurred_at from public.prephub_application_audit a join leads l on l.id=a.lead_id
      where a.event='created'
    union all select e.lead_id,s.action,e.created_at from public.prephub_workflow_events e join leads l on l.id=e.lead_id
      join (values ('manager_track_opened',10),('manager_spoke_with_agent',17),('manager_met_agent',18)) s(kind,action)
        on s.kind=e.event_type
  ), ranges as (
    select lead_id,action,min(at) first_at,max(at) last_at from signals
    where at is not null and at <= now() group by lead_id,action
  ), engagement as (
    select lead_id,jsonb_object_agg(action,jsonb_build_object('first',first_at,'last',last_at)) items
    from ranges group by lead_id
  ), track_activity as (
    select t.lead_id,t.track,
      bool_or(t.working) working,bool_or(t.responded) responded
    from (
      select p.lead_id,p.tab track,true working,false responded
      from public.prephub_page_presence p join leads l on l.id=p.lead_id
      where p.visible and p.tab in ('credit','income','employment','taxes')
      union all
      select e.lead_id,e.data->>'track',true,false
      from public.prephub_workflow_events e join leads l on l.id=e.lead_id
      where e.event_type='manager_track_opened'
      union all
      select p.lead_id,case p.task_key when 'dti' then 'income' when 'job' then 'employment' else p.task_key end,true,false
      from public.preparation_tasks p join leads l on l.id=p.lead_id where p.completed
      union all
      select r.lead_id,'credit',true,false from public.prephub_credit_reports r join leads l on l.id=r.lead_id
      union all
      select e.lead_id,'credit',true,true from private.credit_journey_events e join leads l on l.id=e.lead_id
      where e.kind in ('path','partner_contact','plan_started','going_well','not_started',
        'outside_delay','analysis_question','needs_person','challenge_choice','disputes_sent')
    ) t where t.track is not null group by t.lead_id,t.track
  ), tracks as (
    select lead_id,jsonb_object_agg(track,jsonb_build_object('working',working,'responded',responded)) items
    from track_activity group by lead_id
  ), deliveries as (
    select d.lead_id,jsonb_agg(jsonb_build_object('template',d.template_id,'key',d.event_key,
      'at',case when d.status='accepted' then d.processed_at else d.due_at end,'sent',d.status='accepted')
      order by coalesce(d.processed_at,d.due_at),d.id) items
    from private.credit_journey_deliveries d join leads l on l.id=d.lead_id
    where d.test_run is null and (d.status='accepted' and d.processed_at is not null
      or d.status in ('queued','working') and d.expires_at>now())
    group by d.lead_id
  )
  select coalesce(jsonb_agg(jsonb_build_object('id',l.id,'actions',coalesce(e.items,'{}'::jsonb),
    'deliveries',coalesce(d.items,'[]'::jsonb),'tracks',coalesce(t.items,'{}'::jsonb))), '[]'::jsonb)
  from leads l left join engagement e on e.lead_id=l.id left join deliveries d on d.lead_id=l.id left join tracks t on t.lead_id=l.id
$$;
revoke all on function public.manager_prephub_section_evidence() from public, anon, authenticated;
grant execute on function public.manager_prephub_section_evidence() to authenticated;
