create or replace function private.doug_agent_run_record(
  p_run_id uuid, p_event text, p_agent_id text, p_ticket_id uuid,
  p_started_at timestamptz, p_finished_at timestamptz, p_data jsonb
)
returns void language sql set search_path = ''
as $$
  with usage as (
    select left(p_data->'usage'->>'model', 100) as model,
      case when p_data->'usage'->>'input_tokens' ~ '^[0-9]{1,8}$'
        then (p_data->'usage'->>'input_tokens')::integer end as input_tokens,
      case when p_data->'usage'->>'output_tokens' ~ '^[0-9]{1,8}$'
        then (p_data->'usage'->>'output_tokens')::integer end as output_tokens,
      case when p_data->'usage'->>'cached_input_tokens' ~ '^[0-9]{1,8}$'
        then (p_data->'usage'->>'cached_input_tokens')::integer end as cached_tokens
  )
  insert into private.doug_agent_run_events (
    run_id, event, agent_id, ticket_id, started_at, finished_at,
    render_runtime_ms, rendered_run_id, blocked_reason, model,
    input_tokens, output_tokens, cached_input_tokens, openai_usd
  )
  select p_run_id, p_event, p_agent_id, p_ticket_id, p_started_at, p_finished_at,
    case when p_data->>'render_runtime_ms' ~ '^[0-9]{1,9}$'
      then (p_data->>'render_runtime_ms')::integer end,
    nullif(left(p_data->>'render_run_id', 128), ''),
    nullif(left(p_data->>'blocked_reason', 390), ''),
    model, input_tokens, output_tokens,
    case when cached_tokens <= input_tokens then cached_tokens end,
    -- Standard GPT-4.1 mini rates in USD per million tokens. Unknown usage is null.
    case when model in ('gpt-4.1-mini', 'gpt-4.1-mini-2025-04-14')
        and cached_tokens between 0 and input_tokens then
      ((input_tokens - cached_tokens) * 0.40 + cached_tokens * 0.10 + output_tokens * 1.60) / 1000000
    end
  from usage
  on conflict (run_id, (finished_at is not null)) do update
  set model = excluded.model, input_tokens = excluded.input_tokens,
      output_tokens = excluded.output_tokens, cached_input_tokens = excluded.cached_input_tokens,
      openai_usd = excluded.openai_usd
  where private.doug_agent_run_events.finished_at is null
    and private.doug_agent_run_events.agent_id = excluded.agent_id
    and private.doug_agent_run_events.ticket_id is not distinct from excluded.ticket_id
    and excluded.openai_usd > coalesce(private.doug_agent_run_events.openai_usd, -1);
$$;
revoke all on function private.doug_agent_run_record(uuid,text,text,uuid,timestamptz,timestamptz,jsonb)
  from public, anon, authenticated, service_role;

-- Pick one row per run, retaining the last known cost if a lease expires.
create view private.doug_agent_run_totals with (security_invoker = true) as
select distinct on (agent_id,run_id)
  run_id, event, agent_id, ticket_id, started_at, finished_at, render_runtime_ms,
  rendered_run_id, blocked_reason, input_tokens, output_tokens,
  max(openai_usd) over (partition by agent_id,run_id) as openai_usd,
  coalesce(finished_at,started_at) as cost_at
from private.doug_agent_run_events
order by agent_id,run_id,(finished_at is not null) desc;

revoke all on private.doug_agent_run_totals from public, anon, authenticated, service_role;

create or replace function private.doug_agent_run_metrics(p_agent_id text)
returns jsonb language sql stable set search_path = ''
as $$
  with runs as (
    select * from private.doug_agent_run_totals where agent_id = p_agent_id
  ), latest as (
    select * from runs order by started_at desc, run_id limit 1
  ), totals as (
    select jsonb_build_object(
      'today_usd', coalesce(sum(openai_usd) filter (
        where cost_at >= date_trunc('day', now(), 'America/New_York')
      ), 0),
      'month_usd', coalesce(sum(openai_usd) filter (
        where cost_at >= date_trunc('month', now(), 'America/New_York')
      ), 0),
      'all_time_usd', coalesce(sum(openai_usd), 0),
      'unmetered_runs', count(*) filter (where finished_at is not null and openai_usd is null),
      'render_runtime_today_ms', coalesce(sum(render_runtime_ms) filter (
        where finished_at >= date_trunc('day', now(), 'America/New_York')
      ), 0),
      'render_runtime_month_ms', coalesce(sum(render_runtime_ms) filter (
        where finished_at >= date_trunc('month', now(), 'America/New_York')
      ), 0),
      'render_runtime_all_time_ms', coalesce(sum(render_runtime_ms), 0)
    ) as spend from runs
  )
  select jsonb_build_object(
    'last_run', (select jsonb_build_object(
      'run_id', run_id, 'ticket_id', ticket_id, 'status', event,
      'started_at', started_at, 'finished_at', finished_at,
      'duration_ms', floor(extract(epoch from (finished_at - started_at)) * 1000)::bigint,
      'render_runtime_ms', render_runtime_ms, 'render_run_id', rendered_run_id, 'blocked_reason', blocked_reason,
      'openai_usd', openai_usd, 'input_tokens', input_tokens, 'output_tokens', output_tokens
    ) from latest),
    'openai_spend', totals.spend
  ) from totals;
$$;
revoke all on function private.doug_agent_run_metrics(text) from public, anon, authenticated, service_role;

create or replace function private.doug_agent_add_run_metrics(p_agent jsonb)
returns jsonb language sql stable set search_path = ''
as $$
  select p_agent || private.doug_agent_run_metrics(p_agent->>'id') ||
    jsonb_build_object('openai_budget', case when p_agent->>'id'='helix' then (
      select jsonb_build_object('metered_month_usd',coalesce(sum(openai_usd),0),
        'cap_usd',50,'warning',coalesce(sum(openai_usd),0)>=40,
        'unmetered_runs',count(*) filter (where finished_at is not null and openai_usd is null))
      from private.doug_agent_run_totals
      where cost_at >= date_trunc('month',now(),'America/New_York')
    ) end);
$$;
revoke all on function private.doug_agent_add_run_metrics(jsonb) from public, anon, authenticated, service_role;

create function private.doug_publish_interim_run_spend()
returns trigger language plpgsql set search_path = ''
as $$
begin
  perform private.lifestyle_agents_publish();
  return null;
end;
$$;

revoke all on function private.doug_publish_interim_run_spend() from public, anon, authenticated, service_role;

create trigger doug_publish_interim_run_spend
after update of openai_usd on private.doug_agent_run_events
for each row when (new.event = 'working' and new.openai_usd is distinct from old.openai_usd)
execute function private.doug_publish_interim_run_spend();
