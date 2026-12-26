-- FT Homebuyers. Only the ft-homes function (service role) can touch these.
create table ft_settings (id boolean primary key default true check (id), live boolean not null default false, preview_hash text);
create table ft_homes (
  id text primary key, sample boolean not null default false, price integer not null, beds smallint, baths numeric(4,1), sqft integer,
  address text not null, city text not null, state text not null default 'FL', zip text, lat double precision, lng double precision,
  photos jsonb not null default '[]', brokerage text, status text not null default 'Active', about text, modified_at timestamptz not null default now());
create index ft_homes_find on ft_homes (sample, status, city, price);
create table ft_agents (
  id uuid primary key default gen_random_uuid(), sample boolean not null default false, first_name text not null, last_name text not null, phone text,
  license text, photo_url text, cities text[] not null default '{}', hours jsonb not null default '[]', active boolean not null default true, assigned_at timestamptz);
create table ft_clients (
  id uuid primary key default gen_random_uuid(), sample boolean not null default false, lead_id uuid references prephub_leads(id) on delete cascade,
  first_name text not null, phone text not null, city text, code_hash text not null, code_expires_at timestamptz not null, tries smallint not null default 0, tried_at timestamptz,
  token_hash text unique, agent_id uuid references ft_agents(id), past_agents uuid[] not null default '{}',
  signed_name text, signed_at timestamptz, signed_version text, created_at timestamptz not null default now());
create index ft_clients_phone on ft_clients (phone);
create index ft_clients_lead on ft_clients (lead_id);
create index ft_clients_agent on ft_clients (agent_id);
create table ft_showings (
  id uuid primary key default gen_random_uuid(), client_id uuid not null references ft_clients(id) on delete cascade, home_id text not null references ft_homes(id),
  agent_id uuid not null references ft_agents(id), slot timestamptz not null, status text not null default 'pending' check (status in ('pending','confirmed','declined','canceled')),
  respond_token text not null unique default encode(extensions.gen_random_bytes(16),'hex'), created_at timestamptz not null default now(), answered_at timestamptz);
create unique index ft_showings_one on ft_showings (agent_id, slot) where status in ('pending','confirmed');
create index ft_showings_client on ft_showings (client_id);
create index ft_showings_home on ft_showings (home_id);
alter table ft_settings enable row level security; alter table ft_homes enable row level security; alter table ft_agents enable row level security;
alter table ft_clients enable row level security; alter table ft_showings enable row level security;
revoke all on ft_settings, ft_homes, ft_agents, ft_clients, ft_showings from anon, authenticated;

-- Round robin: whoever covers the area and has waited longest. One at a time, so two buyers never race for a turn.
create function ft_assign(p_client uuid, p_switch boolean default false) returns uuid language plpgsql security definer set search_path = public as $$
declare c ft_clients; a uuid;
begin
  perform pg_advisory_xact_lock(hashtext('ft_assign'));
  select * into c from ft_clients where id = p_client for update;
  if c.id is null then return null; end if;
  if c.agent_id is not null and not p_switch then return c.agent_id; end if;
  select id into a from ft_agents where active and sample = c.sample and id is distinct from c.agent_id and not (id = any(c.past_agents))
    and (c.city is null or cardinality(cities) = 0 or exists (select 1 from unnest(cities) x where lower(x) = lower(c.city)))
    order by assigned_at nulls first, id limit 1;
  if a is null then return c.agent_id; end if;
  update ft_agents set assigned_at = clock_timestamp() where id = a;
  update ft_clients set agent_id = a, past_agents = case when c.agent_id is null then past_agents else past_agents || c.agent_id end where id = c.id;
  return a;
end $$;
-- Counts a wrong code before it is checked, so guessing can't outrun the limit.
create function ft_try(p_id uuid) returns boolean language sql security definer set search_path = public as $$
  with u as (update ft_clients set tries = case when tried_at < now() - interval '1 hour' then 1 else tries + 1 end, tried_at = now()
    where id = p_id and (tries < 5 or tried_at < now() - interval '1 hour') returning 1) select exists (select 1 from u);
$$;
revoke all on function ft_assign(uuid, boolean), ft_try(uuid) from public, anon, authenticated;
grant execute on function ft_assign(uuid, boolean), ft_try(uuid) to service_role;

-- Made-up homes and realtors. They show only in the private preview.
insert into ft_homes (id, sample, price, beds, baths, sqft, address, city, zip, lat, lng, brokerage, about) values
 ('S1', true, 385000, 3, 2, 1480, '120 Sample St', 'Miami', '33129', 25.7540, -80.2100, 'Sample Brokerage', 'Made-up home for the preview.'),
 ('S2', true, 349000, 2, 2, 1120, '48 Example Ave', 'Hialeah', '33010', 25.8576, -80.2781, 'Sample Brokerage', 'Made-up home for the preview.'),
 ('S3', true, 410000, 3, 2.5, 1610, '77 Sample Ct', 'Miami', '33125', 25.7825, -80.2370, 'Sample Brokerage', 'Made-up home for the preview.'),
 ('S4', true, 299000, 2, 1, 940, '9 Preview Rd', 'Homestead', '33030', 25.4687, -80.4776, 'Sample Brokerage', 'Made-up home for the preview.'),
 ('S5', true, 465000, 4, 3, 2050, '310 Example Blvd', 'Orlando', '32801', 28.5421, -81.3790, 'Sample Brokerage', 'Made-up home for the preview.');
insert into ft_agents (sample, first_name, last_name, cities, hours) select true, f, 'Sample', '{}',
 (select jsonb_agg(jsonb_build_object('weekday', d, 'opens', '10:00', 'closes', '18:00')) from generate_series(0,6) d) from unnest(array['Andre','Dana']) f;
