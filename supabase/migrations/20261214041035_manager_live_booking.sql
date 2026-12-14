create table private.doug_booking_hours (
  id bigint generated always as identity primary key,
  blocks jsonb not null
);

create table private.doug_booking_invites (
  lead_id uuid primary key references public.prephub_leads(id) on delete cascade,
  token text not null unique default encode(extensions.gen_random_bytes(24), 'hex'),
  created_at timestamptz not null default now()
);

create table private.doug_live_bookings (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null unique references private.doug_booking_invites(lead_id) on delete cascade,
  slot timestamptz not null unique,
  method text not null check (method in ('video', 'phone')),
  booked_at timestamptz not null default now(),
  completed_at timestamptz
);

create table private.doug_booking_notices (
  lead_id uuid not null references private.doug_booking_invites(lead_id) on delete cascade,
  kind text not null check (kind in ('invite', 'lead_confirmation', 'owner_confirmation')),
  status text not null default 'queued' check (status in ('queued','sending','accepted','failed','uncertain','suppressed')),
  queued_at timestamptz not null default now(),
  processed_at timestamptz,
  primary key (lead_id, kind)
);

create function private.doug_booking_new_invite()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.submitted_at is null or (tg_op = 'UPDATE' and old.submitted_at is not null) then
    return new;
  end if;
  if private.prephub_report_cohort(new.lead_id) then return new; end if;
  insert into private.doug_booking_invites (lead_id) values (new.lead_id) on conflict do nothing;
  insert into private.doug_booking_notices (lead_id, kind) values (new.lead_id, 'invite') on conflict do nothing;
  return new;
end;
$$;
revoke all on function private.doug_booking_new_invite() from public;
create trigger doug_booking_new_invite after insert or update of submitted_at on public.prephub_applications
for each row execute function private.doug_booking_new_invite();

create function private.doug_available_slots()
returns setof timestamptz language sql stable set search_path = '' as $$
  select distinct s.local_slot at time zone 'America/New_York'
  from generate_series(0, 27) offset_days(n)
  cross join lateral (select (now() at time zone 'America/New_York')::date + offset_days.n as local_day) d
  cross join lateral jsonb_to_recordset(coalesce((
    select blocks from private.doug_booking_hours order by id desc limit 1
  ),'[]')) as h(weekday integer, opens time, closes time)
  cross join lateral generate_series(
    d.local_day + h.opens, d.local_day + h.closes - interval '30 minutes', interval '30 minutes'
  ) s(local_slot)
  where h.weekday = extract(dow from d.local_day) and s.local_slot at time zone 'America/New_York' > now()
    and (s.local_slot at time zone 'America/New_York') at time zone 'America/New_York' = s.local_slot
    and not exists (select 1 from private.doug_live_bookings b where b.slot = s.local_slot at time zone 'America/New_York')
  order by 1
$$;

create function public.doug_booking_guest(p_token text, p_action text, p_slot timestamptz default null, p_method text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  target uuid;
  booking private.doug_live_bookings%rowtype;
begin
  select i.lead_id into target
  from private.doug_booking_invites i
  left join public.lead_operations o on o.lead_id = i.lead_id
  where i.token = p_token and o.archived_at is null and o.deleted_at is null and o.purging_at is null
  for update of i;
  if not found then return jsonb_build_object('error','This booking link is unavailable.'); end if;

  select * into booking from private.doug_live_bookings where lead_id = target;
  if p_action = 'book' and booking.id is null then
    if p_method is null or p_method not in ('video','phone') or not exists (
      select 1 from private.doug_available_slots() as available(slot) where available.slot = p_slot
    ) then return jsonb_build_object('error','This time is unavailable. Choose another time.'); end if;
    insert into private.doug_live_bookings (lead_id, slot, method)
    values (target, p_slot, p_method)
    on conflict do nothing returning * into booking;
    if not found then return jsonb_build_object('error','This time is unavailable. Choose another time.'); end if;
    insert into private.manager_engagement_milestones (lead_id, level, reached_at)
    values (target, 7, booking.booked_at) on conflict do nothing;
    insert into private.doug_booking_notices (lead_id, kind)
    values (target, 'lead_confirmation'), (target, 'owner_confirmation') on conflict do nothing;
  end if;
  if p_action = 'join' then
    if booking.method = 'video' and booking.completed_at is null
      and now() between booking.slot - interval '10 minutes' and booking.slot + interval '45 minutes' then
      return jsonb_build_object('room',booking.id);
    end if;
    return jsonb_build_object('error','Your room opens 10 minutes before the call.');
  end if;

  if booking.id is not null then
    return jsonb_build_object('booking',jsonb_build_object(
      'slot', booking.slot, 'method', booking.method, 'completed', booking.completed_at is not null
    ));
  end if;
  return jsonb_build_object('slots',coalesce((select jsonb_agg(slot order by slot) from private.doug_available_slots() available(slot)), '[]'));
end;
$$;

create function public.doug_booking_owner(p_action text, p_hours jsonb default null, p_booking uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare target uuid;
begin
  if not exists(select 1 from public.manager_members where user_id = auth.uid() and active and role = 'owner') then
    raise exception 'Owner access required' using errcode = '42501';
  end if;
  if p_action = 'save_hours' then
    if p_hours is null or jsonb_typeof(p_hours) <> 'array' or jsonb_array_length(p_hours) > 35 then
      raise exception 'Enter up to 35 weekly availability blocks';
    end if;
    if exists (
      select 1 from jsonb_to_recordset(p_hours) as h(weekday integer, opens time, closes time)
      where weekday is null or weekday not between 0 and 6 or opens is null or closes is null
        or closes <= opens or extract(second from opens) <> 0 or extract(second from closes) <> 0
        or extract(minute from opens) not in (0,30) or extract(minute from closes) not in (0,30)
    ) then raise exception 'Use valid 30-minute Eastern time boundaries'; end if;
    insert into private.doug_booking_hours(blocks) values (p_hours);
  elsif p_action = 'complete' then
    update private.doug_live_bookings set completed_at = now()
    where id = p_booking and completed_at is null and slot <= now()
    returning lead_id into target;
    if found then
      insert into private.manager_engagement_milestones (lead_id, level)
      values (target, 8) on conflict do nothing;
    end if;
  elsif p_action = 'join' then
    if exists (select 1 from private.doug_live_bookings where id = p_booking and method = 'video'
       and completed_at is null and now() between slot - interval '10 minutes' and slot + interval '45 minutes') then
      return jsonb_build_object('room',p_booking);
    end if;
    return jsonb_build_object('error','This room is outside its scheduled window.');
  end if;
  return jsonb_build_object(
    'hours',coalesce((select blocks from private.doug_booking_hours order by id desc limit 1),'[]'),
    'bookings',coalesce((select jsonb_agg(jsonb_build_object(
      'id',b.id,'slot',b.slot,'method',b.method,'completed_at',b.completed_at,
      'name',concat_ws(' ',l.first_name,l.last_name),'phone',case when b.method = 'phone' then l.phone end
    ) order by b.slot)
    from private.doug_live_bookings b join public.prephub_leads l on l.id = b.lead_id
    where b.slot >= now() - interval '14 days'),'[]')
  );
end;
$$;

create function public.doug_booking_worker_authorized(p_secret text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from vault.decrypted_secrets where name = 'doug_booking_worker'
    and decrypted_secret = p_secret)
$$;

create function public.doug_booking_claim()
returns jsonb language sql security definer set search_path = '' as $$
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
    'can_send', o.archived_at is null and o.deleted_at is null and o.purging_at is null and
      not private.prephub_report_cohort(l.id), 'token', i.token, 'slot', b.slot, 'method', b.method
  )), '[]')
  from claimed c join private.doug_booking_invites i using (lead_id)
  join public.prephub_leads l on l.id = c.lead_id
  left join public.lead_operations o on o.lead_id = c.lead_id
  left join private.doug_live_bookings b on b.lead_id = c.lead_id
$$;

create function public.doug_booking_sms_allowed(p_lead uuid,p_phone text)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.prephub_sms_can_send(p_lead,p_phone)
$$;

create function public.doug_booking_notice_result(p_lead uuid, p_kind text, p_status text)
returns void language sql security definer set search_path = '' as $$
  update private.doug_booking_notices set status = p_status, processed_at = now()
  where lead_id = p_lead and kind = p_kind and status = 'sending'
$$;

revoke all on function public.doug_booking_owner(text,jsonb,uuid) from public, anon, authenticated;
grant execute on function public.doug_booking_owner(text,jsonb,uuid) to authenticated;
revoke all on function public.doug_booking_guest(text,text,timestamptz,text),
  public.doug_booking_worker_authorized(text), public.doug_booking_claim(),
  public.doug_booking_sms_allowed(uuid,text), public.doug_booking_notice_result(uuid,text,text)
  from public, anon, authenticated;
grant execute on function public.doug_booking_guest(text,text,timestamptz,text),
  public.doug_booking_worker_authorized(text), public.doug_booking_claim(),
  public.doug_booking_sms_allowed(uuid,text), public.doug_booking_notice_result(uuid,text,text) to service_role;

do $$
begin
  if not exists(select 1 from vault.secrets where name = 'doug_booking_worker') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'),'doug_booking_worker');
  end if;
end;
$$;
select cron.schedule('doug-live-booking-notices','* * * * *',$job$
  select net.http_post(
    url := 'https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/doug-live-booking',
    headers := jsonb_build_object('Content-Type','application/json','x-booking-worker',decrypted_secret),
    body := '{"action":"dispatch"}'::jsonb, timeout_milliseconds := 55000
  )
  from vault.decrypted_secrets where name = 'doug_booking_worker'
$job$);
