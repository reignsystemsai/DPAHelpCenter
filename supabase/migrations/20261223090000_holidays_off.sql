-- Days Doug blocks on his calendar are closed on every page that offers his times. Christmas and New Year's Day are off for Doug and Bobby.
create or replace function private.doug_available_slots()
returns setof timestamptz language sql stable set search_path to '' as $$
  select distinct s.local_slot at time zone 'America/New_York'
  from generate_series(0, 14) offset_days(n)
  cross join lateral (select (now() at time zone 'America/New_York')::date + offset_days.n as local_day) d
  cross join lateral jsonb_to_recordset(coalesce((
    select blocks from private.doug_booking_hours order by id desc limit 1
  ),'[]')) as h(weekday integer, opens time, closes time)
  cross join lateral generate_series(
    d.local_day + h.opens, d.local_day + h.closes - interval '30 minutes', interval '30 minutes'
  ) s(local_slot)
  where h.weekday = extract(dow from d.local_day) and s.local_slot at time zone 'America/New_York' > now()
    and s.local_slot <= (now() at time zone 'America/New_York') + interval '14 days'
    and (s.local_slot at time zone 'America/New_York') at time zone 'America/New_York' = s.local_slot
    and not coalesce((select r.blocked from public.ws_realtors r where r.kind = 'doug' and r.active limit 1), '[]'::jsonb) ? d.local_day::text
    and not exists (select 1 from private.doug_live_bookings b where b.slot = s.local_slot at time zone 'America/New_York')
    -- Times already taken elsewhere: 100% ready realtor meetings, and calls or showings held on Doug's calendar.
    and not exists (select 1 from public.dpa_ready_bookings r where r.status = 'booked' and r.slot = s.local_slot at time zone 'America/New_York')
    and not exists (select 1 from private.doug_calendar_holds k
      where k.slot < (s.local_slot at time zone 'America/New_York') + interval '30 minutes'
        and k.slot + case when k.kind = 'showing' then interval '1 hour' else interval '30 minutes' end > s.local_slot at time zone 'America/New_York')
  order by 1
$$;

update public.ws_realtors set blocked = (
  select jsonb_agg(distinct x) from jsonb_array_elements(coalesce(blocked, '[]'::jsonb) || '["2026-12-25","2027-01-01"]'::jsonb) x)
where kind = 'doug' and active;
update public.ws_booking_settings s set blocked = (
  select jsonb_agg(distinct x) from jsonb_array_elements(coalesce(s.blocked, '[]'::jsonb) || '["2026-12-25","2027-01-01"]'::jsonb) x)
from public.ws_workspaces w where w.id = s.workspace_id and w.city ilike 'all cities' and w.industry = 'credit repair' and w.billing_status in ('trialing','active');
