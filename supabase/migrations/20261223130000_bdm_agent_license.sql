-- Each agent's real estate license number and brokerage, typed by the BDM, and the team's own name. Shown on the team page.
alter table public.bdm_links add column if not exists license text, add column if not exists brokerage text, add column if not exists team_title text;

create or replace function public.bdm_board(p_team uuid, p_agent uuid default null) returns jsonb
language sql stable security definer set search_path to '' as $$
  select jsonb_build_object(
    'team', (select jsonb_build_object('id', w.id, 'name', w.owner_name, 'active', w.status = 'active',
      'slug', (select slug from public.bdm_links where workspace_id = w.id and agent_id is null),
      'title', (select team_title from public.bdm_links where workspace_id = w.id and agent_id is null)) from public.ws_workspaces w where w.id = p_team and w.industry = 'bdm'),
    'agents', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'slot', a.slot, 'name', a.name, 'email', a.email, 'phone', a.phone,
      'active', a.active, 'ok', private.bdm_ok(a.workspace_id, a.id, a.phone), 'slug', k.slug, 'city', k.city, 'license', k.license, 'brokerage', k.brokerage) order by a.slot)
      from public.ws_agents a left join public.bdm_links k on k.agent_id = a.id
      where a.workspace_id = p_team and (p_agent is null or a.id = p_agent)), '[]'::jsonb),
    'clients', coalesce((select jsonb_agg(jsonb_build_object('id', c.lead_id, 'n', coalesce(nullif(btrim(concat_ws(' ', l.first_name, l.last_name)), ''), 'New client'),
      'ph', l.phone, 'a', c.agent_id, 'r', c.picked_id, 'p', c.started_in = 'prephub', 'k', private.bdm_needs(c.lead_id),
      'in', c.came_at, 'ready', c.ready_at, 'call', c.call_at, 'app', c.app_at, 'appr', c.approved_at,
      'show', c.showing_at, 'contract', c.contract_at, 'closed', c.closed_at,
      'daisy', (select jsonb_build_object('id', d.id, 'status', d.status, 'at', coalesce(d.ended_at, d.started_at, d.due_at)) from public.bdm_calls d where d.lead_id = c.lead_id order by d.created_at desc limit 1),
      'told', (select u.sent_at from public.bdm_updates u where u.lead_id = c.lead_id and u.kind = 'prephub' and u.status = 'sent')) order by c.came_at)
      from public.bdm_clients c join public.prephub_leads l on l.id = c.lead_id
      left join public.lead_operations o on o.lead_id = c.lead_id
      where c.workspace_id = p_team and o.deleted_at is null and o.purging_at is null
        and (p_agent is null or c.agent_id = p_agent or c.picked_id = p_agent)), '[]'::jsonb))
$$;
