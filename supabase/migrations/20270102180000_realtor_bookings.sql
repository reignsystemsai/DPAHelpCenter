-- Booking clients on a realtor's calendar. A paid RealtorLeve feature: every path in here checks the subscription, so there is no way around it.
-- Each booking is also an entry on the realtor's own RealtorLeve calendar (ws_callbacks), so both places always match. Canceling in either one cancels it.
create table private.realtor_bookings (
  id uuid primary key default gen_random_uuid(), share_id uuid not null references public.prephub_shares(id) on delete cascade, lead_id uuid not null references public.prephub_leads(id) on delete cascade,
  workspace_id uuid not null references public.ws_workspaces(id) on delete cascade, callback_id uuid not null unique references public.ws_callbacks(id) on delete cascade,
  kind text not null check (kind in ('call', 'meeting', 'showing')), place text not null default '' check (length(place) <= 160), booked_by text not null check (booked_by in ('realtor', 'dpa')), created_at timestamptz not null default now());
create index realtor_bookings_lead on private.realtor_bookings (lead_id); create index realtor_bookings_share on private.realtor_bookings (share_id);
alter table private.realtor_bookings enable row level security;

-- The realtor's RealtorLeve account, only while the subscription (or its free trial) is running.
create function private.realtor_space(p_email text) returns uuid language sql stable security definer set search_path to '' as $$
  select w.id from public.ws_members m join public.ws_workspaces w on w.id = m.workspace_id
   where lower(m.email) = lower(p_email) and w.industry = 'real estate' and w.status = 'active' and w.billing_status in ('trialing', 'active') order by m.created_at limit 1 $$;
-- When they're free: [{"weekday":1,"opens":"09:00","closes":"17:00"}]. Set in RealtorLeve. Nothing set yet means 9 to 7.
create function private.realtor_hours(p_ws uuid) returns jsonb language sql stable security definer set search_path to '' as $$
  select coalesce((select r.hours from public.ws_realtors r where r.member_workspace_id = p_ws and r.active and jsonb_array_length(coalesce(r.hours, '[]')) > 0 limit 1),
    (select jsonb_agg(jsonb_build_object('weekday', a.weekday, 'opens', to_char(a.start_time, 'HH24:MI'), 'closes', to_char(a.end_time, 'HH24:MI')) order by a.weekday, a.start_time) from public.ws_availability_rules a where a.workspace_id = p_ws),
    (select jsonb_agg(jsonb_build_object('weekday', d, 'opens', '09:00', 'closes', '19:00')) from generate_series(0, 6) d)) $$;
-- Is this half hour inside the hours they set? A day with its own hours, or a day they blocked, comes before the weekly ones.
create function private.realtor_free(p_ws uuid, p_day date, p_time time) returns boolean language sql stable security definer set search_path to '' as $$
  with r as (select blocked, day_hours -> p_day::text own from public.ws_realtors where member_workspace_id = p_ws and active limit 1)
  select not exists (select 1 from r where coalesce(blocked, '[]') ? p_day::text) and exists (
    select 1 from (select own h from r where jsonb_typeof(own) = 'object' union all select h from jsonb_array_elements(private.realtor_hours(p_ws)) h where (h->>'weekday')::int = extract(dow from p_day) and not exists (select 1 from r where jsonb_typeof(own) = 'object')) z
     where p_time >= (z.h->>'opens')::time and extract(epoch from p_time) + 1800 <= extract(epoch from (z.h->>'closes')::time)) $$;
-- Everything that holds time on the realtor's calendar.
create function private.realtor_busy(p_ws uuid, p_from timestamptz, p_to timestamptz) returns table(id uuid, at timestamptz, n text, note text) language sql stable security definer set search_path to '' as $$
  select c.id, c.at, c.client_name, c.note from public.ws_callbacks c where c.workspace_id = p_ws and c.at >= p_from and c.at < p_to and c.canceled_at is null and c.done_at is null
  union all select b.id, b.slot, coalesce(b.client_name, 'Client'), null from public.ws_realtor_bookings b join public.ws_realtors r on r.id = b.realtor_id where r.member_workspace_id = p_ws and b.slot >= p_from and b.slot < p_to and b.canceled_at is null and b.status <> 'declined'
  union all select h.id, h.slot, coalesce(h.client_name, 'Booked'), null from private.doug_calendar_holds h where h.slot >= p_from and h.slot < p_to and h.closed_at is null and exists (select 1 from public.ws_realtors r where r.member_workspace_id = p_ws and r.kind = 'doug' and r.active) $$;

create function public.realtor_calendar(p_email text, p_from date, p_to date) returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare ws uuid := private.realtor_space(p_email);
begin
  if ws is null then return jsonb_build_object('member', false); end if;
  if p_to - p_from not between 1 and 100 then raise exception 'Choose a month.' using errcode = '22023'; end if;
  return jsonb_build_object('member', true, 'hours', private.realtor_hours(ws), 'items', coalesce((select jsonb_agg(jsonb_build_object(
      'at', b.at, 'day', to_char(b.at at time zone 'America/New_York', 'YYYY-MM-DD'), 't', to_char(b.at at time zone 'America/New_York', 'HH24:MI'), 'n', b.n, 'kind', coalesce(k.kind, 'other'), 'place', k.place, 'by', k.booked_by, 'id', k.id, 'share', k.share_id) order by b.at)
    from private.realtor_busy(ws, p_from::timestamp at time zone 'America/New_York', p_to::timestamp at time zone 'America/New_York') b left join private.realtor_bookings k on k.callback_id = b.id), '[]'));
end $$;

create function public.realtor_book(p_share uuid, p_by text, p_kind text, p_day date, p_time time, p_place text) returns jsonb language plpgsql security definer set search_path to '' as $$
declare s record; ws uuid; at timestamptz := (p_day + p_time) at time zone 'America/New_York'; cb uuid; b uuid; who text;
begin
  select h.id, h.lead_id, h.email, h.name, l.first_name, l.last_name, l.phone, l.email mail into s from public.prephub_shares h join public.prephub_leads l on l.id = h.lead_id where h.id = p_share and h.role = 'agent' and h.status = 'on';
  if s.id is null then return jsonb_build_object('error', 'This client isn’t sharing with a realtor right now.'); end if;
  ws := private.realtor_space(s.email); if ws is null then return jsonb_build_object('error', 'subscribe'); end if;
  if p_by not in ('realtor', 'dpa') or p_kind not in ('call', 'meeting', 'showing') then return jsonb_build_object('error', 'Choose what to book.'); end if;
  if at < now() + interval '5 minutes' then return jsonb_build_object('error', 'Choose a time that’s still ahead.'); end if;
  if at > now() + interval '180 days' then return jsonb_build_object('error', 'Choose a day in the next 6 months.'); end if;
  if p_kind <> 'call' and length(trim(coalesce(p_place, ''))) < 3 then return jsonb_build_object('error', 'Add the address.'); end if;
  if p_kind = 'showing' and not exists (select 1 from private.home_files f where f.lead_id = s.lead_id and f.approved_at is not null and f.not_yet_at is null and f.letter_path is not null) then
    return jsonb_build_object('error', 'Showings open once ' || coalesce(s.first_name, 'this client') || ' is pre-approved.'); end if;
  if p_by = 'dpa' and not private.realtor_free(ws, p_day, p_time) then
    return jsonb_build_object('error', 'That’s outside the hours this realtor set.'); end if;
  perform pg_advisory_xact_lock(hashtextextended('realtor-book:' || ws, 0));
  if exists (select 1 from private.realtor_busy(ws, at - interval '29 minutes', at + interval '30 minutes')) then return jsonb_build_object('error', 'That time is taken. Choose one at least 30 minutes apart.'); end if;
  who := trim(concat_ws(' ', s.first_name, s.last_name));
  insert into public.ws_callbacks (workspace_id, client_name, client_phone, at, note, created_by) values (ws, coalesce(nullif(who, ''), 'Client'), nullif(regexp_replace(coalesce(s.phone, ''), '\D', '', 'g'), ''), at,
    initcap(p_kind) || case when p_kind = 'call' then '' else ' · ' || left(trim(p_place), 160) end, case when p_by = 'dpa' then 'DPA Help Center' else 'PREPHUB clients' end) returning id into cb;
  insert into private.realtor_bookings (share_id, lead_id, workspace_id, callback_id, kind, place, booked_by) values (s.id, s.lead_id, ws, cb, p_kind, case when p_kind = 'call' then '' else left(trim(p_place), 160) end, p_by) returning id into b;
  return jsonb_build_object('id', b);
end $$;

-- p_email set: the realtor. p_email null: DPA Help Center, for that one client.
create function public.realtor_unbook(p_id uuid, p_email text, p_lead uuid) returns jsonb language plpgsql security definer set search_path to '' as $$
declare b record;
begin
  select k.* into b from private.realtor_bookings k where k.id = p_id and case when p_email is null then k.lead_id = p_lead else k.workspace_id = private.realtor_space(p_email) end;
  if b.id is null then return jsonb_build_object('error', 'That booking isn’t on this calendar anymore.'); end if;
  update public.ws_callbacks set canceled_at = now() where id = b.callback_id and canceled_at is null and at > now(); if not found then return jsonb_build_object('error', 'That one is already over or canceled.'); end if;
  return jsonb_build_object('id', b.id);
end $$;

-- What both sides need for the email: who, when, where.
create function public.realtor_booking(p_id uuid) returns jsonb language sql stable security definer set search_path to '' as $$
  select jsonb_build_object('kind', k.kind, 'place', k.place, 'by', k.booked_by, 'at', c.at, 'when', to_char(c.at at time zone 'America/New_York', 'FMDay, FMMonth FMDD "at" FMHH12:MI AM'), 'client', l.first_name, 'client_name', trim(concat_ws(' ', l.first_name, l.last_name)), 'client_email', l.email, 'realtor', h.name, 'realtor_email', h.email)
    from private.realtor_bookings k join public.ws_callbacks c on c.id = k.callback_id join public.prephub_leads l on l.id = k.lead_id join public.prephub_shares h on h.id = k.share_id where k.id = p_id $$;

-- What a client has coming up with their realtor.
create function public.client_bookings(p_lead uuid) returns jsonb language sql stable security definer set search_path to '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'kind', k.kind, 'place', k.place, 'realtor', h.name, 'when', to_char(c.at at time zone 'America/New_York', 'FMDay, FMMonth FMDD "at" FMHH12:MI AM')) order by c.at), '[]')
    from private.realtor_bookings k join public.ws_callbacks c on c.id = k.callback_id and c.canceled_at is null and c.done_at is null and c.at > now() - interval '30 minutes' join public.prephub_shares h on h.id = k.share_id and h.status = 'on' where k.lead_id = p_lead $$;

do $$ declare f text; begin
  foreach f in array array['private.realtor_space(text)', 'private.realtor_hours(uuid)', 'private.realtor_free(uuid, date, time)', 'private.realtor_busy(uuid, timestamptz, timestamptz)', 'public.realtor_calendar(text, date, date)', 'public.realtor_book(uuid, text, text, date, time, text)', 'public.realtor_unbook(uuid, text, uuid)', 'public.realtor_booking(uuid)', 'public.client_bookings(uuid)'] loop
    execute 'revoke all on function ' || f || ' from public, anon, authenticated'; end loop;
  foreach f in array array['public.realtor_calendar(text, date, date)', 'public.realtor_book(uuid, text, text, date, time, text)', 'public.realtor_unbook(uuid, text, uuid)', 'public.realtor_booking(uuid)', 'public.client_bookings(uuid)'] loop
    execute 'grant execute on function ' || f || ' to service_role'; end loop; end $$;
