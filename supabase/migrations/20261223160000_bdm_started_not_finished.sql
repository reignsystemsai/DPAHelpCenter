-- People who gave their contact details on a BDM's or realtor's link but never tapped GET MY RESULTS.
-- Nobody is texted, emailed or called from here. It only lets the BDM and Doug see them.
create table if not exists public.bdm_started (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.ws_workspaces(id) on delete cascade,
  agent_id uuid references public.ws_agents(id) on delete set null, -- whose link; null: the BDM's own
  slug text not null,
  name text not null, email text not null, phone text not null,
  may_contact boolean not null default false, -- they turned on calls and texts
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  unique (workspace_id, email)
);
create index if not exists bdm_started_open on public.bdm_started (workspace_id, started_at desc) where finished_at is null;
alter table public.bdm_started enable row level security;
revoke all on public.bdm_started from anon, authenticated;

create or replace function public.bdm_start(p_slug text, p_name text, p_email text, p_phone text, p_may boolean) returns boolean
language plpgsql security definer set search_path to '' as $$
declare k public.bdm_links%rowtype; e text := lower(btrim(p_email)); ph text := right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 10);
begin
  select * into k from public.bdm_links where slug = lower(btrim(p_slug));
  if k.slug is null or e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(ph) <> 10 or btrim(coalesce(p_name, '')) = '' then return false; end if;
  -- Already someone's client, so there is nothing unfinished to show.
  if exists (select 1 from public.bdm_clients c join public.prephub_leads l on l.id = c.lead_id where lower(l.email) = e) then return false; end if;
  -- The form is public. A flood on one link stops here.
  if (select count(*) from public.bdm_started where slug = k.slug and started_at > now() - interval '1 hour') >= 60 then return false; end if;
  insert into public.bdm_started (workspace_id, agent_id, slug, name, email, phone, may_contact)
  values (k.workspace_id, k.agent_id, k.slug, left(btrim(p_name), 120), left(e, 200), ph, coalesce(p_may, false))
  on conflict (workspace_id, email) do update set name = excluded.name, phone = excluded.phone, may_contact = excluded.may_contact,
    agent_id = excluded.agent_id, slug = excluded.slug, started_at = now(), finished_at = null;
  return true;
end $$;

create or replace function public.bdm_started_list(p_team uuid, p_agent uuid default null) returns jsonb
language sql stable security definer set search_path to '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'n', s.name, 'ph', s.phone, 'a', s.agent_id, 'in', s.started_at, 'ok', s.may_contact) order by s.started_at), '[]'::jsonb)
  from (select * from public.bdm_started where workspace_id = p_team and finished_at is null and (p_agent is null or agent_id = p_agent)
    order by started_at desc limit 500) s
$$;

-- The moment they finish, they become a client and leave this list.
create or replace function private.bdm_started_done() returns trigger
language plpgsql security definer set search_path to '' as $$
begin
  update public.bdm_started s set finished_at = now() from public.prephub_leads l
  where l.id = new.lead_id and s.finished_at is null
    and (s.email = lower(l.email) or (s.phone = right(regexp_replace(coalesce(l.phone, ''), '\D', '', 'g'), 10) and s.workspace_id = new.workspace_id));
  return new;
end $$;
drop trigger if exists bdm_started_done on public.bdm_clients;
create trigger bdm_started_done after insert on public.bdm_clients for each row execute function private.bdm_started_done();

revoke all on function public.bdm_start(text, text, text, text, boolean), public.bdm_started_list(uuid, uuid), private.bdm_started_done() from public, anon, authenticated;
grant execute on function public.bdm_start(text, text, text, text, boolean), public.bdm_started_list(uuid, uuid) to service_role;
