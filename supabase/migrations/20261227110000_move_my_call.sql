-- "Can't talk, call me tomorrow same time." A person can move their call by answering an email or a text, and the calendar moves by itself.
create table private.call_replies (
  id uuid primary key default gen_random_uuid(), source text not null check (source in ('email', 'text')), inbound text not null unique,
  lead_id uuid not null references public.prephub_leads(id) on delete cascade, check_id uuid not null references private.call_checks(id) on delete cascade,
  thread_id text, subject text, email text, body text not null, said_at timestamptz not null, created_at timestamptz not null default now(),
  claimed_at timestamptz, tries int not null default 0, alerted_at timestamptz, new_slot timestamptz, outcome text, reply text, note text, finished_at timestamptz);
alter table private.call_replies enable row level security;
revoke all on private.call_replies from public, anon, authenticated;

-- The call they are talking about: the next one, or the one they just missed.
create function private.call_for(p_lead uuid) returns uuid language sql stable security definer set search_path to '' as $$
  select c.id from private.call_checks c where c.lead_id = p_lead and c.slot > now() - interval '24 hours' and private.call_on(c) and not private.call_happened(c)
  order by (c.slot > now() - interval '1 hour') desc, case when c.slot > now() - interval '1 hour' then c.slot end, c.slot desc limit 1;
$$;
create function private.call_reply_email() returns trigger language plpgsql security definer set search_path to '' as $$
declare m jsonb; who uuid; c uuid;
begin
  if new.box <> 'dpa' or not new.needs_reply then return new; end if;
  begin
    select x into m from jsonb_array_elements(new.messages) x order by x->>'at' desc limit 1;
    if coalesce((m->>'mine')::boolean, false) or (m->>'at')::timestamptz < now() - interval '2 hours' then return new; end if;
    select k.lead_id into who from private.call_checks k where k.email = lower(m->>'email') and private.call_for(k.lead_id) is not null order by k.slot desc limit 1;
    if who is null then return new; end if;
    c := private.call_for(who);
    insert into private.call_replies (source, inbound, lead_id, check_id, thread_id, subject, email, body, said_at)
      values ('email', m->>'mid', who, c, new.id, new.subject, lower(m->>'email'), left(coalesce(m->>'body', ''), 4000), (m->>'at')::timestamptz) on conflict do nothing;
  exception when others then null; -- This can never get in the way of an email being saved.
  end;
  return new;
end $$;
create trigger call_reply_email after insert or update of messages on private.mail_threads for each row execute function private.call_reply_email();

create function private.call_reply_text() returns trigger language plpgsql security definer set search_path to '' as $$
declare c uuid;
begin
  if new.channel <> 'sms' or new.direction <> 'inbound' or new.template_key is distinct from 'prephub_sms_reply' or new.metadata->>'keyword' is distinct from 'MESSAGE' then return new; end if;
  if new.summary !~* '(resch?ed|\mmove\M|later|tomorrow|tonight|another|different|change|can.?t|cannot|busy|work|good time|bad time|missed|appointment|\mcall\M|push|postpone|mon|tues|wednes|thurs|fri|satur|sunday|[0-9] ?(am|pm|a\.m|p\.m)|[0-9]:[0-9]|ma.ana|cita)' then return new; end if;
  begin
    c := private.call_for(new.lead_id);
    if c is not null then insert into private.call_replies (source, inbound, lead_id, check_id, body, said_at) values ('text', new.id::text, new.lead_id, c, left(new.summary, 1000), new.occurred_at) on conflict do nothing; end if;
  exception when others then null;
  end;
  return new;
end $$;
-- Runs before Daisy's own trigger, so she knows this one is being looked at.
create trigger call_reply_text after insert on public.lead_communications for each row execute function private.call_reply_text();

create function public.call_reply_claim() returns jsonb language sql security definer set search_path to '' as $$
  with mine as (update private.call_replies set claimed_at = now(), tries = tries + 1
    where outcome is null and tries < 3 and (claimed_at is null or claimed_at < now() - interval '2 minutes') and created_at > now() - interval '3 hours' returning *)
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'tries', r.tries, 'source', r.source, 'body', r.body, 'said_at', r.said_at, 'mid', r.inbound, 'subject', r.subject, 'email', coalesce(r.email, c.email), 'lead_id', r.lead_id,
    'name', c.name, 'phone', c.phone, 'who', c.who, 'owner', c.owner, 'taker', c.taker_phone, 'slot', c.slot, 'done', r.new_slot,
    'limit', (select count(*) from private.call_replies x where x.lead_id = r.lead_id and x.reply is not null and x.created_at > now() - interval '24 hours') >= 5)), '[]')
  from mine r join private.call_checks c on c.id = r.check_id;
$$;

-- Anything that could not be handled after three tries goes to Doug's phone, once.
create function public.call_reply_stuck() returns jsonb language sql security definer set search_path to '' as $$
  with bad as (update private.call_replies set alerted_at = now() where alerted_at is null and created_at > now() - interval '1 day'
    and (outcome in ('error', 'limit') or outcome is null and created_at < now() - interval '8 minutes') returning *)
  select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'body', b.body, 'name', c.name, 'phone', c.phone, 'who', c.who, 'slot', c.slot, 'moved_to', b.new_slot)), '[]')
  from bad b join private.call_checks c on c.id = b.check_id;
$$;

-- Moves one call to a day and time in Eastern, only when that time is really open.
create function public.call_move(p_id uuid, p_day text, p_time text) returns jsonb language plpgsql security definer set search_path to '' as $$
declare r private.call_replies; c private.call_checks; s timestamptz; loc timestamp; ws uuid; ok boolean;
begin
  select * into r from private.call_replies where id = p_id and claimed_at is not null and outcome is null for update;
  if r.id is null then return '{"moved":false}'; end if;
  select * into c from private.call_checks where id = r.check_id;
  if not private.call_on(c) then return '{"moved":false,"gone":true}'; end if;
  begin loc := (p_day || ' ' || p_time)::timestamp; exception when others then return '{"moved":false}'; end;
  s := loc at time zone 'America/New_York';
  if s = c.slot then return jsonb_build_object('moved', true, 'same', true, 'slot', s); end if;
  if s < now() + interval '15 minutes' or s > now() + interval '30 days' or extract(minute from loc)::int % 15 <> 0 or loc::time < '09:00' or loc::time + make_interval(mins => c.minutes) > '19:00' then return jsonb_build_object('moved', false, 'slot', s); end if;
  begin
    if c.owner then ok := exists (select from private.doug_open_times() t(slot) where t.slot = s);
    else
      select workspace_id into ws from public.ws_bookings where id = c.booking_id;
      ok := not coalesce((select blocked from public.ws_booking_settings where workspace_id = ws), '[]'::jsonb) ? loc::date::text
        and not exists (select from public.ws_bookings b where b.workspace_id = ws and b.id <> c.booking_id and b.status in ('booked', 'confirmed') and b.starts_at < s + make_interval(mins => c.minutes) and b.ends_at > s);
    end if;
    if not ok then return jsonb_build_object('moved', false, 'taken', true, 'slot', s); end if;
    if c.source = 'ready' then update private.doug_live_bookings set slot = s, booked_at = now() where id = c.booking_id and slot = c.slot and completed_at is null;
    else
      update public.ws_bookings set starts_at = s, ends_at = s + make_interval(mins => c.minutes) where id = c.booking_id and starts_at = c.slot;
      update public.ws_callbacks set at = s, alerted_at = null, alert_status = null where lead_id = (select lead_id from public.ws_bookings where id = c.booking_id) and at = c.slot and done_at is null and canceled_at is null;
      delete from public.ws_booking_reminders where booking_id = c.booking_id;
    end if;
  exception when unique_violation then return jsonb_build_object('moved', false, 'taken', true, 'slot', s);
  end;
  update private.call_replies set new_slot = s where id = p_id;
  perform private.call_watch_sync();
  return jsonb_build_object('moved', true, 'slot', s);
end $$;

-- p_outcome: moved, asked (they need to pick a time), other (not about moving a call), limit, error.
create function public.call_reply_finish(p_id uuid, p_outcome text, p_text text, p_note text) returns text language plpgsql security definer set search_path to '' as $$
declare r private.call_replies; ph text; job text; how text := 'none';
begin
  update private.call_replies set outcome = p_outcome, reply = nullif(p_text, ''), note = left(p_note, 300), finished_at = now() where id = p_id and outcome is null returning * into r;
  if r.id is null then return 'closed'; end if;
  if p_outcome in ('moved', 'asked') then
    if r.source = 'email' then update private.mail_threads set handled_at = now() where id = r.thread_id; how := 'email';
    else
      select private.prephub_e164(phone) into ph from public.prephub_leads where id = r.lead_id;
      if private.prephub_sms_can_send(r.lead_id, ph) then
        insert into private.prephub_sms_queue (lead_id, phone, event_key, kind, due_at, expires_at, context) values (r.lead_id, ph, 'call-move:' || r.id, 'manual', now(), now() + interval '12 hours', jsonb_build_object('body', p_text)) on conflict do nothing;
        update private.prephub_sms_threads set pending_since = null where lead_id = r.lead_id and last_inbound_at <= r.said_at + interval '5 seconds';
        select command into job from cron.job where jobname = 'prephub-sms-minute' and active;
        if job is not null then begin execute job; exception when others then null; end; end if;
        how := 'text';
      end if;
    end if;
  elsif r.source = 'text' then
    -- Not about the calendar after all: Daisy answers it like any other text.
    update private.daisy_text_turns set claimed_at = null, outcome = null, finished_at = null, created_at = now() where inbound_id::text = r.inbound and outcome = 'call_desk';
    if found then perform net.http_post(url := 'https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/daisy-texts', body := jsonb_build_object('turn', (select id from private.daisy_text_turns where inbound_id::text = r.inbound)), headers := '{"content-type":"application/json"}'::jsonb); end if;
  end if;
  return how;
end $$;
revoke all on function private.call_for(uuid), private.call_reply_email(), private.call_reply_text(), public.call_reply_claim(), public.call_reply_stuck(), public.call_move(uuid, text, text), public.call_reply_finish(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.call_reply_claim(), public.call_reply_stuck(), public.call_move(uuid, text, text), public.call_reply_finish(uuid, text, text, text) to service_role;

do $do$
declare d text; o text;
begin
  -- Daisy leaves a text alone while the calendar is being looked at. She gets it back if it was about something else.
  d := pg_get_functiondef('public.daisy_text_turn_start'::regproc); o := d;
  d := replace(d, $a$  if exists (select 1 from private.daisy_text_turns n where n.lead_id = t.lead_id and n.created_at > t.created_at) then$a$, $b$  if exists (select 1 from private.call_replies r where r.inbound = t.inbound_id::text and (r.outcome is null or r.outcome in ('moved','asked'))) then
    update private.daisy_text_turns set outcome = 'call_desk', finished_at = now() where id = p_id; return '{"go":false}'; end if;
  if exists (select 1 from private.daisy_text_turns n where n.lead_id = t.lead_id and n.created_at > t.created_at) then$b$);
  if d = o then raise exception 'Daisy changed, stop'; end if;
  execute d;
end $do$;
