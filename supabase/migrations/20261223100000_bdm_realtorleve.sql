-- RealtorLeve BDM teams: one business development manager, up to 5 agents, a personal link for each,
-- every client tagged to whoever sent them, and an automatic update to that realtor when the client moves.
-- A team is a ws_workspaces row with industry 'bdm', so the LeadLeve login works for it unchanged.
-- Released with the bdm function (Dec 23 2026).
create table if not exists public.bdm_links (
  slug text primary key check (slug ~ '^[a-z0-9]{2,30}$'),
  workspace_id uuid not null references public.ws_workspaces(id) on delete cascade,
  agent_id uuid references public.ws_agents(id) on delete cascade, -- null: the BDM's own link
  first_name text not null,
  city text,
  created_at timestamptz not null default now()
);
create unique index if not exists bdm_links_person on public.bdm_links (workspace_id, coalesce(agent_id, '00000000-0000-0000-0000-000000000000'::uuid));

create table if not exists public.bdm_clients (
  lead_id uuid primary key references public.prephub_leads(id) on delete cascade,
  workspace_id uuid not null references public.ws_workspaces(id) on delete cascade,
  agent_id uuid references public.ws_agents(id) on delete set null,  -- who sent them; null: the BDM
  picked_id uuid references public.ws_agents(id) on delete set null, -- the agent the BDM chose for a client of their own
  slug text not null,
  notice text,
  started_in text not null check (started_in in ('prephub', 'ready')),
  came_at timestamptz not null default now(),
  ready_at timestamptz, call_at timestamptz, app_at timestamptz, approved_at timestamptz,
  showing_at timestamptz, contract_at timestamptz, closed_at timestamptz
);
create index if not exists bdm_clients_team on public.bdm_clients (workspace_id, came_at desc);

create table if not exists public.bdm_updates (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.bdm_clients(lead_id) on delete cascade,
  kind text not null check (kind in ('prephub', 'ready', 'approved', 'picked')),
  status text not null default 'queued' check (status in ('queued', 'sending', 'sent', 'failed')),
  sms_status text, email_status text,
  created_at timestamptz not null default now(), sent_at timestamptz,
  unique (lead_id, kind)
);
alter table public.bdm_links enable row level security;
alter table public.bdm_clients enable row level security;
alter table public.bdm_updates enable row level security;
revoke all on public.bdm_links, public.bdm_clients, public.bdm_updates from anon, authenticated;

-- What a PrepHub client is still working on: 0 credit, 1 taxes, 2 income (income or job history).
create or replace function private.bdm_needs(p_lead uuid) returns jsonb
language sql stable security definer set search_path to '' as $$
  select coalesce(jsonb_agg(distinct k order by k), '[]'::jsonb) from (
    select case t.task_key when 'credit' then 0 when 'taxes' then 1 when 'dti' then 2 when 'job' then 2 end k
    from public.preparation_tasks t where t.lead_id = p_lead and not t.completed) q where k is not null
$$;

-- Copies each step from the systems that already record it. Only ever reads those systems.
create or replace function private.bdm_tick(p_lead uuid default null) returns integer
language plpgsql security definer set search_path to '' as $$
declare waiting integer;
begin
  with facts as (
    select c.lead_id,
      (l.nurture_track = 'dpa' or l.current_readiness_score >= 100) as ready, l.dpa_entered_at,
      (select b.booked_at from private.doug_live_bookings b where b.lead_id = c.lead_id) as call_at,
      o.application_submitted_at as app_at, coalesce(o.preapproval_received, false) as approved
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

-- Called once by the homepage form. The first realtor to send a client keeps them.
create or replace function public.bdm_tag(p_lead uuid, p_ref text, p_notice text default null) returns boolean
language plpgsql security definer set search_path to '' as $$
declare k public.bdm_links%rowtype; score integer; track text;
begin
  select * into k from public.bdm_links where slug = lower(btrim(p_ref));
  if k.slug is null then return false; end if;
  select current_readiness_score, nurture_track into score, track from public.prephub_leads where id = p_lead;
  if not found then return false; end if;
  insert into public.bdm_clients (lead_id, workspace_id, agent_id, slug, notice, started_in)
  values (p_lead, k.workspace_id, k.agent_id, k.slug, left(p_notice, 300), case when track = 'dpa' or score >= 100 then 'ready' else 'prephub' end)
  on conflict (lead_id) do nothing;
  if not found then return false; end if;
  perform private.bdm_tick(p_lead);
  return true;
end $$;

create or replace function public.bdm_refresh(p_lead uuid default null) returns integer
language sql security definer set search_path to '' as $$ select private.bdm_tick(p_lead) $$;

-- One team's board. p_agent limits it to the clients that agent sent or was given.
create or replace function public.bdm_board(p_team uuid, p_agent uuid default null) returns jsonb
language sql stable security definer set search_path to '' as $$
  select jsonb_build_object(
    'team', (select jsonb_build_object('id', w.id, 'name', w.owner_name, 'active', w.status = 'active',
      'slug', (select slug from public.bdm_links where workspace_id = w.id and agent_id is null)) from public.ws_workspaces w where w.id = p_team and w.industry = 'bdm'),
    'agents', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'slot', a.slot, 'name', a.name, 'email', a.email, 'phone', a.phone,
      'active', a.active, 'slug', k.slug, 'city', k.city) order by a.slot)
      from public.ws_agents a left join public.bdm_links k on k.agent_id = a.id
      where a.workspace_id = p_team and (p_agent is null or a.id = p_agent)), '[]'::jsonb),
    'clients', coalesce((select jsonb_agg(jsonb_build_object('id', c.lead_id, 'n', coalesce(nullif(btrim(concat_ws(' ', l.first_name, l.last_name)), ''), 'New client'),
      'ph', l.phone, 'a', c.agent_id, 'r', c.picked_id, 'p', c.started_in = 'prephub', 'k', private.bdm_needs(c.lead_id),
      'in', c.came_at, 'ready', c.ready_at, 'call', c.call_at, 'app', c.app_at, 'appr', c.approved_at,
      'show', c.showing_at, 'contract', c.contract_at, 'closed', c.closed_at,
      'told', (select u.sent_at from public.bdm_updates u where u.lead_id = c.lead_id and u.kind = 'prephub' and u.status = 'sent')) order by c.came_at)
      from public.bdm_clients c join public.prephub_leads l on l.id = c.lead_id
      left join public.lead_operations o on o.lead_id = c.lead_id
      where c.workspace_id = p_team and o.deleted_at is null and o.purging_at is null
        and (p_agent is null or c.agent_id = p_agent or c.picked_id = p_agent)), '[]'::jsonb))
$$;

-- Hands each queued update to the sender exactly once.
create or replace function public.bdm_updates_claim() returns jsonb
language sql security definer set search_path to '' as $$
  with claimed as (
    update public.bdm_updates set status = 'sending' where id in (
      select id from public.bdm_updates where status = 'queued' order by created_at limit 20 for update skip locked)
    returning id, lead_id, kind
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'kind', u.kind, 'client', coalesce(nullif(btrim(l.first_name), ''), 'Your client'),
    'needs', private.bdm_needs(u.lead_id), 'own', c.agent_id is null,
    'picked', (select g.name from public.ws_agents g where g.id = c.picked_id),
    'to', case when a.active then jsonb_build_object('name', a.name, 'phone', a.phone, 'email', a.email, 'bdm', false)
      else jsonb_build_object('name', w.owner_name, 'phone', w.contact_phone, 'email', w.contact_email, 'bdm', true, 'for', a.name) end)), '[]'::jsonb)
  from claimed u join public.bdm_clients c on c.lead_id = u.lead_id join public.prephub_leads l on l.id = u.lead_id
  join public.ws_workspaces w on w.id = c.workspace_id
  left join public.ws_agents a on a.id = case when u.kind = 'picked' then c.picked_id else c.agent_id end
$$;

revoke all on function public.bdm_tag(uuid, text, text), public.bdm_refresh(uuid), public.bdm_board(uuid, uuid), public.bdm_updates_claim(),
  private.bdm_tick(uuid), private.bdm_needs(uuid) from public, anon, authenticated;
grant execute on function public.bdm_tag(uuid, text, text), public.bdm_refresh(uuid), public.bdm_board(uuid, uuid), public.bdm_updates_claim() to service_role;

select cron.schedule('bdm-realtor-updates', '* * * * *', 'select private.bdm_tick()');
