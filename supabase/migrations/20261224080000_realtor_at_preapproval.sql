-- At the lender's pre-approval the client goes to the realtor who brought them in. The tag is the link they came from:
-- an agent's link goes to that agent, a BDM's own link goes to the agent picked on their team (the BDM until one is picked), no tag goes to Doug.
-- Only an empty realtor is filled, so a name typed in the Manager always wins.
create or replace function private.lead_realtor(p_lead uuid) returns jsonb
language sql stable security definer set search_path to '' as $$
  select coalesce(
    (select jsonb_build_object('name', coalesce(a.name, r.name, w.owner_name), 'phone', case when a.id is not null then a.phone when r.id is not null then r.phone else w.contact_phone end)
      from public.bdm_clients c join public.ws_workspaces w on w.id = c.workspace_id
      left join public.ws_agents a on a.id = c.agent_id and a.active
      left join public.ws_agents r on r.id = c.picked_id and r.active
      where c.lead_id = p_lead),
    (select jsonb_build_object('name', m.display_name, 'phone', null) from public.manager_members m where m.role = 'owner' and m.active and m.display_name is not null order by m.created_at limit 1))
$$;

create or replace function private.fill_realtor() returns trigger
language plpgsql security definer set search_path to '' as $$
declare wf jsonb := coalesce(new.transaction_workflow, '{}'::jsonb); who jsonb; typed text := btrim(coalesce(wf->>'realtorName', ''));
  approved boolean := coalesce(new.preapproval_received, false) or exists (select 1 from public.prephub_workflow_events e where e.event_key = 'manager-agent-contact:' || new.lead_id || ':19');
begin
  if approved and typed in ('', '—') then
    who := private.lead_realtor(new.lead_id);
    if who->>'name' is not null then
      new.transaction_workflow := wf || jsonb_build_object('realtorName', who->>'name', 'realtorPhone', coalesce(who->>'phone', ''), 'realtorAuto', who->>'name');
    end if;
  elsif not approved and typed <> '' and typed = wf->>'realtorAuto' then
    new.transaction_workflow := wf - 'realtorName' - 'realtorPhone' - 'realtorAuto'; -- the pre-approval was marked by mistake
  end if;
  return new;
end $$;
drop trigger if exists fill_realtor on public.lead_operations;
create trigger fill_realtor before insert or update on public.lead_operations for each row execute function private.fill_realtor();

-- The Manager can also mark a pre-approval as agent contact 19, which lives in the events table.
create or replace function private.preapproval_marked() returns trigger
language plpgsql security definer set search_path to '' as $$
declare e record;
begin
  if tg_op = 'DELETE' then e := old; else e := new; end if;
  update public.lead_operations set lead_id = lead_id where lead_id = e.lead_id;
  return null;
end $$;
drop trigger if exists preapproval_marked on public.prephub_workflow_events;
create trigger preapproval_marked after insert on public.prephub_workflow_events for each row
  when (new.event_key = 'manager-agent-contact:' || new.lead_id || ':19') execute function private.preapproval_marked();
drop trigger if exists preapproval_unmarked on public.prephub_workflow_events;
create trigger preapproval_unmarked after delete on public.prephub_workflow_events for each row
  when (old.event_key = 'manager-agent-contact:' || old.lead_id || ':19') execute function private.preapproval_marked();

-- When a BDM's own client gets an agent, or the BDM changes the pick, the Manager follows, unless someone typed a name there.
create or replace function private.realtor_picked() returns trigger
language plpgsql security definer set search_path to '' as $$
begin
  update public.lead_operations set transaction_workflow = transaction_workflow - 'realtorName' - 'realtorPhone' - 'realtorAuto'
  where lead_id = new.lead_id and transaction_workflow->>'realtorName' = transaction_workflow->>'realtorAuto';
  return null;
end $$;
drop trigger if exists realtor_picked on public.bdm_clients;
create trigger realtor_picked after update of picked_id on public.bdm_clients for each row when (new.picked_id is distinct from old.picked_id) execute function private.realtor_picked();
revoke all on function private.lead_realtor(uuid), private.fill_realtor(), private.preapproval_marked(), private.realtor_picked() from public, anon, authenticated;
