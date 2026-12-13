-- Cody takes jobs: Helix can hand Cody work, and his always-on worker claims and does it himself.
CREATE OR REPLACE FUNCTION public.doug_specialist_runner_before_monitor(p_key text, p_action text, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    if outcome <> 'working' then perform private.lifestyle_agents_publish(); end if;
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
    select coalesce(sum(openai_usd),0) into metered_usd from private.doug_agent_run_events
      where finished_at >= date_trunc('month',now(),'America/New_York');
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
    set local lock_timeout = '5s';
    if named_agent is not null and named_agent not in ('forge','quill','aria','sterling','maverick','echo','reel','barry-school','cody')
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
      and sheet.registered_at is not null and (sheet.worker_lane is null or sheet.agent_id = 'cody')
      and ((job.ticket_id is null and ticket.progress='I have this assignment and need a connected worker to start.')
           or (job.status='running' and job.lease_until <= moment and job.attempts < 2))
      and not exists (
        select 1 from private.doug_specialist_jobs active
        where active.agent_id=sheet.agent_id and active.status='running'
          and active.lease_until > moment
      )
    order by ticket.created_at,ticket.id limit 1 for update of ticket;
    if not found then
      -- Say exactly why a named ticket could not be claimed, so a stalled handoff is visible in Render.
      return jsonb_build_object('status','idle','reason',case
        when requested_id is null then 'No assigned ticket is waiting for this agent.'
        when not exists (select 1 from private.doug_worker_tickets where id=requested_id)
          then 'The ticket does not exist.'
        when exists (select 1 from private.doug_worker_tickets where id=requested_id
          and assigned_agent is distinct from coalesce(named_agent,assigned_agent))
          then 'The ticket is assigned to another agent.'
        when exists (select 1 from private.doug_worker_tickets where id=requested_id
          and (state <> 'blocked' or route_reason is null))
          then 'The ticket is not waiting for a worker (state ' ||
            (select state from private.doug_worker_tickets where id=requested_id) || ').'
        when exists (select 1 from private.doug_specialist_jobs where ticket_id=requested_id
          and status='running' and lease_until > moment)
          then 'Another run already holds this ticket.'
        when exists (select 1 from private.doug_specialist_jobs where ticket_id=requested_id
          and (status <> 'running' or attempts >= 2))
          then 'The ticket already finished or used both attempts.'
        when exists (select 1 from private.doug_specialist_jobs active
          join private.doug_worker_tickets ticket on ticket.assigned_agent=active.agent_id
          where ticket.id=requested_id and active.status='running' and active.lease_until > moment)
          then 'This agent is still working on another ticket.'
        when not exists (select 1 from private.doug_specialist_jobs where ticket_id=requested_id)
          and exists (select 1 from private.doug_worker_tickets where id=requested_id
            and progress is distinct from 'I have this assignment and need a connected worker to start.')
          then 'The ticket progress text changed before a worker started.'
        else 'The ticket did not match the claim rules.' end);
    end if;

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
$function$;
revoke all on function public.doug_specialist_runner_before_monitor(text,text,jsonb)
  from public, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.doug_specialist_runner(p_key text, p_action text, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare result jsonb;
begin
  result := public.doug_specialist_runner_before_monitor(p_key,p_action,p_data);
  if p_action='dispatch' and result->>'status' in ('ready','idle') then
    update private.doug_helix_dispatch_watch set last_seen=clock_timestamp()
    where singleton and last_seen<clock_timestamp()-interval '20 seconds';
  end if;
  return result;
end;
$function$;
revoke all on function public.doug_specialist_runner(text,text,jsonb) from public, anon, authenticated;
grant execute on function public.doug_specialist_runner(text,text,jsonb) to service_role;

create or replace function public.doug_helix_router(p_key text, p_action text, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  t private.doug_worker_tickets;
  target text := nullif(p_data->>'agent_id','');
  why text := left(btrim(coalesce(p_data->>'reason','')), 300);
  specialists text[] := array['forge','quill','aria','sterling','maverick','echo','reel','barry-school','cody'];
begin
  if not private.doug_render_agent_key_ok(p_key) then return null; end if;

  if p_action = 'route_pending' then
    return jsonb_build_object(
      'tickets', coalesce((
        select jsonb_agg(jsonb_build_object('ticket_id', ticket.id, 'request', left(ticket.request, 2000))
          order by ticket.created_at)
        from (
          select id, request, created_at from private.doug_worker_tickets
          where state = 'queued' and assigned_agent in ('helix','dispatcher')
            and created_at > now() - interval '7 days'
          order by created_at limit 5
        ) ticket), '[]'::jsonb),
      'agents', coalesce((
        select jsonb_agg(jsonb_build_object('agent_id', sheet.agent_id,
          'name', coalesce(sheet.display_name, sheet.agent_id), 'title', sheet.title,
          'skills', left(sheet.skills, 600)) order by sheet.roster_order nulls last, sheet.agent_id)
        from private.doug_agent_skill_sheets sheet
        where sheet.registered_at is not null and sheet.agent_id not in ('helix','dispatcher','mr-auditor')), '[]'::jsonb));
  end if;

  if p_action = 'route_assign' then
    if coalesce(p_data->>'ticket_id','') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
      or target is null or why = ''
      or not exists (select 1 from private.doug_agent_skill_sheets
        where agent_id = target and registered_at is not null and agent_id not in ('helix','dispatcher','mr-auditor'))
    then return null; end if;
    select * into t from private.doug_worker_tickets
    where id = (p_data->>'ticket_id')::uuid and state = 'queued' and assigned_agent in ('helix','dispatcher')
    for update skip locked;
    if not found then return jsonb_build_object('status','skipped'); end if;
    update private.doug_worker_tickets set
      assigned_agent = target,
      route_reason = 'Helix routed this to ' || target || ': ' || why,
      state = case when target = any(specialists) then 'blocked' else state end,
      progress = case when target = any(specialists)
        then 'I have this assignment and need a connected worker to start.' else progress end,
      updated_at = now()
    where id = t.id;
    perform private.lifestyle_agents_publish();
    return jsonb_build_object('status','routed','ticket_id',t.id,'agent_id',target);
  end if;

  return null;
end;
$$;
revoke all on function public.doug_helix_router(text,text,jsonb) from public, anon, authenticated;
grant execute on function public.doug_helix_router(text,text,jsonb) to service_role;

create or replace function public.doug_helix_split(p_key text, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare parent private.doug_worker_tickets; part jsonb; child uuid; made jsonb := '[]'::jsonb;
  specialists text[] := array['forge','quill','aria','sterling','maverick','echo','reel','barry-school','cody'];
  target text; task text; why text;
begin
  if not private.doug_render_agent_key_ok(p_key) then return null; end if;
  if coalesce(p_data->>'ticket_id','') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    or jsonb_typeof(p_data->'parts') <> 'array' or jsonb_array_length(p_data->'parts') not between 2 and 5
  then return null; end if;
  select * into parent from private.doug_worker_tickets
  where id = (p_data->>'ticket_id')::uuid and state = 'queued' and assigned_agent = 'helix' for update skip locked;
  if not found then return jsonb_build_object('status','skipped'); end if;
  for part in select * from jsonb_array_elements(p_data->'parts') loop
    target := part->>'agent_id'; task := left(btrim(coalesce(part->>'task','')), 2000); why := left(btrim(coalesce(part->>'reason','')), 300);
    if task = '' or not exists (select 1 from private.doug_agent_skill_sheets
      where agent_id = target and registered_at is not null and agent_id not in ('helix','dispatcher','mr-auditor')) then
      continue;
    end if;
    insert into private.doug_worker_tickets(source, source_event, lane, request, state, progress, route_category, assigned_agent, route_reason)
    values ('lifestyle', 'split:' || parent.id || ':' || gen_random_uuid(), parent.lane, task,
      case when target = any(specialists) then 'blocked' else 'queued' end,
      case when target = any(specialists) then 'I have this assignment and need a connected worker to start.' else 'Assigned by Helix.' end,
      parent.route_category, target, 'Helix routed this part to ' || target || ': ' || why)
    returning id into child;
    made := made || jsonb_build_object('ticket_id', child, 'agent_id', target);
  end loop;
  if jsonb_array_length(made) = 0 then return jsonb_build_object('status','skipped'); end if;
  update private.doug_worker_tickets set state = 'completed', assigned_agent = 'helix',
    progress = 'Helix split this into ' || jsonb_array_length(made) || ' jobs.', updated_at = now()
  where id = parent.id;
  perform private.lifestyle_agents_publish();
  return jsonb_build_object('status','split','jobs',made);
end;
$fn$;
revoke all on function public.doug_helix_split(text,jsonb) from public, anon, authenticated;
grant execute on function public.doug_helix_split(text,jsonb) to service_role;

notify pgrst, 'reload schema';
