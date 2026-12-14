CREATE OR REPLACE FUNCTION private.doug_available_slots()
 RETURNS SETOF timestamp with time zone
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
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
    and not exists (select 1 from private.doug_live_bookings b where b.slot = s.local_slot at time zone 'America/New_York')
  order by 1
$function$;
