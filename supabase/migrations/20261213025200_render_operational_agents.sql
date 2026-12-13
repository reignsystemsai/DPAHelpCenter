alter table private.doug_worker_launcher_settings
  add column named_operational_dispatch_enabled boolean not null default false;

-- Connector actions use explicit owner requests. Existing SMS, calls, and DM entry points
-- keep their own provider authentication, consent, approval, and delivery controls.
create function private.doug_render_operational_candidates()
returns table(agent_id text, ticket_id uuid, attempts integer, enqueued_at timestamptz)
language sql stable set search_path = ''
as $$
  select ticket.assigned_agent, ticket.id, coalesce(job.attempts,0), ticket.created_at
  from private.doug_worker_tickets ticket
  left join private.doug_specialist_jobs job on job.ticket_id=ticket.id
  cross join lateral (
    select regexp_replace(
      regexp_replace(lower(btrim(ticket.request)), '^(dot|daisy|gatekeeper)[,:][[:space:]]*', ''),
      '[.!?]$', ''
    ) as command
  ) request
  where (
    (ticket.assigned_agent='dot' and request.command in (
      'instagram queue status','check instagram queue status','report instagram queue status'
    )) or (ticket.assigned_agent='daisy' and request.command in (
      'callback queue status','check callback queue status','report callback queue status'
    )) or (ticket.assigned_agent='approvals' and request.command in (
      'approval queue status','check approval queue status','report approval queue status'
    ))
  ) and (
    (job.ticket_id is null and ticket.state='queued') or
    (job.status='running' and job.lease_until <= now() and job.attempts < 2 and ticket.state='blocked')
  );
$$;
revoke all on function private.doug_render_operational_candidates() from public, anon, authenticated, service_role;

create function public.doug_render_operational_agent(p_key text, p_agent text, p_ticket_id uuid default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  t private.doug_worker_tickets;
  moment timestamptz := clock_timestamp();
  queue_snapshot jsonb;
  artifact text;
  summary text;
  jobs jsonb;
begin
  if not private.doug_render_agent_key_ok(p_key) then return null; end if;
  if not exists (select 1 from private.doug_worker_launcher_settings where singleton and enabled) then
    return jsonb_build_object('status','off','jobs','[]'::jsonb);
  end if;

  if p_agent='dispatch' then
    if not exists (select 1 from private.doug_worker_launcher_settings where singleton and named_operational_dispatch_enabled) then
      return jsonb_build_object('status','idle','jobs','[]'::jsonb);
    end if;
    select coalesce(jsonb_agg(jsonb_build_object(
      'agent_id',candidate.agent_id,'ticket_id',candidate.ticket_id,
      'dispatch_key',candidate.agent_id || '-' || candidate.ticket_id::text || '-' || candidate.attempts || '-' ||
        floor(extract(epoch from moment)/180)::bigint
    ) order by candidate.enqueued_at,candidate.ticket_id),'[]'::jsonb)
    into jobs from (
      select distinct on (agent_id) *
      from private.doug_render_operational_candidates()
      order by agent_id,enqueued_at,ticket_id
    ) candidate;
    return jsonb_build_object('status',case when jsonb_array_length(jobs)>0 then 'ready' else 'idle' end,'jobs',jobs);
  end if;

  if p_agent is null or p_agent not in ('dot','daisy','approvals') then return null; end if;
  perform pg_advisory_xact_lock(hashtext('doug-specialist-runner'));
  select ticket.* into t
  from private.doug_render_operational_candidates() candidate
  join private.doug_worker_tickets ticket on ticket.id=candidate.ticket_id
  where candidate.agent_id=p_agent and (p_ticket_id is null or p_ticket_id=ticket.id)
  order by candidate.enqueued_at,candidate.ticket_id limit 1 for update of ticket skip locked;
  if not found then return jsonb_build_object('status','idle'); end if;

  case p_agent
    when 'dot' then
      select jsonb_build_object(
        'latest_reviewed_hour', hour_ending,
        'conversations', conversations, 'inbound', inbound_count, 'accepted', accepted_count,
        'overdue', overdue_count, 'unknown_delivery', unknown_delivery_count,
        'duplicates', duplicate_count, 'service_alerts', service_alert_count
      ) into queue_snapshot from private.cody_dot_audit_hours order by hour_ending desc limit 1;
      artifact := 'Dot Instagram delivery snapshot from the latest recorded hourly review: ';
      summary := 'I checked the latest recorded Instagram delivery review.';
    when 'daisy' then
      select jsonb_build_object(
        'intake_calling_enabled', (select enabled from public.daisy_intake_call_settings order by updated_at desc limit 1),
        'intake_jobs_by_status', coalesce(jsonb_object_agg(status, job_count), '{}'::jsonb)
      ) into queue_snapshot from (
        select status,count(*) as job_count from public.daisy_intake_call_jobs
        where due_at >= moment - interval '24 hours' and due_at < moment + interval '24 hours'
        group by status
      ) counts;
      artifact := 'Daisy intake callback queue by status, from 24 hours ago to 24 hours ahead: ';
      summary := 'I checked Daisy’s intake callback queue.';
    when 'approvals' then
      select jsonb_build_object(
        'open_approvals', (select count(*) from private.doug_approvals where decision is null and expires_at > moment),
        'next_expiration', (select min(expires_at) from private.doug_approvals where decision is null and expires_at > moment),
        'waiting_approved_continuations', count(*) filter (where approvals.decision='YES' and continuations.completed_at is null)
      ) into queue_snapshot
      from private.doug_approval_continuations continuations
      join private.doug_approvals approvals on approvals.id=continuations.approval_id;
      artifact := 'Gatekeeper approval queue from the existing approval and continuation ledger: ';
      summary := 'I checked open approvals and approved continuations.';
  end case;

  if queue_snapshot is null then
    summary := 'I found no recorded Instagram delivery review to report.';
    update private.doug_worker_tickets set state='blocked',progress=summary,updated_at=moment where id=t.id;
    insert into private.doug_specialist_jobs as jobs(ticket_id,agent_id,skill_snapshot,status)
    select t.id,p_agent,skills,'blocked' from private.doug_agent_skill_sheets where agent_id=p_agent
    on conflict (ticket_id) do update set status='blocked',lease=null,lease_until=null,attempts=jobs.attempts+1;
    insert into private.doug_agent_reports as reports(agent_id,status,task,last_report,reported_at)
    values (p_agent,'blocked',t.request,summary,moment)
    on conflict (agent_id) do update set status='blocked',task=excluded.task,estimated_finish_at=null,
      last_report=excluded.last_report,reported_at=excluded.reported_at;
    perform private.lifestyle_agents_publish();
    return jsonb_build_object('status','blocked','ticket_id',t.id,'summary',summary);
  end if;

  update private.doug_worker_tickets
  set state='completed',progress=summary || ' I sent it to Mr. Auditor.',
      evidence=artifact || queue_snapshot::text,updated_at=moment
  where id=t.id;
  insert into private.doug_specialist_jobs as jobs(ticket_id,agent_id,skill_snapshot,status)
  select t.id,p_agent,skills,'completed' from private.doug_agent_skill_sheets where agent_id=p_agent
  on conflict (ticket_id) do update set status='completed',lease=null,lease_until=null,attempts=jobs.attempts+1;
  insert into private.doug_agent_reports as reports(agent_id,status,last_report,reported_at)
  values (p_agent,'idle',summary,moment)
  on conflict (agent_id) do update set status='idle',task=null,estimated_finish_at=null,
    last_report=excluded.last_report,reported_at=excluded.reported_at;
  perform private.lifestyle_agents_publish();
  return jsonb_build_object('status','completed','ticket_id',t.id);
end;
$$;
revoke all on function public.doug_render_operational_agent(text,text,uuid) from public, anon, authenticated;
grant execute on function public.doug_render_operational_agent(text,text,uuid) to service_role;

notify pgrst, 'reload schema';
