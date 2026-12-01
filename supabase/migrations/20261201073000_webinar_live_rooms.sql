create table public.webinar_live_rooms (
  webinar_id uuid primary key references public.webinars(id) on delete cascade,
  invite_key uuid not null unique default gen_random_uuid(),
  session_id uuid,
  host_id uuid references public.manager_members(user_id) on delete set null,
  state text not null default 'waiting' check (state in ('waiting', 'starting', 'live', 'ended')),
  lease_until timestamptz not null default '-infinity',
  check (state not in ('starting', 'live') or session_id is not null)
);

alter table public.webinar_live_rooms enable row level security;
revoke all on public.webinar_live_rooms from public, anon, authenticated;
grant select, insert, update, delete on public.webinar_live_rooms to service_role;
