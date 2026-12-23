-- Check-ins between a BDM and their agents: spoken or typed notes, and what Daisy texted or said for them.
create table if not exists public.bdm_notes (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.ws_workspaces(id) on delete cascade,
  agent_id uuid references public.ws_agents(id) on delete set null,
  agent_name text not null,
  note text not null check (char_length(note) between 1 and 1500),
  via text not null default 'typed' check (via in ('typed', 'voice', 'daisy_text', 'daisy_call')),
  by_doug boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists bdm_notes_agent on public.bdm_notes (agent_id, created_at desc);
alter table public.bdm_notes enable row level security;
revoke all on public.bdm_notes from anon, authenticated;
alter table public.bdm_links add column if not exists seen_at timestamptz; -- when the agent last opened RealtorLeve

create or replace function public.bdm_board(p_team uuid, p_agent uuid default null) returns jsonb
language sql stable security definer set search_path to '' as $$
  select jsonb_build_object(
    'team', (select jsonb_build_object('id', w.id, 'name', w.owner_name, 'active', w.status = 'active',
      'slug', (select slug from public.bdm_links where workspace_id = w.id and agent_id is null),
      'title', (select team_title from public.bdm_links where workspace_id = w.id and agent_id is null)) from public.ws_workspaces w where w.id = p_team and w.industry = 'bdm'),
    'agents', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'slot', a.slot, 'name', a.name, 'email', a.email, 'phone', a.phone,
      'active', a.active, 'ok', private.bdm_ok(a.workspace_id, a.id, a.phone), 'slug', k.slug, 'city', k.city, 'license', k.license, 'brokerage', k.brokerage, 'seen', k.seen_at, 'since', coalesce(a.activated_at, a.created_at),
      -- The BDM's own notes. An agent never gets them.
      'notes', case when p_agent is null then coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 't', n.note, 'via', n.via, 'by', case when n.by_doug then 'doug' end, 'at', n.created_at) order by n.created_at desc)
        from (select * from public.bdm_notes x where x.agent_id = a.id order by x.created_at desc limit 50) n), '[]'::jsonb) end) order by a.slot)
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

-- Whose link a lead came through, for the Lead Source column in the Manager. Managers only.
create or replace function public.bdm_lead_sources() returns jsonb
language sql stable security definer set search_path to '' as $$
  select coalesce(jsonb_object_agg(c.lead_id, coalesce(a.name, w.owner_name)), '{}'::jsonb)
  from public.bdm_clients c join public.ws_workspaces w on w.id = c.workspace_id left join public.ws_agents a on a.id = c.agent_id
  where exists (select 1 from public.manager_members m where m.user_id = auth.uid() and m.active)
$$;
revoke all on function public.bdm_lead_sources() from public, anon;
grant execute on function public.bdm_lead_sources() to authenticated;
