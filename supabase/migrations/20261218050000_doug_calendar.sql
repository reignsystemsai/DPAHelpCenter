-- Doug's calendar: recurring blocks (classes, live webinar), call/showing holds,
-- a single owner RPC for the Manager Calendar page, and a daily webinar-prep alert.

create table if not exists private.doug_calendar_blocks (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('class','webinar')),
  title text not null,
  detail text,
  weekday integer not null check (weekday between 0 and 6),
  rule text not null default 'weekly' check (rule in ('weekly','last_weekday_of_month')),
  starts time not null,
  ends time not null check (ends > starts),
  from_date date not null,
  to_date date,
  prep_days integer not null default 0 check (prep_days between 0 and 30),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists private.doug_calendar_holds (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('call','showing')),
  slot timestamptz not null,
  client_name text,
  phone text,
  lead_id uuid,
  booked_by text not null default 'Doug',
  created_at timestamptz not null default now(),
  unique (kind, slot)
);

-- Seed: Barry Spring 2027 on-campus classes (approved Dec 17, 2026) and the monthly live webinar.
insert into private.doug_calendar_blocks (kind,title,detail,weekday,rule,starts,ends,from_date,to_date,prep_days)
select * from (values
  ('class','MBA 660 Managerial Accounting','Hybrid · Andreas Hall 110 · Barry',1,'weekly','18:00'::time,'21:00'::time,'2027-01-11'::date,'2027-02-27'::date,0),
  ('class','MBA 692 Social/Legal/Ethics of Business','Hybrid · Andreas Hall 110 · Barry',4,'weekly','18:00'::time,'21:00'::time,'2027-03-08'::date,'2027-04-24'::date,0),
  ('webinar','LIVE WEBINAR','Monthly · last Tuesday · prep due 7 days before: slides, giveaway, links, talk track',2,'last_weekday_of_month','19:00'::time,'20:00'::time,'2026-12-01'::date,null::date,7)
) v(kind,title,detail,weekday,rule,starts,ends,from_date,to_date,prep_days)
where not exists (select 1 from private.doug_calendar_blocks);

-- Call hours: 2–4 PM every day, weekends included.
insert into private.doug_booking_hours (blocks)
select '[{"weekday":0,"opens":"14:00","closes":"16:00"},{"weekday":1,"opens":"14:00","closes":"16:00"},{"weekday":2,"opens":"14:00","closes":"16:00"},{"weekday":3,"opens":"14:00","closes":"16:00"},{"weekday":4,"opens":"14:00","closes":"16:00"},{"weekday":5,"opens":"14:00","closes":"16:00"},{"weekday":6,"opens":"14:00","closes":"16:00"}]'::jsonb;

create or replace function public.doug_calendar(
  p_action text, p_from date default null, p_to date default null,
  p_kind text default null, p_slot timestamptz default null, p_name text default null)
returns jsonb language plpgsql security definer set search_path to '' as $$
begin
  if not exists(select 1 from public.manager_members where user_id = auth.uid() and active and role = 'owner') then
    raise exception 'Owner access required' using errcode = '42501';
  end if;
  if p_action = 'hold' then
    if p_kind not in ('call','showing') or p_slot is null then raise exception 'Choose a call or showing slot'; end if;
    insert into private.doug_calendar_holds (kind, slot, client_name, booked_by)
    values (p_kind, p_slot, nullif(trim(p_name),''), 'Doug') on conflict (kind, slot) do nothing;
  elsif p_action = 'release' then
    delete from private.doug_calendar_holds where kind = p_kind and slot = p_slot and lead_id is null;
  end if;
  return jsonb_build_object(
    'hours', coalesce((select blocks from private.doug_booking_hours order by id desc limit 1), '[]'),
    'blocks', coalesce((select jsonb_agg(to_jsonb(b) - 'created_at' order by b.id)
      from private.doug_calendar_blocks b where b.active), '[]'),
    'holds', coalesce((select jsonb_agg(jsonb_build_object('kind',h.kind,'slot',h.slot,'name',h.client_name,'phone',h.phone,'booked_by',h.booked_by) order by h.slot)
      from private.doug_calendar_holds h
      where p_from is null or h.slot between p_from::timestamptz - interval '1 day' and p_to::timestamptz + interval '2 days'), '[]'),
    'bookings', coalesce((select jsonb_agg(jsonb_build_object('slot',b.slot,'method',b.method,
        'name',concat_ws(' ',l.first_name,l.last_name),'phone',case when b.method='phone' then l.phone end,'completed_at',b.completed_at) order by b.slot)
      from private.doug_live_bookings b join public.prephub_leads l on l.id = b.lead_id
      where p_from is null or b.slot between p_from::timestamptz - interval '1 day' and p_to::timestamptz + interval '2 days'), '[]')
  );
end $$;
revoke all on function public.doug_calendar(text,date,date,text,timestamptz,text) from public, anon;
grant execute on function public.doug_calendar(text,date,date,text,timestamptz,text) to authenticated;

-- Daily check (9 AM ET): 7 days before each live webinar, log a prep alert in Business Alerts.
create or replace function private.doug_webinar_prep_alert() returns void
language plpgsql security definer set search_path to '' as $$
declare b record; today date := (now() at time zone 'America/New_York')::date; m date; occ date;
begin
  for b in select * from private.doug_calendar_blocks where active and kind = 'webinar' and prep_days > 0 loop
    for i in 0..1 loop
      m := (date_trunc('month', today) + make_interval(months => i))::date;
      occ := (m + interval '1 month' - interval '1 day')::date;
      while extract(dow from occ) <> b.weekday loop occ := occ - 1; end loop;
      if occ - b.prep_days = today and occ >= b.from_date and (b.to_date is null or occ <= b.to_date) then
        insert into public.doug_business_alerts (event_key, kind, source, summary, next_step, sms_status)
        select 'webinar-prep-' || occ, 'daily_status', 'Calendar',
          b.title || ' is ' || to_char(occ,'Dy Mon DD') || ' at ' || to_char(b.starts,'FMHH12:MI AM') || ' — 7 days out',
          'Have ready: presentation/slides, giveaway, links, talk track', 'logged'
        where not exists (select 1 from public.doug_business_alerts where event_key = 'webinar-prep-' || occ);
      end if;
    end loop;
  end loop;
end $$;

select cron.unschedule(jobid) from cron.job where jobname = 'doug-webinar-prep-alert';
select cron.schedule('doug-webinar-prep-alert', '0 14 * * *', 'select private.doug_webinar_prep_alert()');
