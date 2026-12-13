create table private.doug_agent_completion_audits (
  audit_id uuid primary key default gen_random_uuid(),
  agent_id text not null,
  task_id text not null,
  score smallint not null check (score between 1 and 10),
  reason text not null,
  completed_at timestamptz not null default now()
);
alter table private.doug_agent_completion_audits enable row level security;

create function private.lifestyle_agents_publish()
returns bigint
language sql
set search_path = ''
as $$
  with reports as (
    select jsonb_agg(a || jsonb_build_object(
      'last_moved_at', coalesce(a->>'reported_at', a->>'started_at'),
      'status_line', case a->>'status'
        when 'waiting_on_doug' then 'I’m waiting on Doug before I can continue.'
        when 'working' then 'I’m working on this now.'
        when 'blocked' then case when (a->>'active')::boolean then 'I’m blocked on this assignment.' else 'I don’t have an active assignment or a current status report.' end
        else case
          when a->>'id' = 'mr-auditor' then 'Nothing to audit right now.'
          when (a->>'active')::boolean then 'I have an assignment and am waiting for a worker to start.'
          else 'I’m available for an assignment.'
        end
      end,
      'audits_today', case when a->>'id' = 'mr-auditor' then (
        select count(*) from private.doug_agent_completion_audits
        where completed_at >= date_trunc('day', now(), 'America/New_York')
      ) end
    ) order by ordinality) as agents
    from jsonb_array_elements(public.lifestyle_agents_owner_feed()->'agents') with ordinality as data(a, ordinality)
  )
  select net.http_post(
    url := 'https://lifestylesix.com/api/internal/agents-status',
    headers := jsonb_build_object('Authorization','Bearer ' || key.decrypted_secret,'Content-Type','application/json'),
    body := jsonb_build_object('agents', reports.agents, 'source_time', floor(extract(epoch from clock_timestamp())*1000)::bigint),
    timeout_milliseconds := 15000
  )
  from vault.decrypted_secrets key cross join reports where key.name='lifestyle_agents_status_push';
$$;
revoke all on function private.lifestyle_agents_publish() from public, anon, authenticated, service_role;
select cron.schedule('lifestyle-agents-status-snapshot','* * * * *','select private.lifestyle_agents_publish()');
