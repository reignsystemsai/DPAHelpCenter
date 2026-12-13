-- Helix AI routing: requests that land on Helix itself (or the legacy Dispatcher label)
-- are read by Helix on Render and reassigned to the best-matching agent by skill sheet.
create or replace function public.doug_helix_router(p_key text, p_action text, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  t private.doug_worker_tickets;
  target text := nullif(p_data->>'agent_id','');
  why text := left(btrim(coalesce(p_data->>'reason','')), 300);
  specialists text[] := array['forge','quill','aria','sterling','maverick','echo','reel','barry-school'];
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
notify pgrst, 'reload schema';
