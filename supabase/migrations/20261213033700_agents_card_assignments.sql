-- Include the assigned queue in both existing authenticated Agents feeds.
create function private.doug_agent_card_assignments(p_agent jsonb)
returns jsonb language sql stable set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', work.id,
    'request', work.request,
    'state', work.card_state,
    'progress', work.progress,
    'estimated_finish_at', case when work.request=p_agent->>'task' then p_agent->>'estimated_finish_at' end,
    'updated_at', work.updated_at,
    'audit_score', score.score
  ) order by work.sort_order, work.updated_at desc, work.id), '[]'::jsonb)
  from (
    select t.id,t.request,t.progress,t.updated_at,
      case when j.status='running' and j.lease_until>now() then 'running'
           when t.state='blocked' and j.ticket_id is null
              and t.progress='I have this assignment and need a connected worker to start.' then 'queued'
           else t.state end as card_state,
      case when t.state='running' or (j.status='running' and j.lease_until>now()) then 0
           when t.state in ('queued','blocked','awaiting_approval') then 1 else 2 end as sort_order
    from private.doug_worker_tickets t
    left join private.doug_specialist_jobs j on j.ticket_id=t.id
    where t.assigned_agent=p_agent->>'id'
      and (t.state in ('queued','running','blocked','awaiting_approval')
        or (t.state='completed' and t.updated_at >= date_trunc('day',now(),'America/New_York')))
    order by sort_order,t.updated_at desc,t.id limit 40
  ) work
  left join lateral (
    select audit.score from private.doug_agent_completion_audits audit
    where audit.task_id=work.id::text order by audit.completed_at desc limit 1
  ) score on true;
$$;
revoke all on function private.doug_agent_card_assignments(jsonb) from public, anon, authenticated, service_role;

create or replace function private.doug_agent_add_run_metrics(p_agent jsonb)
returns jsonb language sql stable set search_path = ''
as $$
  select p_agent || private.doug_agent_run_metrics(p_agent->>'id') ||
    jsonb_build_object(
      'assignments',private.doug_agent_card_assignments(p_agent),
      'audit_counts',case when p_agent->>'id'='mr-auditor' then (
        select jsonb_build_object('today',count(*) filter (
          where completed_at >= date_trunc('day',now(),'America/New_York')
        ),'total',count(*)) from private.doug_agent_completion_audits
      ) end,
      'openai_budget', case when p_agent->>'id'='helix' then (
        select jsonb_build_object('metered_month_usd',coalesce(sum(openai_usd),0),
          'cap_usd',50,'warning',coalesce(sum(openai_usd),0)>=40,
          'unmetered_runs',count(*) filter (where openai_usd is null))
        from private.doug_agent_run_events
        where finished_at >= date_trunc('month',now(),'America/New_York')
      ) end
    );
$$;
