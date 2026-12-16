-- A per-lead activity ledger retains timestamps when a source record is updated.
-- Realtime access is restricted to active Managers. Lead details stay in the existing tables.
create table public.manager_prephub_activity (
  lead_id uuid not null references public.prephub_leads(id) on delete cascade,
  action integer not null check (action between 0 and 18),
  occurred_at timestamptz not null,
  primary key (lead_id, action, occurred_at)
);
alter table public.manager_prephub_activity enable row level security;
revoke all on public.manager_prephub_activity from public, anon, authenticated;
grant select on public.manager_prephub_activity to authenticated;
create policy manager_prephub_activity_read on public.manager_prephub_activity
  for select to authenticated using ((select private.is_manager()));

create function private.manager_prephub_signals(p_lead uuid default null)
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
      join (values ('manager_track_opened',10),('manager_spoke_with_agent',17),('manager_met_agent',18)) s(kind,action)
        on s.kind=e.event_type
  )
  select distinct s.lead_id,s.action,s.at from signals s
  where s.at is not null;
$$;
revoke all on function private.manager_prephub_signals(uuid) from public, anon, authenticated;

create function private.capture_manager_prephub_activity()
returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  row_data jsonb := to_jsonb(new);
  lead uuid;
begin
  if tg_table_name = 'prephub_page_presence' and tg_op = 'UPDATE'
    and (row_data->'user_id') is not distinct from (to_jsonb(old)->'user_id')
    and (row_data->'session_id') is not distinct from (to_jsonb(old)->'session_id')
    and (row_data->'tab') is not distinct from (to_jsonb(old)->'tab')
    and (row_data->'visible') is not distinct from (to_jsonb(old)->'visible') then
    return new;
  end if;
  if tg_table_name = 'prephub_leads' then
    lead := (row_data->>'id')::uuid;
  elsif tg_table_name = 'ig_dm_messages' then
    if row_data->>'direction' = 'inbound' then
      select c.lead_id into lead from public.ig_dm_conversations c
      where c.id=(row_data->>'conversation_id')::uuid and c.is_test is not true;
    end if;
  elsif tg_table_name = 'prephub_dot_ig_agent_thread' then
    select link.lead_id into lead from private.dot_prephub_links link
    where link.contact_id=row_data->>'contact_id' and link.is_test is not true;
  else
    lead := (row_data->>'lead_id')::uuid;
  end if;
  if lead is not null and exists(select 1 from public.prephub_leads l where l.id=lead) then
    insert into public.manager_prephub_activity (lead_id,action,occurred_at)
    select s.lead_id,s.action,s.occurred_at from private.manager_prephub_signals(lead) s
    order by s.action,s.occurred_at
    on conflict do nothing;
  end if;
  return new;
end;
$$;
revoke all on function private.capture_manager_prephub_activity() from public, anon, authenticated;

-- Record against the same evidence query for backfill and all future writes.
do $$
declare source regclass;
begin
  foreach source in array array[
    'public.prephub_leads'::regclass,'public.lead_operations'::regclass,'public.lead_communications'::regclass,
    'private.prephub_email_activity'::regclass,'public.ig_dm_conversations'::regclass,
    'public.ig_dm_messages'::regclass,'private.dot_prephub_links'::regclass,
    'public.prephub_dot_ig_agent_thread'::regclass,'public.helux_cases'::regclass,
    'public.webinar_watch_sessions'::regclass,'public.webinar_registrations'::regclass,
    'public.prephub_page_presence'::regclass,'public.preparation_tasks'::regclass,
    'public.prephub_documents'::regclass,'public.prephub_credit_reports'::regclass,
    'private.doug_live_bookings'::regclass,'private.prephub_live_joins'::regclass,
    'public.prephub_application_audit'::regclass,'public.prephub_application_starts'::regclass,
    'public.prephub_applications'::regclass,'public.prephub_workflow_events'::regclass
  ] loop
    execute format('create trigger capture_manager_prephub_activity after insert or update on %s
      for each row execute function private.capture_manager_prephub_activity()', source);
  end loop;
end;
$$;

insert into public.manager_prephub_activity (lead_id,action,occurred_at)
select * from private.manager_prephub_signals() on conflict do nothing;

alter publication supabase_realtime add table public.manager_prephub_activity;

create function public.manager_prephub_numbers()
returns jsonb
language sql stable security definer set search_path = '' as $$
  with leads as materialized (
    select l.id, (l.created_at at time zone 'America/New_York')::date intake_day,
      private.prephub_reporting_source(l.assessment) source
    from public.prephub_leads l
    left join public.lead_operations o on o.lead_id=l.id
    where (select auth.uid()) is not null and (select private.is_manager())
      and o.archived_at is null and o.deleted_at is null and o.purging_at is null
      and not private.prephub_report_cohort(l.id)
      and l.assessment#>>'{manychat,is_test}' is distinct from 'true'
  ), ranges as (
    select a.lead_id,a.action,min(a.occurred_at) first_at,max(a.occurred_at) last_at,
      array_agg(distinct (a.occurred_at at time zone 'America/New_York')::date
        order by (a.occurred_at at time zone 'America/New_York')::date) days
    from public.manager_prephub_activity a join leads l on l.id=a.lead_id
    where a.action>0 and a.occurred_at<=now() group by a.lead_id,a.action
  ), engagement as (
    select lead_id,jsonb_object_agg(action,jsonb_build_object('first',first_at,'last',last_at,'days',days)) items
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
  select coalesce(jsonb_agg(jsonb_build_object('id',l.id,'intake_day',l.intake_day,'source',l.source,
    'actions',coalesce(e.items,'{}'::jsonb),
    'deliveries',coalesce(d.items,'[]'::jsonb),'tracks',coalesce(t.items,'{}'::jsonb)) order by l.intake_day desc,l.id), '[]'::jsonb)
  from leads l left join engagement e on e.lead_id=l.id left join deliveries d on d.lead_id=l.id left join tracks t on t.lead_id=l.id
$$;
revoke all on function public.manager_prephub_numbers() from public, anon, authenticated;
grant execute on function public.manager_prephub_numbers() to authenticated;
