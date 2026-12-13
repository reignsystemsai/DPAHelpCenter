-- Keep the existing launcher and its legacy approvals running during cutover.
create function public.doug_render_atlas_claim(p_key text, p_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  ticket private.doug_worker_tickets;
  run_id bigint;
  skill_sheet text;
begin
  if not private.doug_render_agent_key_ok(p_key) then return null; end if;
  if not pg_try_advisory_xact_lock(hashtext('doug-worker-scheduled-tick')) then
    return jsonb_build_object('status','busy');
  end if;
  if not exists(select 1 from private.doug_worker_launcher_settings where singleton and enabled) then
    return jsonb_build_object('status','off');
  end if;

  select t.* into ticket from private.doug_worker_tickets t
  where t.assigned_agent='render-agent' and (p_id is null or t.id=p_id)
    and (t.state='queued' or (t.state='awaiting_approval' and exists(
      select 1 from private.doug_approvals a
      join private.doug_approval_continuations c on c.approval_id=a.id
      where a.id=t.approval_id and a.decision='YES' and c.completed_at is null
        and a.worker='launcher-'||t.lane and a.task_key=t.id::text
    )))
    and not exists(
      select 1 from private.doug_worker_tickets active
      where active.assigned_agent='render-agent' and active.state='running'
        and active.lease_until>now()
    )
  order by t.created_at,t.id limit 1 for update of t skip locked;
  if not found then return jsonb_build_object('status','idle'); end if;

  select skills into skill_sheet from private.doug_agent_skill_sheets where agent_id='render-agent';
  if skill_sheet is null then return jsonb_build_object('status','off'); end if;
  update private.doug_worker_tickets set state='running',attempts=attempts+1,
    lease=gen_random_uuid(),lease_until=now()+interval '10 minutes',updated_at=now()
  where id=ticket.id returning * into ticket;
  insert into private.doug_worker_runs(mode,ticket_id,result) values('launcher',ticket.id,'running')
    returning id into run_id;
  return jsonb_build_object('status','claimed','run_id',run_id,'id',ticket.id,'lease',ticket.lease,
    'request',ticket.request,'skills',skill_sheet,'resumed',ticket.approval_id is not null,
    'operation',case when ticket.approval_id is not null then coalesce(ticket.agent_operation,'refresh_pilot_summary') end);
end;
$$;

revoke all on function public.doug_render_atlas_claim(text,uuid) from public,anon,authenticated;
grant execute on function public.doug_render_atlas_claim(text,uuid) to service_role;
notify pgrst, 'reload schema';

-- The original proving tickets predate named assignments. Adopt only their
-- exact intake events so open approvals and existing work history stay linked.
update private.doug_worker_tickets
set assigned_agent='render-agent', route_category='dpa',
    route_reason='Existing Atlas proving assignment.'
where source='lifestyle' and assigned_agent is null
  and state in ('queued','running','awaiting_approval')
  and source_event in ('agent-proving:20261212:01','agent-proving:20261212:02','agent-proving:20261212:03:retry1');
