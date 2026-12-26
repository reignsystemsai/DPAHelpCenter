-- Nobody gets left waiting: Doug says YES or NO to each booking, both sides hear 15 minutes before, and a missed call always gets a new time offered.
create function private.call_watch_sync() returns void language sql security definer set search_path to '' as $$
  insert into private.call_checks (source, booking_id, slot, lead_id, who, taker_phone, owner, minutes, name, phone, email)
  select 'ready', b.id, b.slot, l.id, 'Doug', '+16892828783', true, 30, nullif(btrim(concat_ws(' ', l.first_name, l.last_name)), ''), private.prephub_e164(l.phone), lower(l.email)
  from private.doug_live_bookings b join public.prephub_leads l on l.id = b.lead_id left join public.lead_operations o on o.lead_id = l.id
  where b.completed_at is null and b.slot > now() and o.archived_at is null and o.deleted_at is null and o.purging_at is null and not private.prephub_report_cohort(l.id)
  union all
  select 'team', b.id, b.starts_at, l.id, case when b.workspace_id = private.ml_ws() then 'Doug' else coalesce(split_part(nullif(btrim(w.owner_name), ''), ' ', 1), 'our team') end, private.prephub_e164(coalesce(nullif(s.notify_phone, ''), w.contact_phone)), b.workspace_id = private.ml_ws(), 15,
    coalesce(nullif(btrim(concat_ws(' ', c.first_name, c.last_name)), ''), 'Client'), private.prephub_e164(coalesce(c.phone, b.client_phone)), lower(coalesce(b.client_email, c.email))
  from public.ws_bookings b join public.ws_workspaces w on w.id = b.workspace_id left join public.ws_booking_settings s on s.workspace_id = w.id
    left join public.ws_leads c on c.id = b.lead_id join public.prephub_leads l on l.id::text = b.source_ref left join public.lead_operations o on o.lead_id = l.id
  where b.status in ('booked', 'confirmed') and b.starts_at > now() and (w.id = private.ml_ws() or w.city ~* '^all cities$')
    and o.deleted_at is null and o.purging_at is null and not private.prephub_report_cohort(l.id)
  on conflict (booking_id, slot) do nothing;
$$;
-- Still on the calendar for that same time.
create function private.call_on(c private.call_checks) returns boolean language sql stable security definer set search_path to '' as $$
  select case c.source when 'ready' then exists (select from private.doug_live_bookings b where b.id = c.booking_id and b.slot = c.slot and b.completed_at is null)
    else exists (select from public.ws_bookings b where b.id = c.booking_id and b.starts_at = c.slot and b.status in ('booked', 'confirmed')) end;
$$;
-- Any sign that they talked, so nobody is asked about a call that clearly happened.
create function private.call_happened(c private.call_checks) returns boolean language sql stable security definer set search_path to '' as $$
  select coalesce(c.talked, false) or case c.source when 'ready' then exists (select from private.doug_live_bookings b where b.id = c.booking_id and b.completed_at is not null)
    else exists (select from public.ws_bookings b where b.id = c.booking_id and (greatest(b.picked_up_at, b.first_connected_at) >= c.slot - interval '30 minutes'
      or exists (select from public.ws_calls k where k.lead_id = b.lead_id and k.connected_at >= c.slot - interval '30 minutes'))) end;
$$;
create function private.call_can_text(c private.call_checks) returns boolean language sql stable security definer set search_path to '' as $$
  select private.prephub_sms_can_send(c.lead_id, c.phone) or (c.source = 'team' and not public.ws_sms_stopped(c.phone)
    and exists (select from public.ws_bookings b join public.ws_leads l on l.id = b.lead_id where b.id = c.booking_id and l.sms_consent));
$$;
create function private.call_can_email(c private.call_checks) returns boolean language sql stable security definer set search_path to '' as $$
  select c.email ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' and not exists (select from public.prephub_email_suppressions e where e.email = c.email);
$$;

-- What is due right now. Each piece is claimed once, so a slow minute never sends it twice.
create function public.call_watch_claim() returns jsonb language plpgsql security definer set search_path to '' as $$
declare out jsonb := '[]'; r record; day boolean := extract(hour from now() at time zone 'America/New_York') between 8 and 20;
begin
  perform private.call_watch_sync();
  for r in
    with take as (update private.call_checks c set asked_take_at = now() where c.owner and c.asked_take_at is null and c.can_take is null and day
        and c.created_at < now() - interval '2 minutes' and c.slot > now() + interval '20 minutes' and private.call_on(c) returning c.*, 'take' kind),
    soon as (update private.call_checks c set client_mail_at = now() where c.client_mail_at is null and c.can_take is distinct from false
        and c.slot between now() + interval '2 minutes' and now() + interval '16 minutes' and private.call_on(c) and not private.call_can_text(c) and private.call_can_email(c) returning c.*, 'soon' kind),
    talk as (update private.call_checks c set asked_talk_at = now() where c.asked_talk_at is null and c.talked is null and c.moved_at is null and c.can_take is distinct from false
        and now() between c.slot + make_interval(mins => c.minutes + 5) and c.slot + interval '6 hours' and private.call_on(c) and not private.call_happened(c) returning c.*, 'talk' kind),
    moved as (update private.call_checks c set moved_at = now() where c.moved_at is null and day and c.slot > now() - interval '3 days' and private.call_on(c) and not private.call_happened(c)
        and ((c.can_take = false and c.can_take_at < now() - interval '2 minutes') or (c.talked = false and c.talked_at < now() - interval '2 minutes')
          or (c.talked is null and c.asked_talk_at < now() - interval '60 minutes')) returning c.*, case when c.can_take = false then 'declined' else 'missed' end kind)
    select * from take union all select * from soon union all select * from talk union all select * from moved
  loop
    out := out || jsonb_build_object('id', r.id, 'kind', r.kind, 'token', r.token, 'lead_id', r.lead_id, 'who', r.who, 'taker', r.taker_phone, 'owner', r.owner, 'name', r.name, 'phone', r.phone, 'email', r.email, 'slot', r.slot,
      'answered', r.talked is not null or r.can_take is not null,
      'text_ok', (select private.call_can_text(c) from private.call_checks c where c.id = r.id), 'email_ok', (select private.call_can_email(c) from private.call_checks c where c.id = r.id));
  end loop;
  -- A team booking Doug can't take leaves the calendar here. His own page frees itself through call_closed.
  update public.ws_bookings b set status = 'canceled', canceled_at = now(), canceled_by = 'Doug', cancel_reason = 'Doug could not take this time'
    from private.call_checks c where c.source = 'team' and c.can_take = false and c.moved_at is not null and b.id = c.booking_id and b.starts_at = c.slot and b.status in ('booked', 'confirmed');
  update public.ws_callbacks k set canceled_at = now() from private.call_checks c join public.ws_bookings b on b.id = c.booking_id
    where c.source = 'team' and c.can_take = false and c.moved_at is not null and k.lead_id = b.lead_id and k.at = c.slot and k.canceled_at is null and k.done_at is null;
  return out;
end $$;
create function public.call_watch_result(p_id uuid, p_kind text, p_result jsonb) returns void language sql security definer set search_path to '' as $$
  update private.call_checks set log = log || jsonb_build_object(p_kind, p_result || jsonb_build_object('at', now())) where id = p_id;
$$;
-- The link that goes in Doug's "new call" text.
create function public.call_watch_token(p_lead uuid) returns text language plpgsql security definer set search_path to '' as $$
declare t text;
begin
  perform private.call_watch_sync();
  update private.call_checks c set asked_take_at = coalesce(c.asked_take_at, now()) from private.doug_live_bookings b
    where b.lead_id = p_lead and c.booking_id = b.id and c.slot = b.slot and c.slot > now() returning c.token into t;
  return t;
end $$;
-- The YES / NO page. The link is the key, and it only answers for one call.
create function public.call_watch_answer(p_token text, p_answer text default null) returns jsonb language plpgsql security definer set search_path to '' as $$
declare c private.call_checks%rowtype; ask text;
begin
  select * into c from private.call_checks where token = p_token for update;
  if c.id is null or c.slot < now() - interval '4 days' then return jsonb_build_object('error', 'This link is no longer open.'); end if;
  ask := case when now() < c.slot then 'take' else 'talk' end;
  if p_answer in ('yes', 'no') and (c.moved_at is null or p_answer = 'yes' and ask = 'talk') then
    if ask = 'take' then update private.call_checks set can_take = p_answer = 'yes', can_take_at = now() where id = c.id returning * into c;
    else
      update private.call_checks set talked = p_answer = 'yes', talked_at = now() where id = c.id returning * into c;
      if c.talked and c.source = 'ready' then
        update private.doug_live_bookings set completed_at = now() where id = c.booking_id and slot = c.slot and completed_at is null;
        insert into private.manager_engagement_milestones (lead_id, level) values (c.lead_id, 8) on conflict do nothing;
      elsif c.talked then update public.ws_bookings set first_connected_at = coalesce(first_connected_at, now()) where id = c.booking_id and starts_at = c.slot; end if;
    end if;
  end if;
  return jsonb_build_object('ask', ask, 'name', c.name, 'phone', c.phone, 'slot', c.slot, 'who', c.who, 'sent', c.moved_at is not null, 'on', private.call_on(c) or c.talked is true,
    'answer', case when ask = 'take' then c.can_take else c.talked end);
end $$;
revoke all on function private.call_watch_sync(), private.call_on(private.call_checks), private.call_happened(private.call_checks), private.call_can_text(private.call_checks), private.call_can_email(private.call_checks),
  public.call_watch_claim(), public.call_watch_result(uuid, text, jsonb), public.call_watch_token(uuid), public.call_watch_answer(text, text) from public, anon, authenticated;
grant execute on function public.call_watch_claim(), public.call_watch_result(uuid, text, jsonb), public.call_watch_token(uuid), public.call_watch_answer(text, text) to service_role;

do $do$
declare d text; o text;
begin
  -- The booking page kept saying "Booking confirmed" after a missed call, so nobody could pick a new time.
  d := pg_get_functiondef('public.doug_booking_guest'::regproc); o := d;
  d := replace(d, 'select * into booking from private.doug_live_bookings where lead_id = target;', 'select * into booking from private.doug_live_bookings where lead_id = target
    and (completed_at is not null or (slot >= now() - interval ''1 hour'' and not private.call_closed(id, slot)));');
  d := replace(d, 'values (target, p_slot, p_method)
    on conflict do nothing returning * into booking;', 'values (target, p_slot, p_method)
    on conflict (lead_id) do update set slot = excluded.slot, method = excluded.method, booked_at = now() where private.doug_live_bookings.completed_at is null returning * into booking;');
  d := replace(d, 'values (target, ''lead_confirmation''), (target, ''owner_confirmation'') on conflict do nothing;', 'values (target, ''lead_confirmation''), (target, ''owner_confirmation'')
    on conflict (lead_id, kind) do update set status = ''queued'', queued_at = now(), processed_at = null;');
  if position('call_closed' in d) = 0 or position('excluded.slot' in d) = 0 or position('''queued'', queued_at' in d) = 0 then raise exception 'booking page changed, stop'; end if;
  execute d;
  d := pg_get_functiondef('public.doug_ready_calendar'::regproc); o := d;
  d := replace(d, 'booking.slot < now() - interval ''1 hour'')', '(booking.slot < now() - interval ''1 hour'' or private.call_closed(booking.id, booking.slot)))');
  d := replace(d, 'or booking.slot >= now() - interval ''1 hour'')', 'or (booking.slot >= now() - interval ''1 hour'' and not private.call_closed(booking.id, booking.slot)))');
  if (length(d) - length(replace(d, 'call_closed', ''))) / 11 <> 2 then raise exception 'calendar changed, stop'; end if;
  execute d;
  d := pg_get_functiondef('public.doug_booking_reminder_claim'::regproc); o := d;
  d := replace(d, 'where b.completed_at is null and b.slot between', 'where b.completed_at is null and not private.call_closed(b.id, b.slot) and b.slot between');
  if d = o then raise exception 'reminders changed, stop'; end if;
  execute d;
end $do$;
