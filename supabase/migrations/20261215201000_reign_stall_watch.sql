create table private.doug_reign_stall_events (
  ticket_id uuid primary key references private.doug_worker_tickets(id),
  action text not null check (action in ('reassigned', 'retried', 'owner_review')),
  detected_at timestamptz not null default clock_timestamp(),
  approval_id uuid unique references private.doug_approvals(id),
  resolved_at timestamptz,
  outcome text
);
alter table private.doug_reign_stall_events enable row level security;
revoke all on private.doug_reign_stall_events from public, anon, authenticated, service_role;

create function public.doug_reign_stall_watch(p_key text)
returns jsonb language plpgsql security definer set search_path = '' as $watch$
declare
  t private.doug_worker_tickets;
  j private.doug_specialist_jobs;
  decision record;
  result jsonb := '[]'::jsonb;
  moment timestamptz := clock_timestamp();
  action text;
  approval uuid;
  can_ask boolean;
  read_only_agents constant text[] := array['forge','quill','aria','sterling','maverick','echo','reel','barry-school','millie'];
begin
  if not coalesce(private.doug_render_agent_key_ok(p_key), false) then return null; end if;
  if not pg_try_advisory_xact_lock(hashtextextended('doug-reign-stall-watch', 0)) then
    return jsonb_build_object('status', 'busy');
  end if;
  if not exists (select from private.doug_worker_launcher_settings where singleton and enabled) then
    return jsonb_build_object('status', 'off');
  end if;

  for decision in
    select e.ticket_id, a.id, a.decision
    from private.doug_reign_stall_events e join private.doug_approvals a on a.id=e.approval_id
    where e.resolved_at is null and (a.decision is not null or a.expires_at<=moment)
    for update of e skip locked
  loop
    -- A YES here authorizes manual queue review only. It never authorizes the original external action.
    update private.doug_worker_tickets set state='blocked',
      assigned_agent=case when decision.decision='YES' then 'helix' else assigned_agent end,
      progress=case decision.decision when 'YES' then 'Doug approved sending this stalled job to Helix for manual review.'
        when 'NO' then 'Doug declined Reign’s recovery request.' else 'Reign’s recovery approval expired.' end,
      updated_at=moment
    where id=decision.ticket_id and state='awaiting_approval' and approval_id=decision.id;
    update private.doug_approval_continuations set completed_at=moment, outcome='completed'
    where approval_id=decision.id and completed_at is null;
    update private.doug_reign_stall_events set resolved_at=moment, outcome=coalesce(decision.decision,'EXPIRED')
    where ticket_id=decision.ticket_id;
    result := result || jsonb_build_array(jsonb_build_object('ticket_id',decision.ticket_id,'decision',coalesce(decision.decision,'EXPIRED')));
  end loop;

  perform pg_advisory_xact_lock(hashtextextended('doug-approval-sms-slot-v1',0));
  can_ask := not private.doug_approval_sms_slot_occupied() and not exists (
    select from private.doug_reign_stall_events where approval_id is not null and resolved_at is null
  );

  for t in
    select ticket.* from private.doug_worker_tickets ticket
    left join private.doug_specialist_jobs job on job.ticket_id=ticket.id
    where ticket.updated_at<=moment-interval '2 minutes'
      and ticket.state in ('queued','running','blocked','failed')
      and ticket.approval_id is null and coalesce(ticket.lease_until,'-infinity')<=moment
      and coalesce(job.lease_until,'-infinity')<=moment
      and coalesce(job.audit_lease_until,'-infinity')<=moment
      and coalesce(job.status,'')<>'completed'
      and not exists (select from private.doug_browser_jobs b where b.ticket_id=ticket.id)
      and not exists (select from private.doug_reign_stall_events e where e.ticket_id=ticket.id)
      and (can_ask or (ticket.assigned_agent='cody' and
        (ticket.request ~* '^\s*RESEARCH:' or (job.ticket_id is null and ticket.request ~* '^\s*CODE:')))
        or (ticket.assigned_agent=any(read_only_agents) and ticket.request !~* '^\s*CODE\M'))
    order by ticket.updated_at, ticket.id limit 24 for update of ticket skip locked
  loop
    select * into j from private.doug_specialist_jobs where ticket_id=t.id for update skip locked;
    if not found and exists (select from private.doug_specialist_jobs where ticket_id=t.id) then continue; end if;
    if coalesce(j.lease_until,'-infinity')>moment or coalesce(j.audit_lease_until,'-infinity')>moment then continue; end if;
    action := null;
    approval := null;

    if t.assigned_agent='cody' and j.ticket_id is null and t.attempts=0
       and t.request ~* '^\s*CODE:' and t.request !~* '^\s*CODE:\s*QUICK\s+REPO:'
       and exists (select from private.doug_agent_skill_sheets where agent_id='millie' and registered_at is not null) then
      update private.doug_worker_tickets
      set assigned_agent='millie', state='blocked', updated_at=moment, lease=null, lease_until=null,
        progress='I have this assignment and need a connected worker to start.',
        route_reason='Reign reassigned this stalled coding job to Millie.' where id=t.id;
      action := 'reassigned';
    elsif ((t.assigned_agent='cody' and t.request ~* '^\s*RESEARCH:')
      or (t.assigned_agent=any(read_only_agents) and t.request !~* '^\s*CODE\M'))
       and greatest(t.attempts, coalesce(j.attempts,0))<2
       and (t.state='failed' or (j.ticket_id is not null and j.status in ('blocked','running'))) then
      -- The existing claim path increments attempts and creates a fresh lease. A stale worker cannot finish with the old lease.
      update private.doug_specialist_jobs set status='running', lease=null, lease_until=moment,
        audit_lease=null, audit_lease_until=null where ticket_id=t.id;
      update private.doug_worker_tickets set state='blocked', updated_at=moment, lease=null, lease_until=null,
        progress='I have this assignment and need a connected worker to start.',
        route_reason='Reign re-queued this stalled read-only job.' where id=t.id;
      action := 'retried';
    elsif t.state='blocked' and j.ticket_id is null and t.progress='I have this assignment and need a connected worker to start.' then
      -- A job with this status is still waiting for capacity. It has not failed a step.
      continue;
    elsif can_ask then
      approval := (public.doug_approval_create('reign-stall-watch',t.id::text,'release_business_feature',
        'Reign found stalled job ' || t.id::text || '. Send it to Helix for manual review?', 'critical')->>'id')::uuid;
      update private.doug_worker_tickets set state='awaiting_approval', approval_id=approval, updated_at=moment,
        progress='Reign is waiting for your YES or NO on a recovery request.' where id=t.id;
      can_ask := false;
      action := 'owner_review';
    end if;

    if action is not null then
      insert into private.doug_reign_stall_events(ticket_id,action,approval_id) values(t.id,action,approval);
      result := result || jsonb_build_array(jsonb_build_object('ticket_id',t.id,'action',action));
    end if;
  end loop;
  if jsonb_array_length(result)>0 then perform private.lifestyle_agents_publish(); end if;
  return jsonb_build_object('status','checked','changes',result);
end;
$watch$;

revoke all on function public.doug_reign_stall_watch(text) from public, anon, authenticated;
grant execute on function public.doug_reign_stall_watch(text) to service_role;
notify pgrst, 'reload schema';
