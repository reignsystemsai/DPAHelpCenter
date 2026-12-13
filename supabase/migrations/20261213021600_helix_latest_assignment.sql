create or replace function private.lifestyle_agents_skill_roster()
returns jsonb
language sql stable
set search_path = ''
as $$
  with existing as (
    select entry, ordinality
    from jsonb_array_elements(public.lifestyle_agents_owner_feed()->'agents')
      with ordinality as roster(entry, ordinality)
  ), roster as (
    select entry, ordinality from existing
    union all
    select jsonb_build_object(
      'id', sheet.agent_id, 'name', sheet.display_name, 'role', sheet.title,
      'avatar', sheet.roster_avatar, 'group', sheet.roster_group,
      'status', coalesce(report.status, 'idle'), 'task', report.task,
      'started_at', report.started_at, 'estimated_finish_at', report.estimated_finish_at,
      'last_report', coalesce(report.last_report, 'I’m available for my first assignment.'),
      'reported_at', coalesce(report.reported_at, sheet.registered_at),
      'active', coalesce(report.task is not null and report.status <> 'idle', false)
    ), null::bigint
    from private.doug_agent_skill_sheets sheet
    left join private.doug_agent_reports report on report.agent_id = sheet.agent_id
    where sheet.registered_at is not null
      and not exists (select 1 from existing where entry->>'id' = sheet.agent_id)
  )
  select coalesce(jsonb_agg(a || jsonb_build_object(
      'name', coalesce(sheet.display_name, case when a->>'id' = 'nova' then 'Nova' else a->>'name' end),
      'role', coalesce(sheet.title, a->>'role'),
      'title', coalesce(sheet.title, a->>'role'),
      'skill_sheet', sheet.skills,
      'status', case when sheet.registered_at is not null and ticket.state in ('blocked','failed')
                   and (a->>'status') = 'idle' then 'blocked' else a->>'status' end,
      'task', coalesce(a->>'task', ticket.request),
      'active', (a->>'active')::boolean or ticket.request is not null,
      'assigned_to', case
        when (a->>'id') = 'helix' then coalesce(assignee.display_name, a->>'assigned_to')
        when a->>'assigned_to' = 'Render Agent' then 'Atlas'
        when a->>'assigned_to' = 'Approvals' then 'Gatekeeper'
        else coalesce(a->>'assigned_to', case when ticket.request is not null then coalesce(sheet.display_name, a->>'name') end)
      end,
      'route_category', coalesce(a->>'route_category', ticket.route_category),
      'assignment_task', ticket.request,
      'route_reason', ticket.route_reason,
      'last_report', case when sheet.registered_at is not null then coalesce(ticket.progress, a->>'last_report')
                          else a->>'last_report' end,
      'reported_at', case when sheet.registered_at is not null
        then greatest((a->>'reported_at')::timestamptz, ticket.updated_at)::text
        else coalesce(a->>'reported_at', ticket.updated_at::text) end
    ) order by sheet.roster_order nulls last, ordinality), '[]'::jsonb)
  from roster as source(a, ordinality)
  left join private.doug_agent_skill_sheets sheet on sheet.agent_id = a->>'id'
  left join lateral (
    select t.assigned_agent, t.route_reason, t.request, t.route_category, t.updated_at, t.state, t.progress
    from private.doug_worker_tickets t
    where t.route_reason is not null and (
      (a->>'id' = 'helix' and (t.source in ('sms','voice') or t.source_event like 'helix:%'))
      or (t.request = a->>'task' and t.assigned_agent = a->>'id')
      or (t.assigned_agent = a->>'id' and t.state in ('queued','running','awaiting_approval','blocked'))
    )
    order by t.updated_at desc, t.id limit 1
  ) ticket on true
  left join private.doug_agent_skill_sheets assignee on assignee.agent_id = ticket.assigned_agent;
$$;
