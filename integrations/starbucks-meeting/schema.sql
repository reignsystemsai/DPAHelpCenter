-- Starbucks meetings: additive only. Nothing existing is changed. Service role only.
create table if not exists public.meet_locations (
  realtor_id uuid primary key references public.ws_realtors(id) on delete cascade,
  lat double precision not null, lng double precision not null, at timestamptz not null default now()
); -- one row per realtor: the latest position only, never a history
create table if not exists public.meet_places (
  person_id uuid primary key references public.dpa_ready_people(id) on delete cascade,
  lat double precision not null, lng double precision not null, stores jsonb not null default '[]', at timestamptz not null default now()
);
create table if not exists public.meet_bookings (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references public.dpa_ready_people(id) on delete cascade,
  realtor_id uuid not null references public.ws_realtors(id),
  slot timestamptz not null, store jsonb not null,
  status text not null default 'pending' check (status in ('pending','confirmed','declined','rescheduled','done')),
  respond_token text not null unique default encode(extensions.gen_random_bytes(16),'hex'),
  hold_id uuid, alerted_at timestamptz, created_at timestamptz not null default now(), answered_at timestamptz
);
create unique index if not exists meet_one_active on public.meet_bookings (person_id) where status in ('pending','confirmed');
alter table public.meet_locations enable row level security;
alter table public.meet_places enable row level security;
alter table public.meet_bookings enable row level security;
revoke all on public.meet_locations, public.meet_places, public.meet_bookings from anon, authenticated;

-- A meeting is one hour, so both half hours must be open on the real calendar.
create or replace function public.meet_slots() returns setof timestamptz
language sql stable security definer set search_path to '' as $$
  with o as (select s from private.doug_open_times() s)
  select a.s from o a where exists (select 1 from o b where b.s = a.s + interval '30 minutes') order by 1 $$;

-- The hold is what blocks the hour on every existing calendar. No booker_workspace, so the LeadLeve texts skip it.
create or replace function public.meet_book(p_person uuid, p_realtor uuid, p_slot timestamptz, p_store jsonb, p_name text, p_phone text)
returns text language plpgsql security definer set search_path to '' as $$
declare h uuid; t text;
begin
  perform pg_advisory_xact_lock(hashtext('meet_book'));
  update public.meet_bookings set status = 'done' where person_id = p_person and status in ('pending','confirmed') and slot < now() - interval '1 hour';
  if not exists (select 1 from public.meet_slots() s where s = p_slot) then return null; end if;
  insert into private.doug_calendar_holds (kind, slot, client_name, phone, booked_by, notified_at, notify_status)
    values ('showing', p_slot, p_name, p_phone, 'Starbucks meeting', now(), 'starbucks meeting') returning id into h;
  insert into public.meet_bookings (person_id, realtor_id, slot, store, hold_id) values (p_person, p_realtor, p_slot, p_store, h)
    returning respond_token into t;
  return t;
exception when unique_violation then return null; end $$;

-- Moves a booking on exactly once, and frees the hour when it is over. True only for the caller that made the change.
create or replace function public.meet_set(p_id uuid, p_from text, p_to text) returns boolean
language plpgsql security definer set search_path to '' as $$
declare h uuid;
begin
  update public.meet_bookings set status = p_to, answered_at = now(), alerted_at = null
    where id = p_id and status = p_from returning hold_id into h;
  if not found then return false; end if;
  if p_to in ('declined','rescheduled') then delete from private.doug_calendar_holds where id = h; end if;
  return true;
end $$;
revoke all on function public.meet_slots(), public.meet_book(uuid,uuid,timestamptz,jsonb,text,text), public.meet_set(uuid,text,text) from public, anon, authenticated;
grant execute on function public.meet_slots(), public.meet_book(uuid,uuid,timestamptz,jsonb,text,text), public.meet_set(uuid,text,text) to service_role;

-- Florida Starbucks, copied once from OpenStreetMap (ODbL, credited on the page).
create table if not exists public.meet_stores (id text primary key, name text not null, address text not null default '', lat double precision not null, lng double precision not null);
alter table public.meet_stores enable row level security;
revoke all on public.meet_stores from anon, authenticated;

-- One meet link per pre-approved lead.
create table if not exists public.meet_invites (lead_id uuid primary key references public.prephub_leads(id) on delete cascade, at timestamptz not null default now());
alter table public.meet_invites enable row level security;
revoke all on public.meet_invites from anon, authenticated;

-- Phones that may report where a realtor is. Only a hash of each phone's key is kept.
create table if not exists public.meet_devices (key_hash text primary key, realtor_id uuid not null references public.ws_realtors(id) on delete cascade, at timestamptz not null default now());
alter table public.meet_devices enable row level security;
revoke all on public.meet_devices from anon, authenticated;
create or replace function public.meet_device_new(p_realtor uuid) returns text language plpgsql security definer set search_path to '' as $$
declare k text := encode(extensions.gen_random_bytes(24),'hex');
begin
  delete from public.meet_devices where realtor_id = p_realtor; -- one phone per realtor: the newest sign-in
  insert into public.meet_devices (key_hash, realtor_id) values (encode(extensions.digest(k,'sha256'),'hex'), p_realtor); return k;
end $$;
create or replace function public.meet_ping(p_key text, p_lat double precision, p_lng double precision) returns boolean language plpgsql security definer set search_path to '' as $$
declare r uuid;
begin
  update public.meet_devices set at = now() where key_hash = encode(extensions.digest(p_key,'sha256'),'hex') returning realtor_id into r;
  if r is null then return false; end if;
  if p_lat is null then delete from public.meet_locations where realtor_id = r;
  else insert into public.meet_locations (realtor_id, lat, lng, at) values (r, p_lat, p_lng, now())
    on conflict (realtor_id) do update set lat = excluded.lat, lng = excluded.lng, at = excluded.at; end if;
  return true;
end $$;
revoke all on function public.meet_device_new(uuid), public.meet_ping(text,double precision,double precision) from public, anon, authenticated;
grant execute on function public.meet_device_new(uuid), public.meet_ping(text,double precision,double precision) to service_role;
