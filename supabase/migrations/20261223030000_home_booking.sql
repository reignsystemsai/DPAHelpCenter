-- Homepage booking: a 100% ready lead books Doug's calendar right after the homepage questions.
-- Uses Doug's existing calendar (hours, holds, bookings, confirmations). Server only.
create or replace function private.doug_open_times()
returns setof timestamptz language sql stable set search_path to '' as $$
  with cfg as (
    select coalesce((select blocked from public.ws_realtors where kind = 'doug' and active limit 1), '[]'::jsonb) as off,
      coalesce((select day_hours from public.ws_realtors where kind = 'doug' and active limit 1), '{}'::jsonb) as day_hours
  ), t as (
    select s.slot, s.slot at time zone 'America/New_York' as loc from private.doug_available_slots() as s(slot)
  )
  select t.slot from t cross join cfg
  where t.slot >= now() + interval '60 minutes'
    and not cfg.off ? t.loc::date::text
    and (cfg.day_hours -> t.loc::date::text is null or (
      t.loc::time >= (cfg.day_hours -> t.loc::date::text ->> 'opens')::time
      and t.loc::time + interval '30 minutes' <= (cfg.day_hours -> t.loc::date::text ->> 'closes')::time))
    and not exists (select 1 from private.doug_calendar_blocks b
      where b.active and b.weekday = extract(dow from t.loc)
        and t.loc::date >= b.from_date and (b.to_date is null or t.loc::date <= b.to_date)
        and (b.rule = 'weekly' or (b.rule = 'last_weekday_of_month'
          and t.loc::date + 7 > (date_trunc('month', t.loc::date) + interval '1 month')::date))
        and t.loc::time < b.ends and t.loc::time + interval '30 minutes' > b.starts)
  order by 1
$$;

create or replace function public.doug_ready_calendar(p_lead uuid, p_action text, p_slot timestamptz default null)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare
  link text;
  booking private.doug_live_bookings%rowtype;
begin
  if not exists (
    select 1 from public.prephub_leads l left join public.lead_operations o on o.lead_id = l.id
    where l.id = p_lead and l.current_readiness_score >= 100
      and o.archived_at is null and o.deleted_at is null and o.purging_at is null
  ) then return jsonb_build_object('error', 'This calendar is not open for this lead.'); end if;

  insert into private.doug_booking_invites (lead_id) values (p_lead) on conflict do nothing;
  select token into link from private.doug_booking_invites where lead_id = p_lead for update;
  select * into booking from private.doug_live_bookings where lead_id = p_lead;

  -- A call that passed without being completed never blocks a new time.
  if p_action = 'book' and (booking.id is null or (booking.completed_at is null and booking.slot < now() - interval '1 hour')) then
    if p_slot is null or not exists (select 1 from private.doug_open_times() as s(slot) where s.slot = p_slot) then
      return jsonb_build_object('error', 'That time was just taken. Please pick another.');
    end if;
    begin
      if booking.id is null then
        insert into private.doug_live_bookings (lead_id, slot, method) values (p_lead, p_slot, 'phone') returning * into booking;
      else
        update private.doug_live_bookings set slot = p_slot, method = 'phone', booked_at = now()
        where id = booking.id returning * into booking;
      end if;
    exception when unique_violation then
      return jsonb_build_object('error', 'That time was just taken. Please pick another.');
    end;
    insert into private.manager_engagement_milestones (lead_id, level, reached_at)
    values (p_lead, 7, booking.booked_at) on conflict do nothing;
    insert into private.doug_booking_notices (lead_id, kind)
    values (p_lead, 'lead_confirmation'), (p_lead, 'owner_confirmation')
    on conflict (lead_id, kind) do update set status = 'queued', queued_at = now(), processed_at = null;
  end if;

  if booking.id is not null and (booking.completed_at is not null or booking.slot >= now() - interval '1 hour') then
    return jsonb_build_object('token', link, 'booking', jsonb_build_object('slot', booking.slot, 'completed', booking.completed_at is not null));
  end if;
  return jsonb_build_object('token', link, 'slots', coalesce((select jsonb_agg(s.slot order by s.slot) from private.doug_open_times() as s(slot)), '[]'::jsonb));
end $$;
revoke all on function public.doug_ready_calendar(uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function public.doug_ready_calendar(uuid, text, timestamptz) to service_role;

-- One-tap application link on an unsigned page: only for a brand new lead whose email has never been used here.
create or replace function public.home_application_link(p_lead uuid)
returns uuid language plpgsql security definer set search_path to '' as $$
begin
  if not exists (
    select 1 from public.prephub_leads l
    where l.id = p_lead and l.created_at > now() - interval '1 hour' and l.current_readiness_score >= 100 and l.user_id is null
      and not exists (select 1 from public.prephub_leads x where lower(trim(x.email)) = lower(trim(l.email)) and x.id <> l.id)
      and not exists (select 1 from auth.users u where lower(u.email) = lower(trim(l.email)))
  ) then return null; end if;
  return public.prephub_issue_entry_link(p_lead, 'application');
end $$;
revoke all on function public.home_application_link(uuid) from public, anon, authenticated;
grant execute on function public.home_application_link(uuid) to service_role;

-- Already booked with Doug: submitting the application no longer asks them to book again.
create or replace function private.doug_booking_new_invite()
returns trigger language plpgsql security definer set search_path to '' as $$
begin
  if new.submitted_at is null or (tg_op = 'UPDATE' and old.submitted_at is not null) then
    return new;
  end if;
  if private.prephub_report_cohort(new.lead_id) then return new; end if;
  insert into private.doug_booking_invites (lead_id) values (new.lead_id) on conflict do nothing;
  if not exists (select 1 from private.doug_live_bookings b where b.lead_id = new.lead_id
      and (b.completed_at is not null or b.slot >= now() - interval '1 hour')) then
    insert into private.doug_booking_notices (lead_id, kind) values (new.lead_id, 'invite') on conflict do nothing;
  end if;
  return new;
end $$;

-- Doug's booking text now says who booked.
create or replace function public.doug_booking_claim()
returns jsonb language sql security definer set search_path to '' as $$
  with due as (
    select n.lead_id, n.kind
    from private.doug_booking_notices n
    where n.status = 'queued'
    order by n.queued_at, n.kind limit 12
    for update skip locked
  ), claimed as (
    update private.doug_booking_notices n set status = 'sending', processed_at = now()
    from due where (n.lead_id,n.kind) = (due.lead_id,due.kind) returning n.lead_id,n.kind
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'lead_id', c.lead_id, 'kind', c.kind, 'email', l.email, 'phone', private.prephub_e164(l.phone),
    'name', nullif(btrim(concat_ws(' ', l.first_name, l.last_name)), ''),
    'can_send', o.archived_at is null and o.deleted_at is null and o.purging_at is null and
      not private.prephub_report_cohort(l.id), 'token', i.token, 'slot', b.slot, 'method', b.method
  )), '[]')
  from claimed c join private.doug_booking_invites i using (lead_id)
  join public.prephub_leads l on l.id = c.lead_id
  left join public.lead_operations o on o.lead_id = c.lead_id
  left join private.doug_live_bookings b on b.lead_id = c.lead_id
$$;

-- 15 minutes before a call on Doug's calendar: claim it once, then the worker texts the client and Doug.
create table if not exists private.doug_booking_reminders (
  booking_id uuid not null references private.doug_live_bookings(id) on delete cascade,
  slot timestamptz not null, claimed_at timestamptz not null default now(), primary key (booking_id, slot)
);
create or replace function public.doug_booking_reminder_claim()
returns jsonb language sql security definer set search_path to '' as $$
  with claimed as (
    insert into private.doug_booking_reminders (booking_id, slot)
    select b.id, b.slot from private.doug_live_bookings b
    where b.completed_at is null and b.slot between now() + interval '2 minutes' and now() + interval '16 minutes'
    on conflict do nothing returning booking_id
  )
  select coalesce(jsonb_agg(jsonb_build_object('lead_id', l.id, 'name', nullif(btrim(concat_ws(' ', l.first_name, l.last_name)), ''),
    'phone', private.prephub_e164(l.phone), 'token', i.token, 'slot', b.slot, 'method', b.method)), '[]'::jsonb)
  from claimed c join private.doug_live_bookings b on b.id = c.booking_id
  join private.doug_booking_invites i on i.lead_id = b.lead_id
  join public.prephub_leads l on l.id = b.lead_id
  left join public.lead_operations o on o.lead_id = l.id
  where o.archived_at is null and o.deleted_at is null and o.purging_at is null
$$;
revoke all on function public.doug_booking_reminder_claim() from public, anon, authenticated;
grant execute on function public.doug_booking_reminder_claim() to service_role;
