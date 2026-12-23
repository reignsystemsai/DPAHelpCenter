-- 1. CreditLeve: an agent added to a team is saved with the role 'agent', which this table refused, so their login never worked.
alter table public.ws_members drop constraint if exists ws_members_role_check;
alter table public.ws_members add constraint ws_members_role_check check (role in ('owner', 'member', 'agent'));

-- 2. Permission to call and text a BDM or agent: who, which number, the exact words they saw, and when. Rows are only ever added.
create table if not exists public.bdm_consents (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.ws_workspaces(id) on delete cascade,
  agent_id uuid references public.ws_agents(id) on delete cascade, -- null: the BDM
  name text not null, email text not null, phone text not null,
  agreed boolean not null, wording text not null, details text not null,
  source text not null default 'first login', ip text, user_agent text,
  created_at timestamptz not null default now()
);
create index if not exists bdm_consents_person on public.bdm_consents (workspace_id, agent_id, created_at desc);

-- 3. Daisy's calls to realtors, every one with its transcript. She calls nobody until calls_on is turned on.
create table if not exists public.bdm_settings (id boolean primary key default true check (id), calls_on boolean not null default false);
insert into public.bdm_settings (id) values (true) on conflict do nothing;
create table if not exists public.bdm_calls (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid references public.bdm_clients(lead_id) on delete cascade,
  workspace_id uuid references public.ws_workspaces(id) on delete cascade,
  agent_id uuid references public.ws_agents(id) on delete set null,
  name text not null, phone text not null, client text,
  mode text not null default 'phone' check (mode in ('phone', 'loop')),
  manual boolean not null default false,
  status text not null default 'queued', tries integer not null default 0,
  result jsonb not null default '{}'::jsonb, transcript jsonb not null default '[]'::jsonb, sid text,
  due_at timestamptz not null default now(), created_at timestamptz not null default now(), started_at timestamptz, ended_at timestamptz
);
create unique index if not exists bdm_calls_auto_once on public.bdm_calls (lead_id) where not manual and mode = 'phone';
alter table public.bdm_consents enable row level security;
alter table public.bdm_settings enable row level security;
alter table public.bdm_calls enable row level security;
revoke all on public.bdm_consents, public.bdm_settings, public.bdm_calls from anon, authenticated;

-- Calls and texts are allowed only when their latest answer is yes, for the number we have now, and they have not replied STOP.
create or replace function private.bdm_ok(p_team uuid, p_agent uuid, p_phone text) returns boolean
language sql stable security definer set search_path to '' as $$
  select coalesce((select k.agreed and right(regexp_replace(k.phone, '\D', '', 'g'), 10) = right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 10)
    from public.bdm_consents k where k.workspace_id = p_team and k.agent_id is not distinct from p_agent order by k.created_at desc limit 1), false)
    and not public.ws_sms_stopped(p_phone)
$$;
-- 9 AM to 8 PM Eastern, and never on a day Doug has blocked.
create or replace function private.bdm_call_hours() returns boolean
language sql stable security definer set search_path to '' as $$
  select (now() at time zone 'America/New_York')::time between '09:00' and '19:59'
    and not exists (select 1 from public.ws_realtors where kind = 'doug' and blocked ? to_char(now() at time zone 'America/New_York', 'YYYY-MM-DD'))
$$;
create or replace function public.bdm_person_ok(p_team uuid, p_agent uuid, p_phone text) returns jsonb
language sql stable security definer set search_path to '' as $$
  select jsonb_build_object('ok', private.bdm_ok(p_team, p_agent, p_phone), 'hours', private.bdm_call_hours(), 'calls_on', (select calls_on from public.bdm_settings where id),
    'answered', exists (select 1 from public.bdm_consents k where k.workspace_id = p_team and k.agent_id is not distinct from p_agent
      and right(regexp_replace(k.phone, '\D', '', 'g'), 10) = right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 10)))
$$;
-- Permission, hours and the on switch are checked again at the moment of dialing.
create or replace function public.bdm_calls_claim() returns setof uuid
language sql security definer set search_path to '' as $$
  update public.bdm_calls set status = 'dialing', started_at = now(), tries = tries + 1 where id in (
    select d.id from public.bdm_calls d where d.status = 'queued' and d.due_at <= now() and d.mode = 'phone' and private.bdm_call_hours()
      and (select calls_on from public.bdm_settings where id) and private.bdm_ok(d.workspace_id, d.agent_id, d.phone)
      and (select count(*) from public.bdm_calls where status = 'dialing') < 3
    order by d.due_at limit 2 for update skip locked) returning id
$$;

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

  -- Daisy's call to the person who sent the client, once, when the client goes DPA ready. Only with their permission on file.
  if (select calls_on from public.bdm_settings where id) then
    insert into public.bdm_calls (lead_id, workspace_id, agent_id, name, phone)
    select c.lead_id, c.workspace_id, c.agent_id, coalesce(a.name, w.owner_name), coalesce(a.phone, w.contact_phone)
    from public.bdm_clients c join public.ws_workspaces w on w.id = c.workspace_id left join public.ws_agents a on a.id = c.agent_id
    left join public.lead_operations o on o.lead_id = c.lead_id
    where c.ready_at > now() - interval '1 day' and c.app_at is null and c.approved_at is null and (p_lead is null or c.lead_id = p_lead)
      and o.archived_at is null and o.deleted_at is null and (c.agent_id is null or a.active)
      and private.bdm_ok(c.workspace_id, c.agent_id, coalesce(a.phone, w.contact_phone))
    on conflict do nothing;
  end if;
  update public.bdm_calls set status = 'failed' where status = 'dialing' and started_at < now() - interval '12 minutes';

  select count(*) into waiting from public.bdm_updates where status = 'queued';
  if waiting > 0 then
    perform net.http_post(url := 'https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/bdm',
      headers := '{"Content-Type":"application/json"}'::jsonb, body := '{"action":"send_updates"}'::jsonb);
  end if;
  if exists (select 1 from public.bdm_calls where status = 'queued' and due_at <= now()) and private.bdm_call_hours() then
    perform net.http_post(url := 'https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/bdm',
      headers := '{"Content-Type":"application/json"}'::jsonb, body := '{"action":"work_calls"}'::jsonb);
  end if;
  return waiting;
end $$;

create or replace function public.bdm_board(p_team uuid, p_agent uuid default null) returns jsonb
language sql stable security definer set search_path to '' as $$
  select jsonb_build_object(
    'team', (select jsonb_build_object('id', w.id, 'name', w.owner_name, 'active', w.status = 'active',
      'slug', (select slug from public.bdm_links where workspace_id = w.id and agent_id is null)) from public.ws_workspaces w where w.id = p_team and w.industry = 'bdm'),
    'agents', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'slot', a.slot, 'name', a.name, 'email', a.email, 'phone', a.phone,
      'active', a.active, 'ok', private.bdm_ok(a.workspace_id, a.id, a.phone), 'slug', k.slug, 'city', k.city) order by a.slot)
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
    'to', case when a.active then jsonb_build_object('name', a.name, 'phone', a.phone, 'email', a.email, 'bdm', false, 'ok', private.bdm_ok(c.workspace_id, a.id, a.phone))
      else jsonb_build_object('name', w.owner_name, 'phone', w.contact_phone, 'email', w.contact_email, 'bdm', true, 'ok', private.bdm_ok(c.workspace_id, null, w.contact_phone), 'for', a.name) end)), '[]'::jsonb)
  from claimed u join public.bdm_clients c on c.lead_id = u.lead_id join public.prephub_leads l on l.id = u.lead_id
  join public.ws_workspaces w on w.id = c.workspace_id
  left join public.ws_agents a on a.id = case when u.kind = 'picked' then c.picked_id else c.agent_id end
$$;

revoke all on function private.bdm_ok(uuid, uuid, text), private.bdm_call_hours(), public.bdm_person_ok(uuid, uuid, text), public.bdm_calls_claim(),
  private.bdm_tick(uuid), public.bdm_board(uuid, uuid), public.bdm_updates_claim() from public, anon, authenticated;
grant execute on function public.bdm_person_ok(uuid, uuid, text), public.bdm_calls_claim(), public.bdm_board(uuid, uuid), public.bdm_updates_claim() to service_role;
