-- Keep specialist leases separate from Atlas's existing claim and lease processing.
create table private.doug_specialist_jobs (
  ticket_id uuid primary key references private.doug_worker_tickets(id),
  agent_id text not null references private.doug_agent_skill_sheets(agent_id),
  skill_snapshot text not null,
  lease uuid,
  lease_until timestamptz,
  attempts integer not null default 1,
  status text not null check (status in ('running','completed','blocked')),
  audit_feedback text,
  audit_lease uuid,
  audit_lease_until timestamptz,
  audited_at timestamptz
);
alter table private.doug_specialist_jobs enable row level security;
revoke all on table private.doug_specialist_jobs from public, anon, authenticated, service_role;

create function public.doug_specialist_runner(p_key text, p_action text, p_data jsonb)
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
begin
  if not private.doug_render_agent_key_ok(p_key) then return null; end if;
  perform pg_advisory_xact_lock(hashtext('doug-specialist-runner'));

  if p_action = 'claim' then
    if not exists(select 1 from private.doug_worker_launcher_settings where singleton and enabled) then
      return jsonb_build_object('status','off');
    end if;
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

    select ticket.* into t
    from private.doug_worker_tickets ticket
    join private.doug_agent_skill_sheets sheet on sheet.agent_id=ticket.assigned_agent
    left join private.doug_specialist_jobs job on job.ticket_id=ticket.id
    where ticket.state='blocked' and ticket.route_reason is not null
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
    if not exists(select 1 from private.doug_worker_launcher_settings where singleton and enabled) then
      return jsonb_build_object('status','off');
    end if;
    select * into j from private.doug_specialist_jobs
    where status='completed' and audited_at is null and (audit_lease_until is null or audit_lease_until <= moment)
    order by ticket_id limit 1 for update skip locked;
    if not found then return jsonb_build_object('status','idle'); end if;
    update private.doug_specialist_jobs set audit_lease=next_lease,audit_lease_until=moment+interval '3 minutes'
    where ticket_id=j.ticket_id;
    select * into strict t from private.doug_worker_tickets where id=j.ticket_id;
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
    insert into private.doug_agent_completion_audits(agent_id,task_id,score,reason,completed_at)
    values(j.agent_id,j.ticket_id::text,audit_score,audit_reason,moment);
    update private.doug_specialist_jobs set audited_at=moment,audit_lease=null,audit_lease_until=null
    where ticket_id=j.ticket_id;
    select * into s from private.doug_agent_skill_sheets where agent_id=j.agent_id;
    message := format('I scored %s’s work %s out of 10. %s',s.display_name,audit_score,audit_reason);
    insert into private.doug_agent_reports as reports(agent_id,status,last_report,reported_at)
    values('mr-auditor','idle',message,moment)
    on conflict(agent_id) do update set last_report=excluded.last_report,reported_at=excluded.reported_at
    where reports.status='idle';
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
