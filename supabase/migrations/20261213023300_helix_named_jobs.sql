-- Store each start and terminal event independently so retries and timeouts retain their costs.
create table private.doug_agent_run_events (
  run_id uuid not null,
  event text not null check (event in ('working','completed','blocked','expired')),
  agent_id text not null references private.doug_agent_skill_sheets(agent_id),
  ticket_id uuid references private.doug_worker_tickets(id),
  started_at timestamptz not null,
  finished_at timestamptz,
  render_runtime_ms integer check (render_runtime_ms >= 0),
  rendered_run_id text,
  blocked_reason text,
  model text,
  input_tokens integer check (input_tokens >= 0),
  output_tokens integer check (output_tokens >= 0),
  cached_input_tokens integer check (cached_input_tokens between 0 and input_tokens),
  openai_usd numeric(14,8),
  check ((event = 'working') = (finished_at is null)),
  check (finished_at is null or finished_at >= started_at)
);
create unique index doug_agent_run_event_phase on private.doug_agent_run_events(run_id, (finished_at is not null));
create index doug_agent_recent_runs on private.doug_agent_run_events(agent_id, coalesce(finished_at, started_at) desc);
alter table private.doug_agent_run_events enable row level security;
revoke all on table private.doug_agent_run_events from public, anon, authenticated, service_role;

alter table private.doug_worker_launcher_settings
  add column legacy_specialist_claims_enabled boolean not null default true,
  add column named_atlas_dispatch_enabled boolean not null default false;

create function private.doug_agent_run_record(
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

create function private.doug_agent_run_metrics(p_agent_id text)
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

create or replace function public.doug_specialist_runner(p_key text, p_action text, p_data jsonb)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  t private.doug_worker_tickets;
  s private.doug_agent_skill_sheets;
  j private.doug_specialist_jobs;
  moment timestamptz := clock_timestamp();
  next_lease uuid := gen_random_uuid();
  message text;
  outcome text;
  artifact text;
  audit_score smallint;
  audit_reason text;
  named_agent text := nullif(p_data->>'agent_id','');
  requested_id uuid;
  metered_usd numeric;
  jobs jsonb;
begin
  if not private.doug_render_agent_key_ok(p_key) then return null; end if;
  if nullif(p_data->>'ticket_id','') is not null then
    if p_data->>'ticket_id' !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then return null; end if;
    requested_id := (p_data->>'ticket_id')::uuid;
  end if;

  if p_action = 'run_report' then
    outcome := p_data->>'status';
    if outcome is null or outcome not in ('working','completed','blocked')
      or named_agent is null
      or coalesce(p_data->>'run_id','') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
      or nullif(p_data->>'started_at','') is null
      or (outcome <> 'working' and nullif(p_data->>'finished_at','') is null)
      or not exists (select 1 from private.doug_agent_skill_sheets where agent_id=named_agent)
    then return null; end if;
    perform private.doug_agent_run_record(
      (p_data->>'run_id')::uuid, outcome, named_agent, requested_id, (p_data->>'started_at')::timestamptz,
      case when outcome <> 'working' then (p_data->>'finished_at')::timestamptz end, p_data
    );
    perform private.lifestyle_agents_publish();
    return jsonb_build_object('status','recorded');
  end if;

  if p_action = 'dispatch' then
    if not exists(select 1 from private.doug_worker_launcher_settings where singleton and enabled) then
      return jsonb_build_object('status','off','jobs','[]'::jsonb);
    end if;
    with candidates as (
      select distinct on (ticket.assigned_agent)
        ticket.assigned_agent as agent_id, ticket.id as ticket_id, coalesce(job.attempts,0) as attempts,
        ticket.created_at as enqueued_at
      from private.doug_worker_tickets ticket
      join private.doug_agent_skill_sheets sheet on sheet.agent_id=ticket.assigned_agent
      left join private.doug_specialist_jobs job on job.ticket_id=ticket.id
      where ticket.state='blocked' and ticket.route_reason is not null
        and sheet.registered_at is not null and sheet.worker_lane is null
        and sheet.agent_id in ('forge','quill','aria','sterling','maverick','echo','reel','barry-school')
        and ((job.ticket_id is null and ticket.progress='I have this assignment and need a connected worker to start.')
             or (job.status='running' and job.lease_until <= moment and job.attempts < 2))
        and not exists (
          select 1 from private.doug_specialist_jobs active where active.agent_id=sheet.agent_id
            and active.status='running' and active.lease_until > moment
        )
      order by ticket.assigned_agent, ticket.created_at, ticket.id
    ), audit as (
      select 'mr-auditor'::text as agent_id, job.ticket_id, job.attempts, ticket.updated_at as enqueued_at
      from private.doug_specialist_jobs job join private.doug_worker_tickets ticket on ticket.id=job.ticket_id
      where job.status='completed' and job.audited_at is null
        and (job.audit_lease_until is null or job.audit_lease_until <= moment)
        and not exists (
          select 1 from private.doug_specialist_jobs active
          where active.status='completed' and active.audited_at is null and active.audit_lease_until > moment
        )
      order by ticket.updated_at, job.ticket_id limit 1
    ), atlas as (
      select 'atlas'::text as agent_id, ticket.id as ticket_id, ticket.attempts, ticket.created_at as enqueued_at
      from private.doug_worker_tickets ticket
      where ticket.assigned_agent='render-agent'
        and exists (select 1 from private.doug_worker_launcher_settings where singleton and named_atlas_dispatch_enabled)
        and (ticket.state='queued' or (ticket.state='awaiting_approval' and exists (
          select 1
          from private.doug_approvals approval
          join private.doug_approval_continuations continuation on continuation.approval_id=approval.id
          where approval.id=ticket.approval_id and approval.decision='YES' and continuation.completed_at is null
            and approval.worker='launcher-'||ticket.lane and approval.task_key=ticket.id::text
        )))
      order by ticket.created_at,ticket.id limit 1
    ), pending as (
      select * from candidates union all select * from audit union all select * from atlas
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'agent_id',agent_id,'ticket_id',ticket_id,
      'dispatch_key',agent_id || '-' || ticket_id::text || '-' || attempts || '-' ||
        floor(extract(epoch from moment)/180)::bigint
    ) order by enqueued_at,ticket_id),'[]'::jsonb) into jobs from pending;
    select coalesce(sum(openai_usd),0) into metered_usd from private.doug_agent_run_totals
      where cost_at >= date_trunc('month',now(),'America/New_York');
    return jsonb_build_object(
      'status',case when jsonb_array_length(jobs)>0 then 'ready' else 'idle' end,
      'jobs',jobs,'openai_month_usd',metered_usd,'openai_budget_usd',50,
      'openai_budget_warning',metered_usd>=40
    );
  end if;

  perform pg_advisory_xact_lock(hashtext('doug-specialist-runner'));

  if p_action in ('claim','audit_claim') and named_agent is null and not exists(
    select 1 from private.doug_worker_launcher_settings where singleton and legacy_specialist_claims_enabled
  ) then return jsonb_build_object('status','idle'); end if;

  if p_action = 'claim' then
    if named_agent is not null and named_agent not in ('forge','quill','aria','sterling','maverick','echo','reel','barry-school')
    then return null; end if;
    if not exists(select 1 from private.doug_worker_launcher_settings where singleton and enabled) then
      return jsonb_build_object('status','off');
    end if;
    insert into private.doug_agent_run_events(run_id,event,agent_id,ticket_id,started_at,finished_at,blocked_reason)
    select job.lease,'expired',job.agent_id,job.ticket_id,job.lease_until-interval '3 minutes',job.lease_until,
      'The worker lease expired before a result was recorded.'
    from private.doug_specialist_jobs job
    where job.status='running' and job.lease_until <= moment and job.lease is not null
    on conflict do nothing;
    -- A specialist ticket remains reserved so the legacy launcher cannot claim it.
    with expired as (
      update private.doug_specialist_jobs set status='blocked', lease=null, lease_until=null
      where status='running' and lease_until <= moment and attempts >= 2
      returning ticket_id,agent_id
    ), updated as (
      update private.doug_worker_tickets ticket
      set progress='I stopped after two attempts without a verified result.', updated_at=moment
      from expired where ticket.id=expired.ticket_id returning expired.agent_id
    )
    update private.doug_agent_reports r
    set status='blocked', estimated_finish_at=null, reported_at=moment,
        last_report='I stopped after two attempts without a verified result.'
    from updated where r.agent_id=updated.agent_id;
    if found then perform private.lifestyle_agents_publish(); end if;

    select ticket.* into t
    from private.doug_worker_tickets ticket
    join private.doug_agent_skill_sheets sheet on sheet.agent_id=ticket.assigned_agent
    left join private.doug_specialist_jobs job on job.ticket_id=ticket.id
    where ticket.state='blocked' and ticket.route_reason is not null
      and (named_agent is null or sheet.agent_id=named_agent)
      and (requested_id is null or ticket.id=requested_id)
      and sheet.registered_at is not null and sheet.worker_lane is null
      and ((job.ticket_id is null and ticket.progress='I have this assignment and need a connected worker to start.')
           or (job.status='running' and job.lease_until <= moment and job.attempts < 2))
      and not exists (
        select 1 from private.doug_specialist_jobs active
        where active.agent_id=sheet.agent_id and active.status='running'
          and active.lease_until > moment
      )
    order by ticket.created_at,ticket.id limit 1 for update of ticket skip locked;
    if not found then return jsonb_build_object('status','idle'); end if;

    select * into strict s from private.doug_agent_skill_sheets where agent_id=t.assigned_agent;
    insert into private.doug_specialist_jobs as jobs(ticket_id,agent_id,skill_snapshot,lease,lease_until,status)
    values(t.id,s.agent_id,s.skills,next_lease,moment+interval '3 minutes','running')
    on conflict(ticket_id) do update
    set lease=excluded.lease, lease_until=excluded.lease_until, attempts=jobs.attempts+1
    returning * into j;
    perform private.doug_agent_run_record(j.lease,'working',s.agent_id,t.id,moment,null,p_data);
    message := 'I’m working on your request. ETA 1 minute.';
    insert into private.doug_agent_reports as reports(agent_id,status,task,started_at,estimated_finish_at,last_report,reported_at)
    values(s.agent_id,'working',t.request,moment,moment+interval '1 minute',message,moment)
    on conflict(agent_id) do update set
      status=excluded.status,task=excluded.task,started_at=excluded.started_at,
      estimated_finish_at=excluded.estimated_finish_at,last_report=excluded.last_report,reported_at=excluded.reported_at;
    update private.doug_worker_tickets set progress=message,updated_at=moment where id=t.id;
    perform private.lifestyle_agents_publish();
    return jsonb_build_object('status','claimed','ticket_id',t.id,'lease',j.lease,
      'agent_id',s.agent_id,'title',s.title,'skills',j.skill_snapshot,'request',t.request,'feedback',j.audit_feedback);
  end if;

  if p_action = 'audit_claim' then
    if named_agent is not null and named_agent <> 'mr-auditor' then return null; end if;
    if not exists(select 1 from private.doug_worker_launcher_settings where singleton and enabled) then
      return jsonb_build_object('status','off');
    end if;
    if exists (
      select 1 from private.doug_specialist_jobs where status='completed' and audited_at is null and audit_lease_until > moment
    ) then return jsonb_build_object('status','idle'); end if;
    select job.* into j from private.doug_specialist_jobs job join private.doug_worker_tickets ticket on ticket.id=job.ticket_id
    where job.status='completed' and job.audited_at is null
      and (job.audit_lease_until is null or job.audit_lease_until <= moment)
      and (requested_id is null or job.ticket_id=requested_id)
    order by ticket.updated_at,job.ticket_id limit 1 for update of job skip locked;
    if not found then return jsonb_build_object('status','idle'); end if;
    if j.audit_lease is not null then
      perform private.doug_agent_run_record(j.audit_lease,'expired','mr-auditor',j.ticket_id,
        j.audit_lease_until-interval '3 minutes',j.audit_lease_until,
        jsonb_build_object('blocked_reason','The audit lease expired before a score was recorded.'));
    end if;
    update private.doug_specialist_jobs set audit_lease=next_lease,audit_lease_until=moment+interval '3 minutes'
    where ticket_id=j.ticket_id;
    select * into strict t from private.doug_worker_tickets where id=j.ticket_id;
    perform private.doug_agent_run_record(next_lease,'working','mr-auditor',t.id,moment,null,p_data);
    insert into private.doug_agent_reports as reports(agent_id,status,task,started_at,estimated_finish_at,last_report,reported_at)
    values('mr-auditor','working',t.request,moment,moment+interval '1 minute','I’m checking the completed work. ETA 1 minute.',moment)
    on conflict(agent_id) do update set status=excluded.status,task=excluded.task,started_at=excluded.started_at,
      estimated_finish_at=excluded.estimated_finish_at,last_report=excluded.last_report,reported_at=excluded.reported_at;
    perform private.lifestyle_agents_publish();
    return jsonb_build_object('status','claimed','ticket_id',t.id,'lease',next_lease,'agent_id',j.agent_id,
      'skills',j.skill_snapshot,'request',t.request,'artifact',t.evidence,'feedback',j.audit_feedback,
      'auditor_skills',(select skills from private.doug_agent_skill_sheets where agent_id='mr-auditor'));
  end if;

  if p_action not in ('finish','audit_finish')
    or coalesce(p_data->>'ticket_id','') !~ '^[a-f0-9-]{36}$'
    or coalesce(p_data->>'lease','') !~ '^[a-f0-9-]{36}$' then return null; end if;

  select * into j from private.doug_specialist_jobs where ticket_id=(p_data->>'ticket_id')::uuid for update;
  if not found then return null; end if;
  if p_action='audit_finish' then
    if j.status <> 'completed' or j.audited_at is not null
      or j.audit_lease is distinct from (p_data->>'lease')::uuid or j.audit_lease_until <= moment
      or coalesce(p_data->>'score','') !~ '^([1-9]|10)$' then return null; end if;
    audit_score := (p_data->>'score')::smallint;
    audit_reason := btrim(p_data->>'reason');
    if audit_reason is null or length(audit_reason) not between 1 and 350 then return null; end if;
    perform private.doug_agent_run_record(j.audit_lease,'completed','mr-auditor',j.ticket_id,
      j.audit_lease_until-interval '3 minutes',moment,p_data);
    insert into private.doug_agent_completion_audits(agent_id,task_id,score,reason,completed_at)
    values(j.agent_id,j.ticket_id::text,audit_score,audit_reason,moment);
    update private.doug_specialist_jobs set audited_at=moment,audit_lease=null,audit_lease_until=null
    where ticket_id=j.ticket_id;
    select * into s from private.doug_agent_skill_sheets where agent_id=j.agent_id;
    message := format('I scored %s’s work %s out of 10. %s',s.display_name,audit_score,audit_reason);
    insert into private.doug_agent_reports as reports(agent_id,status,last_report,reported_at)
    values('mr-auditor','idle',message,moment)
    on conflict(agent_id) do update set status='idle', task=null, estimated_finish_at=null,
      last_report=excluded.last_report,reported_at=excluded.reported_at;
    if audit_score < 7 and j.attempts < 2 then
      update private.doug_specialist_jobs set status='running',lease_until=moment,audited_at=null,
        audit_feedback=audit_reason where ticket_id=j.ticket_id;
      update private.doug_worker_tickets set state='blocked',
        progress=left('Mr. Auditor sent this back for revision. ' || audit_reason,450),updated_at=moment
        where id=j.ticket_id;
      update private.doug_agent_reports
      set status='blocked',last_report='Mr. Auditor sent this back for revision.',reported_at=moment
      where agent_id=j.agent_id;
    end if;
    perform private.lifestyle_agents_publish();
    return jsonb_build_object('status','audited','ticket_id',j.ticket_id);
  end if;

  if j.status <> 'running' or j.lease is distinct from (p_data->>'lease')::uuid or j.lease_until <= moment then return null; end if;
  outcome := p_data->>'status';
  message := btrim(p_data->>'summary');
  artifact := btrim(p_data->>'artifact');
  if outcome is null or outcome not in ('completed','blocked') or message is null
    or length(message) not between 1 and 390
    or (outcome='completed' and (artifact is null or length(artifact) not between 50 and 14000)) then return null; end if;
  perform private.doug_agent_run_record(j.lease,outcome,j.agent_id,j.ticket_id,
    j.lease_until-interval '3 minutes',moment,
    p_data || case when outcome='blocked' then jsonb_build_object('blocked_reason',message) else '{}'::jsonb end);
  if outcome='completed' then
    message := message || ' I sent it to Mr. Auditor.';
  else
    artifact := null;
  end if;
  update private.doug_worker_tickets
    set state=outcome,progress=message,evidence=artifact,updated_at=moment where id=j.ticket_id;
  update private.doug_specialist_jobs
    set status=outcome,lease=null,lease_until=null where ticket_id=j.ticket_id;
  update private.doug_agent_reports
    set status=case when outcome='completed' then 'idle' else 'blocked' end,task=null,
        estimated_finish_at=null,last_report=message,reported_at=moment
    where agent_id=j.agent_id;
  perform private.lifestyle_agents_publish();
  return jsonb_build_object('status',outcome,'ticket_id',j.ticket_id);
end;
$$;
revoke all on function public.doug_specialist_runner(text,text,jsonb) from public, anon, authenticated;
grant execute on function public.doug_specialist_runner(text,text,jsonb) to service_role;

notify pgrst, 'reload schema';

CREATE OR REPLACE FUNCTION private.lifestyle_agents_publish()
 RETURNS bigint
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare request_id bigint;
begin
  perform private.doug_ingest_agent_instructions();
  with roster as (
    select a, ordinality, sheet.registered_at is not null as specialist
    from jsonb_array_elements(private.doug_agent_dashboard_rows()) with ordinality as data(a, ordinality)
    left join private.doug_agent_skill_sheets sheet on sheet.agent_id = a->>'id'
  ), budget as (
    select coalesce(sum(openai_usd),0) as month_usd,
      count(*) filter (where finished_at is not null and openai_usd is null) as unmetered_runs
    from private.doug_agent_run_totals
    where cost_at >= date_trunc('month',now(),'America/New_York')
  ), reports as (
    select jsonb_agg(a || private.doug_agent_run_metrics(a->>'id') || jsonb_build_object(
      'last_moved_at', coalesce(a->>'reported_at', a->>'started_at'),
      'openai_budget', case when a->>'id'='helix' then (
        select jsonb_build_object('metered_month_usd',month_usd,'cap_usd',50,
          'warning',month_usd>=40,'unmetered_runs',unmetered_runs) from budget
      ) end,
      'status', case when specialist and a->>'last_report' = 'I have this assignment and need a connected worker to start.'
                     then 'idle' else a->>'status' end,
      'last_report', case when specialist and a->>'last_report' = 'I have this assignment and need a connected worker to start.'
                          then 'I have your request and am waiting for the next Render run.'
                          else a->>'last_report' end,
      'status_line', case
        when specialist and a->>'last_report' = 'I have this assignment and need a connected worker to start.'
          then 'I have your request and am waiting for the next Render run.'
        when specialist and a->>'last_report' is not null then a->>'last_report'
        else case a->>'status'
        when 'waiting_on_doug' then 'I’m waiting on Doug before I can continue.'
        when 'working' then 'I’m working on this now.'
        when 'blocked' then case when (a->>'active')::boolean then 'I’m blocked on this assignment.' else 'I don’t have an active assignment or a current status report.' end
        else case
          when a->>'id' = 'mr-auditor' then 'Nothing to audit right now.'
          when (a->>'active')::boolean then 'I have an assignment and am waiting for a worker to start.'
          else 'I’m available for an assignment.'
        end
      end end,
      'audits_today', case when a->>'id' = 'mr-auditor' then (
        select count(*) from private.doug_agent_completion_audits
        where completed_at >= date_trunc('day', now(), 'America/New_York')
      ) end
    ) order by ordinality) as agents
    from roster
  )
  select net.http_post(
    url := 'https://lifestylesix.com/api/internal/agents-status',
    headers := jsonb_build_object('Authorization','Bearer ' || key.decrypted_secret,'Content-Type','application/json'),
    body := jsonb_build_object('agents', reports.agents, 'source_time', floor(extract(epoch from clock_timestamp())*1000)::bigint,
      'agent_ack', coalesce((select jsonb_agg(message_id) from (select message_id from private.doug_agent_dialogue order by sent_at desc limit 500) accepted),'[]'::jsonb)),
    timeout_milliseconds := 15000
  )
  into request_id
  from vault.decrypted_secrets key cross join reports where key.name='lifestyle_agents_status_push';
  if request_id is not null then
    insert into private.doug_agent_site_deliveries (slot,request_id)
    values ((request_id % 60)::smallint,request_id)
    on conflict (slot) do update set request_id = excluded.request_id,requested_at=now(),processed=false;
  end if;
  if to_regprocedure('public.doug_direct_agent_reply(text,uuid,uuid,text)') is null
    and exists (select 1 from private.doug_agent_dialogue where reply is null and (reply_lease_until is null or reply_lease_until < now())) then
    perform net.http_post(url := 'https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/lifestyle-agent-dialogue',
      headers := jsonb_build_object('x-agents-publisher',decrypted_secret,'Content-Type','application/json'),
      body := '{}'::jsonb, timeout_milliseconds := 55000)
    from vault.decrypted_secrets where name = 'lifestyle_agents_status_push';
  end if;
  return request_id;
end;
$function$;
