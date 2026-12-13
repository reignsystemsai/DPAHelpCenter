CREATE OR REPLACE FUNCTION private.doug_agent_dashboard_legacy_rows()
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select jsonb_agg(a || jsonb_build_object(
    'task',coalesce(a->>'task',current_ticket.request),
    'active',coalesce((a->>'active')::boolean,false) or
      coalesce(current_ticket.state in ('queued','running','awaiting_approval','blocked'),false),
    'started_at',coalesce(lifecycle.started_at,runner.ran_at,
      case when a->>'started_at' is not null then (a->>'started_at')::timestamptz end),
    'in_progress_at',coalesce(lifecycle.in_progress_at,runner.ran_at,
      case when a->>'status' = 'working' and a->>'started_at' is not null then (a->>'started_at')::timestamptz end),
    'blocked_at',coalesce(lifecycle.blocked_at,
      case when current_ticket.state in ('blocked','failed','declined') then current_ticket.updated_at end),
    'blocked_reason',coalesce(lifecycle.blocked_reason,
      case when current_ticket.state in ('blocked','failed','declined') then nullif(current_ticket.progress,'') end),
    'completed_at',coalesce(lifecycle.completed_at,
      case when current_ticket.state = 'completed' then current_ticket.updated_at end),
    'recent_reports',coalesce(reports.items,'[]'::jsonb),
    'conversation',coalesce(conversation.items,'[]'::jsonb)
  ) order by roster.ordinality)
  from jsonb_array_elements(private.lifestyle_agents_skill_roster()) with ordinality as roster(a,ordinality)
  left join lateral (
    select t.* from private.doug_worker_tickets t
    where (t.assigned_agent = a->>'id' or (t.assigned_agent is null and t.lane = a->>'id')
      or (a->>'id' = 'helix' and t.source_event like 'helix:%')
      or (a->>'id' = 'render-agent' and exists (
        select 1 from private.doug_worker_runs run where run.ticket_id = t.id and run.mode = 'launcher')))
      and (t.request = a->>'task' or t.request = a->>'assignment_task' or t.source_event like 'agents:%'
        or t.state = 'completed')
    order by case when t.request = a->>'task' then 0 when t.request = a->>'assignment_task' then 1 else 2 end,
      t.updated_at desc limit 1
  ) current_ticket on true
  left join lateral (
    select min(happened_at) filter(where state='running') started_at,
      max(happened_at) filter(where state='running') in_progress_at,
      max(happened_at) filter(where state in ('blocked','failed','declined')) blocked_at,
      max(happened_at) filter(where state='completed') completed_at,
      (array_agg(nullif(detail,'') order by id desc) filter(where state in ('blocked','failed','declined')))[1] blocked_reason
    from private.doug_agent_task_events where ticket_id = current_ticket.id
  ) lifecycle on true
  left join lateral (
    select ran_at from private.doug_worker_runs where ticket_id = current_ticket.id order by ran_at desc limit 1
  ) runner on true
  left join lateral (
    select jsonb_agg(jsonb_build_object('at',at,'text',detail) order by at desc) items
    from (
      select happened_at as at, detail from private.doug_agent_task_events
      where ticket_id = current_ticket.id and nullif(detail,'') is not null
      union
      select reported_at,last_report from private.doug_agent_reports
      where agent_id = a->>'id' and nullif(last_report,'') is not null
      order by at desc limit 5
    ) recent
  ) reports on true
  left join lateral (
    select jsonb_agg(jsonb_build_object('id',id,'role',role,'at',at,'text',body) order by at,id) items
    from (
      select d.message_id::text as id,'owner' as role,d.sent_at as at,t.request as body
      from private.doug_agent_dialogue d join private.doug_worker_tickets t on t.id=d.ticket_id where d.agent_id=a->>'id'
      union all
      select d.message_id||':reply','agent',d.replied_at,d.reply
      from private.doug_agent_dialogue d where d.agent_id=a->>'id' and d.reply is not null
      union all
      select e.id||':update','queue',e.happened_at,e.detail
      from private.doug_agent_dialogue d join private.doug_agent_task_events e on e.ticket_id=d.ticket_id
      where d.agent_id=a->>'id' and nullif(e.detail,'') is not null
      order by at desc limit 20
    ) thread
  ) conversation on true;
$function$;

create or replace function private.doug_agent_dashboard_rows()
returns jsonb language sql stable set search_path = ''
as $$
  with aliases (old_id, agent_id) as (
    values ('dispatcher','helix'), ('agents-tab','render-agent'), ('prove','mr-auditor'),
      ('ledger','mr-auditor'), ('mason','render-agent'), ('contacts','cody'),
      ('nova','dot'), ('iris','approvals'), ('gate','approvals'), ('auditor','mr-auditor'),
      ('launcher','render-agent'), ('dex','render-agent'), ('autopilot','helix'),
      ('nudges','helix'), ('lead-capture','daisy'), ('invoices','helix')
  ), tickets as (
    select t.*, coalesce(alias.agent_id, t.assigned_agent, t.lane) as owner_id
    from private.doug_worker_tickets t
    left join aliases alias on alias.old_id = coalesce(t.assigned_agent, t.lane)
  ), roster as (
    select s.agent_id, s.roster_order, r.a, report.task as reported_task, report.status as reported_status,
      report.started_at as reported_start, report.estimated_finish_at as reported_eta,
      report.reported_at as report_at, report.last_report
    from jsonb_array_elements(private.doug_agent_dashboard_legacy_rows()) r(a)
    join private.doug_agent_skill_sheets s on s.agent_id = r.a->>'id' and s.roster_order between 1 and 15
    left join private.doug_agent_reports report on report.agent_id = s.agent_id
  ), facts as (
    select r.*, t.id as ticket_id, t.request as ticket_task, t.state as ticket_state, t.updated_at as ticket_at,
      t.progress, t.lease_until,
      (select max(e.happened_at) from private.doug_agent_task_events e
        where e.ticket_id=t.id and e.state='running') as ticket_started_at,
      (select max(e.happened_at) from private.doug_agent_task_events e where e.ticket_id=t.id) as ticket_movement,
      done.item as latest_completion,
      (r.reported_status = 'working' and nullif(r.reported_task, '') is not null and
        not exists (
          select 1 from tickets finished where finished.owner_id=r.agent_id and finished.request=r.reported_task
            and finished.state in ('completed','blocked','failed','declined')
            and finished.updated_at >= r.report_at
        ) and (t.updated_at is null or r.report_at >= t.updated_at or t.state <> 'running')) is true as report_is_working
    from roster r
    left join lateral (
      select t.* from tickets t where t.owner_id=r.agent_id
        and (t.state in ('queued','running','awaiting_approval')
          or (t.state in ('blocked','failed') and t.assigned_agent=r.agent_id and t.updated_at >= now()-interval '1 day'
            and t.updated_at >= coalesce(r.report_at, '-infinity'::timestamptz)))
      order by case t.state when 'running' then 0 when 'awaiting_approval' then 1 else 2 end,
        t.updated_at desc, t.id limit 1
    ) t on true
    left join lateral (
      select jsonb_build_object('at', c.updated_at, 'task',
         regexp_replace(split_part(c.request, E'\n', 1), '^([^:]{1,24}: )', ''),
         'score', audit.score, 'audit_reason', audit.reason) as item
      from tickets c
      left join lateral (
        select x.score,x.reason from private.doug_agent_completion_audits x
        where x.agent_id=r.agent_id and x.task_id=c.id::text order by x.completed_at desc limit 1
      ) audit on true
      where c.owner_id = r.agent_id and c.state='completed'
      order by c.updated_at desc,c.id limit 1
    ) done on true
  ), summary as (
    select f.*,
      case when report_is_working then 'working'
        when ticket_state='running' and lease_until is not null and lease_until <= now() then 'blocked'
        when ticket_state='running' then 'working'
        when ticket_state='awaiting_approval' or (ticket_state is null and a->>'status'='waiting_on_doug') then 'waiting_on_doug'
        when ticket_state in ('blocked','failed') then 'blocked'
        when ticket_state='queued' then 'queued'
        else 'idle' end as status,
      case when report_is_working then coalesce(reported_start, report_at)
        when ticket_state='running' then coalesce(ticket_started_at,ticket_at) end as start_at,
      case when report_is_working then report_at else coalesce(ticket_movement,ticket_at) end as moved_at
    from facts f
  )
  select coalesce(jsonb_agg(a || jsonb_build_object(
    'status', status, 'active', status <> 'idle',
    'task', case when report_is_working then reported_task when ticket_id is not null then ticket_task
      when status='waiting_on_doug' then a->>'task' end,
    'status_line', case when report_is_working then coalesce(last_report,'I’m working on this now.')
      when status='working' then coalesce(nullif(progress,''),'I’m working on this now.')
      when status='waiting_on_doug' then 'I’m waiting on Doug before I can continue.'
      when status='queued' then 'Waiting to start.'
      when status='blocked' then case when ticket_state='running' then 'The run stopped reporting before its lease expired.'
        else coalesce(nullif(progress,''),'This task is blocked.') end
      else 'Idle' end,
    'last_moved_at', case when status='working' then moved_at end,
    'started_at', start_at, 'in_progress_at', case when status='working' then start_at end,
    'blocked_at', case when status='blocked' then case when ticket_state='running' then lease_until else ticket_at end end,
    'blocked_reason', case when status='blocked' then case when ticket_state='running' then 'The run lease expired.'
      else nullif(progress,'') end end,
    'completed_at', null,
    'estimated_finish_at', case when status='working' then coalesce(
      case when report_is_working then reported_eta end, greatest(start_at,moved_at)+interval '15 minutes') end,
    'eta_source', case when status='working' and (not report_is_working or reported_eta is null)
      then 'dashboard_estimate' when status='working' then 'reported' end,
    'latest_completion', latest_completion
  ) order by roster_order), '[]'::jsonb) from summary;
$$;

revoke all on function private.doug_agent_dashboard_legacy_rows() from public, anon, authenticated, service_role;

-- Move only unclaimed legacy tickets. The existing lane, approval and continuation remain intact.
with assignments (old_id, agent_id) as (
  values ('dispatcher','helix'), ('agents-tab','render-agent'), ('prove','mr-auditor'),
    ('ledger','mr-auditor'), ('mason','render-agent'), ('contacts','cody')
)
update private.doug_worker_tickets t
set assigned_agent = a.agent_id, route_reason = coalesce(t.route_reason, 'Moved to the approved agent team.')
from assignments a
where t.assigned_agent=a.old_id and t.state='queued' and t.lease is null and t.approval_id is null;
