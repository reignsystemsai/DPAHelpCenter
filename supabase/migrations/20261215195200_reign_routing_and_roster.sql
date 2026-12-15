-- Keep Cody's historical queue key and leases while exposing Reign in the live roster.
update private.doug_agent_skill_sheets
set display_name = 'Reign',
    title = 'Queue Recovery, Research & Quick Fixes',
    skills = 'Reign maintains the ManyChat and Dot sweep and the ten-minute reports. '
      || 'Use the private browser for read-only research, with findings and source URLs returned to Helix. '
      || 'For code, take small, local fixes through a branch and a pull request. Send larger builds to Millie. '
      || 'Always ask Doug for YES before submitting forms, logging in, purchasing, messaging as Doug, publishing, deleting, or changing billing or plans.',
    routing_terms = case when 'reign' = any(routing_terms) then routing_terms else array_append(routing_terms, 'reign') end
where agent_id = 'cody';

-- Present the name consistently on the legacy and current Agents feeds, routing messages, and new sweep reports.
do $rename$
declare
  signature text;
  definition text;
  renamed text;
begin
  foreach signature in array array[
    'public.lifestyle_agents_owner_feed()',
    'private.cody_dot_audit_window(timestamp with time zone)',
    'private.cody_sweep_health()',
    'private.dot_prephub_watch_audit()',
    'private.dot_prephub_watch_heartbeat()'
  ] loop
    if to_regprocedure(signature) is null then continue; end if;
    definition := pg_get_functiondef(to_regprocedure(signature));
    renamed := replace(definition, 'Cody', 'Reign');
    if signature = 'public.lifestyle_agents_owner_feed()' then
      renamed := replace(renamed, 'ManyChat and Dot developer', 'Queue Recovery, Research & Quick Fixes');
    end if;
    if renamed <> definition then execute renamed; end if;
  end loop;
end;
$rename$;

-- The intake trigger sends all new tickets through Helix. A typed child already went through Helix,
-- so persist its post-routing assignment on the same transaction after that trigger has run.
do $routing$
declare
  definition text;
  before_assignment constant text := '    returning id into child;';
  assign_typed constant text := $assignment$
    if task ~* '^\s*(CODE|RESEARCH):' then
      update private.doug_worker_tickets
      set lane=parent.lane, route_category=parent.route_category, assigned_agent=target, state='blocked',
          progress='I have this assignment and need a connected worker to start.',
          route_reason='Helix routed this part to ' || case when target='cody' then 'Reign' else target end || ': ' || why
      where id=child;
    end if;
$assignment$;
  definition_text text;
begin
  definition := pg_get_functiondef('public.doug_helix_split(text,jsonb)'::regprocedure);
  if strpos(definition, trim(before_assignment)) = 0 then
    raise exception 'Helix split ticket insert changed';
  end if;
  definition_text := replace(definition, before_assignment, before_assignment || assign_typed);
  if definition_text = definition then raise exception 'Helix typed child assignment was not installed'; end if;
  execute replace(definition_text, 'and assigned_agent = ''helix'' for update', 'and assigned_agent in (''helix'',''dispatcher'') for update');

  definition := pg_get_functiondef('public.doug_helix_router(text,text,jsonb)'::regprocedure);
  execute replace(definition, $from$'Helix routed this to ' || target || ': '$from$,
    $to$'Helix routed this to ' || case when target='cody' then 'Reign' else target end || ': '$to$);

  -- The always-on worker has the private network connection. Leave coding workflow dispatch independent.
  definition := pg_get_functiondef('public.doug_specialist_runner_before_monitor(text,text,jsonb)'::regprocedure);
  definition_text := replace(definition, $from$where p_data->'include_cody' = 'true'::jsonb$from$,
    $to$where p_data->'include_cody' = 'true'::jsonb and ticket.request !~* '^\s*RESEARCH:'$to$);
  if definition_text = definition then raise exception 'Reign workflow dispatch expression changed'; end if;
  execute definition_text;
end;
$routing$;

select private.lifestyle_agents_publish();
notify pgrst, 'reload schema';
