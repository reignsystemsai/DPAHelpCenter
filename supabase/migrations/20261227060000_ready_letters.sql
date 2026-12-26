-- 100% ready people: letters from Doug that follow what they really do, and a reply always reaches him.
-- One row per booked call: can it be taken, did it happen, and was the client offered a new time.
create table private.call_checks (
  id uuid primary key default gen_random_uuid(), token text not null unique default encode(extensions.gen_random_bytes(24), 'hex'),
  source text not null check (source in ('ready', 'team')), booking_id uuid not null, slot timestamptz not null, lead_id uuid references public.prephub_leads(id) on delete cascade,
  who text not null, taker_phone text, owner boolean not null, minutes integer not null, name text, phone text, email text,
  can_take boolean, can_take_at timestamptz, talked boolean, talked_at timestamptz,
  asked_take_at timestamptz, client_mail_at timestamptz, asked_talk_at timestamptz, moved_at timestamptz, log jsonb not null default '{}', created_at timestamptz not null default now(),
  unique (booking_id, slot));
alter table private.call_checks enable row level security;
revoke all on private.call_checks from public, anon, authenticated;
-- This time is over: Doug said he can't take it, or the call never happened. The client may pick another.
create function private.call_closed(p_booking uuid, p_slot timestamptz) returns boolean language sql stable security definer set search_path to '' as $$
  select exists (select from private.call_checks c where c.booking_id = p_booking and c.slot = p_slot and (c.can_take = false or c.talked = false or c.moved_at is not null) and c.talked is distinct from true);
$$;
revoke all on function private.call_closed(uuid, timestamptz) from public, anon, authenticated;

create or replace view private.prephub_dpa_journey_state as
 select l.id as lead_id, l.first_name, l.email, private.prephub_e164(l.phone) as phone, webinar.id as workshop_id, l.dpa_entered_at as ready_at,
    coalesce(watch.seconds, 0) as watched_seconds,
    case when duration.seconds > 0 then least(100::numeric, round(coalesce(watch.seconds, 0)::numeric * 100::numeric / duration.seconds::numeric, 2)) else null::numeric end as watched_percent,
    opened.at as application_opened_at, app.submitted_at,
    public.prephub_audit_consent_email_allowed(l.id) as email_allowed,
    exists (select from public.lead_communications c where c.lead_id = l.id and c.direction = 'outbound' and c.channel = 'email'
      and c.template_key = any (array['prephub_intake_dpa_welcome','prephub_autopilot_dpa-welcome']) and c.provider_message_id is not null
      and c.status = any (array['sent','delivered','opened','clicked'])) as ready_email_already_sent,
    sms_release.activated_at is not null and sms_release.activated_at <= now() and private.prephub_sms_can_send(l.id, private.prephub_e164(l.phone)) as sms_allowed,
    call.slot as call_at,
    greatest(l.dpa_entered_at, call.slot, talk.at, answer.at) as quiet_from
   from private.prephub_dpa_journey_release release_state
     join public.prephub_autopilot_snapshot l on l.dpa_entered_at >= release_state.released_at
     join public.prephub_autopilot_settings settings on settings.id and settings.enabled and settings.production_released and not settings.paused and (settings.pilot_lead_id is null or settings.pilot_lead_id = l.id)
     left join public.webinars webinar on webinar.id = settings.dpa_webinar and webinar.status = 'active' and (webinar.settings ->> 'playback') = 'instant' and (webinar.video_path is not null or webinar.video_url is not null)
     left join private.prephub_sms_release sms_release on sms_release.singleton
     left join public.prephub_applications app on app.lead_id = l.id
     left join private.doug_live_bookings call on call.lead_id = l.id and not (call.slot > now() and private.call_closed(call.id, call.slot))
     cross join lateral (select coalesce(nullif(webinar.duration_seconds, 0), webinar.duration_minutes * 60) as seconds) duration
     left join lateral (select max(w.watched_seconds) as seconds from public.webinar_watch_sessions w
          where w.lead_id = l.id and w.webinar_id = webinar.id and w.started_at >= l.dpa_entered_at) watch on true
     left join lateral (select max(m.occurred_at) as at from public.lead_communications m
          where m.lead_id = l.id and m.direction = 'inbound' and m.occurred_at >= l.dpa_entered_at) talk on true
     left join lateral (select max(q.attempted_at) as at from private.prephub_sms_queue q
          where q.lead_id = l.id and q.status = 'sent' and q.event_key like 'manager-reply:%') answer on true
     left join lateral (select min(e.at) as at from (
          select r.clicked_at as at from private.prephub_application_referrals r where r.lead_id = l.id
          union all select s.created_at from public.prephub_application_starts s where s.lead_id = l.id
          union all select a.started_at from public.prephub_application_access a where a.lead_id = l.id
          union all select a.occurred_at from public.prephub_application_audit a where a.lead_id = l.id and a.event = 'created') e
          where e.at >= l.dpa_entered_at) opened on true
  where release_state.singleton and l.current_readiness_score >= 100 and l.nurture_track = 'dpa' and l.archived_at is null and l.deleted_at is null and l.purging_at is null
    and l.stop_reason is null and not coalesce(l.call_paused, false) and (l.assessment #>> '{manychat,is_test}') is distinct from 'true'
    and (app.submitted_at >= l.dpa_entered_at
      or not exists (select from private.prephub_sms_threads t where t.lead_id = l.id and t.pending_since is not null)
        -- An email back means Doug has the conversation. The letters stay out of it for 30 days, not forever.
        and not exists (select from public.lead_communications inbound where inbound.lead_id = l.id and inbound.direction = 'inbound' and inbound.channel = 'email'
          and inbound.occurred_at >= greatest(l.dpa_entered_at, now() - interval '30 days')));

-- Each step has its own few days. Nobody gets an old one late, and nothing goes out while a call with Doug is coming up.
create or replace view private.prephub_dpa_journey_steps as
 select s.lead_id, s.first_name, s.email, s.phone, s.workshop_id, s.ready_at, s.watched_seconds, s.watched_percent, s.application_opened_at, s.submitted_at,
    s.email_allowed, s.ready_email_already_sent, s.sms_allowed, steps.step, steps.due_at, steps.priority
   from private.prephub_dpa_journey_state s
     cross join lateral (select greatest(s.application_opened_at, s.quiet_from) as open_from,
        s.submitted_at is null and s.application_opened_at is null and (s.call_at is null or s.call_at < now() - interval '1 hour') as not_started,
        s.submitted_at is null and s.application_opened_at is not null and (s.call_at is null or s.call_at < now() - interval '1 hour') as started,
        private.prephub_credit_completed_at_handoff(s.lead_id, s.ready_at) as from_credit) p
     cross join lateral (
        select 'ready'::text as step, s.ready_at as due_at, 10 as priority
          where p.not_started and s.call_at is null and now() < s.ready_at + interval '3 days'
            and case when p.from_credit then private.prephub_credit_application_pending(s.lead_id) else s.workshop_id is not null and s.watched_seconds = 0 end
        union all select 'workshop_watched', s.ready_at, 20
          where p.not_started and s.watched_seconds > 0 and not p.from_credit and now() < s.quiet_from + interval '4 days'
        union all select 'workshop_unwatched_24h', s.ready_at + interval '24 hours', 30
          where p.not_started and s.call_at is null and s.workshop_id is not null and s.watched_seconds = 0 and not p.from_credit and now() < s.quiet_from + interval '4 days'
        union all select w.step, s.quiet_from + make_interval(days => w.from_day), 40
          from (values ('application_start_4d', 4, 10), ('application_start_10d', 10, 21), ('application_start_21d', 21, 30)) w(step, from_day, to_day)
          where p.not_started and now() < s.quiet_from + make_interval(days => w.to_day)
        union all select w.step, p.open_from + make_interval(days => w.from_day), 50
          from (values ('application_open_2d', 2, 5), ('application_open_5d', 5, 10), ('application_open_10d', 10, 21), ('application_open_21d', 21, 30)) w(step, from_day, to_day)
          where p.started and now() < p.open_from + make_interval(days => w.to_day)
        union all select 'check_in_' || to_char(m.due at time zone 'America/New_York', 'YYYY_MM'), m.due, 60
          from (select b.start + make_interval(days => 30 * greatest(1, floor(extract(epoch from now() - b.start) / 2592000)::int)) as due
            from (select case when p.started then p.open_from else s.quiet_from end as start) b) m
          where (p.started or p.not_started) and now() < m.due + interval '10 days'
        union all select 'application_submitted', s.submitted_at, 70 where s.submitted_at >= s.ready_at and now() < s.submitted_at + interval '3 days') steps;

-- Which steps also go out as a text. The rest are email only.
create or replace function private.prephub_dpa_journey_has_text(p_step text) returns boolean language sql immutable set search_path to '' as $$
  select p_step in ('ready','application_start_4d','application_start_10d','application_open_2d','application_open_5d','application_open_10d','application_submitted') or p_step like 'check_in_%';
$$;
revoke all on function private.prephub_dpa_journey_has_text(text) from public, anon, authenticated;

do $do$
declare d text; o text;
begin
  d := pg_get_functiondef('public.prephub_plan_dpa_journey'::regproc); o := d;
  d := replace(d, 'case when c.owner_cohort then c.due_at else greatest(', 'case when c.owner_cohort or c.step in (''ready'',''application_submitted'') then c.due_at else greatest(');
  d := replace(d, 'where c.sms_allowed and c.phone is not null and c.due_at<=now()', 'where c.sms_allowed and c.phone is not null and c.due_at<=now() and private.prephub_dpa_journey_has_text(c.step)');
  -- Queued only when it is time, so an answer or a call moves it. Between 9 and 6 Eastern, the hours Doug would write.
  d := replace(d, 'select distinct on (c.lead_id) c.* from candidates c where c.email_allowed', 'select distinct on (c.lead_id) c.* from candidates c where c.email_allowed and c.due_at<=now()
        and (c.step in (''ready'',''application_submitted'') or extract(hour from now() at time zone ''America/New_York'') between 9 and 17)');
  if position('America/New_York' in d) = 0 or position('or c.step in (' in d) = 0 or position('prephub_dpa_journey_has_text' in d) = 0 then raise exception 'planner changed, stop'; end if;
  execute d;

  -- The old "You reached 100% readiness" texts are replaced by these letters.
  d := pg_get_functiondef('private.prephub_skip_legacy_dpa_sms'::regproc); o := d;
  d := replace(d, 'if new.kind in (''ready'',''dpa_start'',''dpa_resume'') and', 'if (new.kind in (''ready'',''dpa_start'',''dpa_resume'') or new.event_key like ''next-step:%'') and');
  if d = o then raise exception 'legacy filter changed, stop'; end if;
  execute d;
end $do$;

-- Doug was only told about a reply from a 100% ready person when they asked for him by name. Now he is told every time.
drop trigger prephub_filter_passive_journey_sms_forward on private.prephub_sms_queue;
drop function private.prephub_filter_passive_journey_sms_forward();
create or replace function private.prephub_filter_passive_journey_alert() returns trigger language plpgsql set search_path to '' as $$
begin
  if new.channel in ('email','sms') and new.purpose = 'ready' and coalesce(new.status,'pending') = 'pending' and new.lead_id is not null
    and public.prephub_dpa_journey_in_scope(new.lead_id) and not private.prephub_report_cohort(new.lead_id)
    and (new.event_key like 'ready:%' or new.event_key like 'webinar-75:%' or new.event_key like 'application-click:%') then return null; end if;
  return new;
end $$;

-- Answering somebody from the Manager is an answer. They leave "Needs reply" and their count starts over from that day.
do $do$
declare d text; o text;
begin
  d := pg_get_functiondef('public.prephub_sms_manager_reply'::regproc); o := d;
  d := replace(d, 'on conflict(event_key) do nothing;', 'on conflict(event_key) do nothing;
 update private.prephub_sms_threads set pending_since=null where lead_id=p_lead;');
  if d = o then raise exception 'reply function changed, stop'; end if;
  execute d;
end $do$;
update private.prephub_sms_threads t set pending_since = null where t.pending_since is not null
  and exists (select from private.prephub_sms_queue q where q.lead_id = t.lead_id and q.event_key like 'manager-reply:%' and q.status = 'sent' and q.attempted_at > t.last_inbound_at);

-- Anything the old planner lined up ahead of time is dropped. Whatever still fits is lined up again on its day.
delete from public.prephub_audit_outbox where channel = 'email' and status = 'pending' and event_key like 'dpa-journey:%' and available_at > now();
