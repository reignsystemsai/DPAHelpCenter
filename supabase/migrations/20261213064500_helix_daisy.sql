-- Helix -> Daisy: Helix hands call/text jobs to Daisy's existing owner-call path and records her answer.
create or replace function public.doug_render_key_valid(p_key text)
returns boolean language sql security definer set search_path = '' as $$
  select coalesce(private.doug_render_agent_key_ok(p_key), false);
$$;
revoke all on function public.doug_render_key_valid(text) from public, anon, authenticated;
grant execute on function public.doug_render_key_valid(text) to service_role;

create or replace function public.doug_helix_router(p_key text, p_action text, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  t private.doug_worker_tickets;
  target text := nullif(p_data->>'agent_id','');
  why text := left(btrim(coalesce(p_data->>'reason','')), 300);
  picked jsonb;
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

  if p_action = 'daisy_pending' then
    with claimed as (
      update private.doug_worker_tickets set state = 'running', progress = 'Daisy is on it.', updated_at = now()
      where id in (
        select id from private.doug_worker_tickets
        where assigned_agent = 'daisy' and state = 'queued' and route_reason like 'Helix routed%'
          and created_at > now() - interval '1 day'
        order by created_at limit 3 for update skip locked)
      returning id, request)
    select jsonb_agg(jsonb_build_object('ticket_id', id, 'request', request)) into picked from claimed;
    return jsonb_build_object('tickets', coalesce(picked, '[]'::jsonb));
  end if;

  if p_action = 'daisy_done' then
    if coalesce(p_data->>'ticket_id','') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
      or coalesce(p_data->>'status','') not in ('completed','blocked') then return null; end if;
    update private.doug_worker_tickets set state = p_data->>'status',
      progress = left(coalesce(nullif(btrim(p_data->>'answer'),''), 'Daisy did not return an answer.'), 450),
      updated_at = now()
    where id = (p_data->>'ticket_id')::uuid and assigned_agent = 'daisy' and state = 'running';
    perform private.lifestyle_agents_publish();
    return jsonb_build_object('status', case when found then 'recorded' else 'skipped' end);
  end if;

  return null;
end;
$$;
revoke all on function public.doug_helix_router(text,text,jsonb) from public, anon, authenticated;
grant execute on function public.doug_helix_router(text,text,jsonb) to service_role;


notify pgrst, 'reload schema';
