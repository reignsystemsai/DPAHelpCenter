create function public.lifestyle_agents_owner_feed()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with agents as (
    select a.id,
      case a.id when 'nova' then 'Cody' else a.name end as name,
      case a.id when 'nova' then 'ManyChat and Dot developer' else a.role end as role,
      a.avatar, a."group", a.status, a.task, a.started_at, a.estimated_finish_at, a.last_report, a.reported_at,
      case a.assigned_to when 'Nova' then 'Cody' else a.assigned_to end as assigned_to,
      a.route_category,
      coalesce(nullif(btrim(a.task),'') is not null and
        (a.status <> 'idle' or a.assigned_to is not null or
          a.last_report = 'Assigned and waiting for a worker claim.'), false) as active
    from private.doug_live_agents a
    union all
    select 'mr-auditor','Mr. Auditor','Audits completed agent work','🕵️','Command',
      case when r.status in ('working','waiting_on_doug') and r.reported_at < now() - interval '2 hours'
        then 'blocked' else coalesce(r.status,'idle') end,
      r.task,r.started_at,r.estimated_finish_at,coalesce(r.last_report,'No server report yet.'),
      r.reported_at,null,null,coalesce(r.task is not null and r.status <> 'idle',false)
    from (values (1)) as roster(entry)
    left join private.doug_agent_reports r on r.agent_id = 'mr-auditor'
  )
  select jsonb_build_object('agents',coalesce(jsonb_agg(to_jsonb(a) order by
    case a."group" when 'Command' then 0 when 'Dispatcher helpers' then 1 when 'Assistants' then 2 else 3 end,
    case a.id when 'helix' then 0 when 'render-agent' then 1 when 'dispatcher' then 2 else 3 end,
    a.name), '[]'::jsonb))
  from agents a;
$$;
revoke all on function public.lifestyle_agents_owner_feed() from public, anon, authenticated;
grant execute on function public.lifestyle_agents_owner_feed() to service_role;
