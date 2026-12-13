-- Every text, voice memo and Lifestyle 6 Helix command goes to Helix's AI first.
-- The keyword matcher still records a category/lane, but no longer picks the agent.
create or replace function private.doug_helix_assign_ticket()
returns trigger language plpgsql set search_path = '' as $fn$
begin
  select category, worker_lane into new.route_category, new.lane
  from private.doug_helix_skill_match(new.request);
  new.lane := coalesce(new.lane, 'gate');
  new.assigned_agent := 'helix';
  new.route_reason := 'Helix is reading this request.';
  new.state := 'queued';
  return new;
end;
$fn$;

-- Helix can split one message into several jobs, one per agent.
create or replace function public.doug_helix_split(p_key text, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare parent private.doug_worker_tickets; part jsonb; child uuid; made jsonb := '[]'::jsonb;
  specialists text[] := array['forge','quill','aria','sterling','maverick','echo','reel','barry-school'];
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
    values ('helix-split', 'split:' || parent.id || ':' || gen_random_uuid(), parent.lane, task,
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
