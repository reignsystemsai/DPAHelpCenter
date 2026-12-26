-- A callback belongs to the agent who has that client, so booked calls show on the agent's own calendar.
create function private.ws_callback_agent() returns trigger language plpgsql security definer set search_path to '' as $$
begin
  if new.agent_id is null and new.lead_id is not null then
    select agent_id into new.agent_id from public.ws_leads where id = new.lead_id and workspace_id = new.workspace_id;
  end if;
  return new;
end $$;
create trigger ws_callback_agent before insert on public.ws_callbacks for each row execute function private.ws_callback_agent();
-- When the owner has stepped out and there is one agent, every new client goes to that agent, whatever stage they start in.
create function private.ws_only_agent() returns trigger language plpgsql security definer set search_path to '' as $$
declare a uuid[];
begin
  if new.agent_id is not null or exists (select 1 from public.ws_workspaces where id = new.workspace_id and owner_in_rr) then return new; end if;
  select array_agg(id) into a from public.ws_agents where workspace_id = new.workspace_id and active;
  if array_length(a, 1) = 1 then new.agent_id := a[1]; end if;
  return new;
end $$;
create trigger ws_zz_only_agent before insert on public.ws_leads for each row execute function private.ws_only_agent();
revoke all on function private.ws_callback_agent(), private.ws_only_agent() from public, anon, authenticated;
