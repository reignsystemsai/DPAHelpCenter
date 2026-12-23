-- The Manager records a lender pre-approval as agent contact 19. That mark now starts the handoff to the realtor too.
create or replace function private.bdm_tick(p_lead uuid default null) returns integer
language plpgsql security definer set search_path to '' as $$
declare waiting integer;
begin
  with facts as (
    select c.lead_id,
      (l.nurture_track = 'dpa' or l.current_readiness_score >= 100) as ready, l.dpa_entered_at,
      (select b.booked_at from private.doug_live_bookings b where b.lead_id = c.lead_id) as call_at,
      o.application_submitted_at as app_at, (coalesce(o.preapproval_received, false) or exists (select 1 from public.prephub_workflow_events e where e.event_key = 'manager-agent-contact:' || c.lead_id || ':19')) as approved
    from public.bdm_clients c join public.prephub_leads l on l.id = c.lead_id
    left join public.lead_operations o on o.lead_id = c.lead_id
    where c.closed_at is null and (p_lead is null or c.lead_id = p_lead)
      and o.archived_at is null and o.deleted_at is null and o.purging_at is null
  )
  update public.bdm_clients c set
    ready_at = coalesce(c.ready_at, case when f.approved or f.app_at is not null then now()
      when f.ready then case when c.started_in = 'ready' then c.came_at else greatest(c.came_at, coalesce(f.dpa_entered_at, now())) end end),
    call_at = coalesce(c.call_at, f.call_at), app_at = coalesce(c.app_at, f.app_at),
    -- Unmarking a pre-approval by mistake is undone here too, unless the realtor has already moved the client on.
    approved_at = case when f.approved then coalesce(c.approved_at, now()) when c.showing_at is null then null else c.approved_at end
  from facts f where f.lead_id = c.lead_id
    and (c.ready_at is null or c.call_at is distinct from coalesce(c.call_at, f.call_at) or c.app_at is distinct from coalesce(c.app_at, f.app_at)
      or f.approved is distinct from (c.approved_at is not null));

  -- The BDM's own client is handed to an agent automatically at pre-approval: same city first, then whoever has been given the fewest.
  -- The BDM can still change it by hand.
  declare w record;
  begin
    for w in select c.lead_id, c.workspace_id, lower(btrim(l.city)) as city from public.bdm_clients c join public.prephub_leads l on l.id = c.lead_id
      where c.approved_at is not null and c.agent_id is null and c.picked_id is null and c.closed_at is null and (p_lead is null or c.lead_id = p_lead)
    loop
      update public.bdm_clients set picked_id = (
        select a.id from public.ws_agents a left join public.bdm_links k on k.agent_id = a.id
        where a.workspace_id = w.workspace_id and a.active
        order by coalesce(lower(btrim(k.city)) = w.city, false) desc, (select count(*) from public.bdm_clients g where g.picked_id = a.id), a.slot limit 1)
      where lead_id = w.lead_id;
    end loop;
  end;

  insert into public.bdm_updates (lead_id, kind)
  select c.lead_id, k.kind from public.bdm_clients c
  left join public.lead_operations o on o.lead_id = c.lead_id
  cross join lateral (values ('prephub', c.started_in = 'prephub' and c.ready_at is null),
    ('ready', c.ready_at is not null and c.app_at is null and c.approved_at is null),
    ('approved', c.approved_at is not null),
    ('picked', c.approved_at is not null and c.agent_id is null and c.picked_id is not null)) k(kind, due)
  where k.due and (p_lead is null or c.lead_id = p_lead) and o.archived_at is null and o.deleted_at is null and o.purging_at is null
  on conflict (lead_id, kind) do nothing;

  select count(*) into waiting from public.bdm_updates where status = 'queued';
  if waiting > 0 then
    perform net.http_post(url := 'https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/bdm',
      headers := '{"Content-Type":"application/json"}'::jsonb, body := '{"action":"send_updates"}'::jsonb);
  end if;
  return waiting;
end $$;
