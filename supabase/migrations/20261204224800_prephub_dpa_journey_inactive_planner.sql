-- The release timestamp is set only after the email and SMS dispatch guards are
-- deployed. This migration creates no scheduled work and sends nothing.
create table private.prephub_dpa_journey_release (
  singleton boolean primary key default true check (singleton),
  released_at timestamptz not null default now()
);
alter table private.prephub_dpa_journey_release enable row level security;
revoke all on table private.prephub_dpa_journey_release from public, anon, authenticated;

create function private.prephub_dpa_journey_enrolled(p_lead uuid)
returns boolean language sql stable set search_path='' as $$
  select exists (
    select from private.prephub_dpa_journey_release r
    join public.prephub_autopilot_snapshot l on l.id=p_lead and l.dpa_entered_at>=r.released_at
    where r.singleton and l.nurture_track='dpa' and l.current_readiness_score>=100
      and l.archived_at is null and l.deleted_at is null and l.purging_at is null
  );
$$;
revoke all on function private.prephub_dpa_journey_enrolled(uuid) from public, anon, authenticated;

create function public.prephub_dpa_journey_in_scope(p_lead uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select private.prephub_dpa_journey_enrolled(p_lead);
$$;
revoke all on function public.prephub_dpa_journey_in_scope(uuid) from public, anon, authenticated;
grant execute on function public.prephub_dpa_journey_in_scope(uuid) to service_role;

-- This one source drives planning and send-time validation. Opening the player
-- without actual playback does not qualify for a watched message.
create view private.prephub_dpa_journey_state with (security_invoker=true) as
select l.id as lead_id, l.first_name, l.email, private.prephub_e164(l.phone) as phone,
  webinar.id as workshop_id, l.dpa_entered_at as ready_at,
  coalesce(watch.seconds,0) as watched_seconds,
  case when duration.seconds>0 then
    least(100::numeric,round(coalesce(watch.seconds,0)::numeric*100/duration.seconds,2))
  end as watched_percent,
  opened.at as application_opened_at, app.submitted_at,
  public.prephub_audit_consent_email_allowed(l.id) as email_allowed,
  exists(select from public.lead_communications c where c.lead_id=l.id and c.direction='outbound'
    and c.channel='email' and c.template_key in ('prephub_intake_dpa_welcome','prephub_autopilot_dpa-welcome')
    and c.provider_message_id is not null and c.status in ('sent','delivered','opened','clicked')) as ready_email_already_sent,
  sms_release.activated_at is not null and sms_release.activated_at<=now()
    and private.prephub_sms_can_send(l.id,private.prephub_e164(l.phone)) as sms_allowed
from private.prephub_dpa_journey_release release_state
join public.prephub_autopilot_snapshot l on l.dpa_entered_at>=release_state.released_at
join public.prephub_autopilot_settings settings on settings.id and settings.enabled
  and settings.production_released and not settings.paused
  and (settings.pilot_lead_id is null or settings.pilot_lead_id=l.id)
left join public.webinars webinar on webinar.id=settings.dpa_webinar and webinar.status='active'
  and webinar.settings->>'playback'='instant' and (webinar.video_path is not null or webinar.video_url is not null)
left join private.prephub_sms_release sms_release on sms_release.singleton
left join public.prephub_applications app on app.lead_id=l.id
cross join lateral (select coalesce(nullif(webinar.duration_seconds,0),webinar.duration_minutes*60) as seconds) duration
left join lateral (
  select max(w.watched_seconds) as seconds
  from public.webinar_watch_sessions w
  where w.lead_id=l.id and w.webinar_id=webinar.id and w.started_at>=l.dpa_entered_at
) watch on true
left join lateral (
  select min(open_evidence.at) as at from (
    select r.clicked_at as at from private.prephub_application_referrals r where r.lead_id=l.id
    union all select s.created_at from public.prephub_application_starts s where s.lead_id=l.id
    union all select a.started_at from public.prephub_application_access a where a.lead_id=l.id
    union all select a.occurred_at from public.prephub_application_audit a
      where a.lead_id=l.id and a.event='created'
  ) open_evidence where open_evidence.at>=l.dpa_entered_at
) opened on true
where release_state.singleton and l.current_readiness_score>=100 and l.nurture_track='dpa'
  and l.archived_at is null and l.deleted_at is null and l.purging_at is null
  and l.stop_reason is null and not coalesce(l.call_paused,false)
  and l.assessment#>>'{manychat,is_test}' is distinct from 'true'
  and not exists(select from private.prephub_sms_threads t where t.lead_id=l.id and t.pending_since is not null)
  and not exists(select from public.lead_communications inbound
    where inbound.lead_id=l.id and inbound.direction='inbound' and inbound.channel='email'
      and inbound.occurred_at>=l.dpa_entered_at);
revoke all on table private.prephub_dpa_journey_state from public, anon, authenticated;

create view private.prephub_dpa_journey_steps with (security_invoker=true) as
select s.*, steps.step, steps.due_at, steps.priority
from private.prephub_dpa_journey_state s
cross join lateral (
  select 'ready'::text as step, s.ready_at as due_at, 10 as priority
  where s.workshop_id is not null and s.submitted_at is null and s.application_opened_at is null and s.watched_seconds=0
  union all
  select 'workshop_watched', s.ready_at, 20
  where s.submitted_at is null and s.application_opened_at is null and s.watched_seconds>0
  union all
  select 'workshop_unwatched_24h', s.ready_at+interval '24 hours', 30
  where s.workshop_id is not null and s.submitted_at is null and s.application_opened_at is null and s.watched_seconds=0
  union all
  select 'application_open_2d', s.application_opened_at+interval '2 days', 40
  where s.submitted_at is null and s.application_opened_at is not null
    and now()<s.application_opened_at+interval '5 days'
  union all
  select 'application_open_5d', s.application_opened_at+interval '5 days', 50
  where s.submitted_at is null and s.application_opened_at is not null
  union all
  select 'application_submitted', s.submitted_at, 60
  where s.submitted_at>=s.ready_at
) steps;
revoke all on table private.prephub_dpa_journey_steps from public, anon, authenticated;

create function private.prephub_dpa_journey_event_key(p_lead uuid,p_step text)
returns text language sql immutable strict set search_path='' as $$
  select 'dpa-journey:'||p_step||':'||p_lead::text;
$$;
revoke all on function private.prephub_dpa_journey_event_key(uuid,text) from public, anon, authenticated;

-- A claimed row must still match a currently applicable milestone. A temporary
-- SMS cadence hold is distinct from canceled consent, progression, or a reply.
-- The normal SMS worker still applies quiet hours and the shared touch cap.
create function public.prephub_dpa_journey_job(
  p_lead uuid, p_step text, p_channel text, p_sms_job uuid default null
) returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object(
    'eligible',true,'step',s.step,'lead_id',s.lead_id,'first_name',s.first_name,
    'workshop_id',s.workshop_id,'watched_percent',s.watched_percent,
    'hold_until', case when p_channel='sms'
      and not public.prephub_audit_sms_spacing(s.lead_id,s.phone,p_sms_job)
      then now()+interval '1 hour' end)
  from private.prephub_dpa_journey_steps s
  where s.step=p_step and s.due_at<=now()
    and (
      p_channel='email' and p_sms_job is null and s.lead_id=p_lead and s.email_allowed
      and (s.step<>'ready' or not s.ready_email_already_sent)
      and exists(select from public.prephub_audit_outbox o where o.lead_id=s.lead_id
        and o.channel='email' and o.status='sending'
        and o.event_key=private.prephub_dpa_journey_event_key(s.lead_id,s.step))
      or p_channel='sms' and (p_lead is null or s.lead_id=p_lead) and s.sms_allowed
      and exists(select from private.prephub_sms_queue q where q.id=p_sms_job and q.lead_id=s.lead_id
        and q.phone=s.phone and q.status='working' and q.expires_at>now() and q.kind='manual'
        and q.context->'audit_guard'='true'::jsonb and q.context->'dpa_journey'='true'::jsonb
        and q.event_key=private.prephub_dpa_journey_event_key(s.lead_id,s.step))
    );
$$;
revoke all on function public.prephub_dpa_journey_job(uuid,text,text,uuid) from public, anon, authenticated;
grant execute on function public.prephub_dpa_journey_job(uuid,text,text,uuid) to service_role;

-- Reserve only bounded batches of planner work. The already deployed sender
-- claims the ordinary outbox rows and owns final release, pacing and routing.
create function public.prephub_plan_dpa_journey(p_lead uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare email_added integer; sms_added integer;
begin
  if not pg_try_advisory_xact_lock(59212004) then return '{"busy":true}'::jsonb; end if;
  if exists(select from public.prephub_autopilot_settings where id and enabled and production_released and not paused) then
    update public.prephub_audit_outbox o set status='blocked',detail='DPA milestone is no longer applicable'
    where o.status='pending' and o.channel='email' and o.event_key like 'dpa-journey:%'
      and (p_lead is null or o.lead_id=p_lead)
      and private.prephub_dpa_journey_enrolled(o.lead_id)
      and not exists(select from private.prephub_dpa_journey_steps s where s.lead_id=o.lead_id
        and o.event_key=private.prephub_dpa_journey_event_key(s.lead_id,s.step));
    update private.prephub_sms_queue q set status='canceled',detail='DPA milestone is no longer applicable'
    where q.status='queued' and q.context->'dpa_journey'='true'::jsonb
      and (p_lead is null or q.lead_id=p_lead)
      and private.prephub_dpa_journey_enrolled(q.lead_id)
      and not exists(select from private.prephub_dpa_journey_steps s where s.lead_id=q.lead_id
        and q.event_key=private.prephub_dpa_journey_event_key(s.lead_id,s.step));
  end if;
  with candidates as materialized (
    select s.*, private.prephub_dpa_journey_event_key(s.lead_id,s.step) as event_key
    from private.prephub_dpa_journey_steps s
    where p_lead is null or s.lead_id=p_lead
  ), email_jobs as (
    insert into public.prephub_audit_outbox(event_key,lead_id,channel,purpose,subject,content,available_at)
    select e.event_key,e.lead_id,'email','next_step','',e.step,e.due_at
    from (
      select distinct on (c.lead_id) c.* from candidates c where c.email_allowed
        and (c.step<>'ready' or not c.ready_email_already_sent)
        and not exists(select from public.prephub_audit_outbox o where o.event_key=c.event_key and o.channel='email')
      order by c.lead_id,c.priority
    ) e order by e.due_at,e.lead_id limit 100
    on conflict(event_key,channel) do nothing returning id
  ), sms_candidates as (
    select distinct on (c.phone) c.*,
      greatest(c.due_at, coalesce(touch.held_at+interval '24 hours',c.due_at),
        coalesce(latest.sent_at+interval '24 hours',c.due_at)) as next_at
    from candidates c
    left join private.prephub_engagement_touch touch on touch.lead_id=c.lead_id
    left join lateral (
      select max(l.occurred_at) as sent_at from public.lead_communications l
      where l.lead_id=c.lead_id and l.direction='outbound' and l.channel in ('email','sms','call')
        and l.provider_message_id is not null and l.template_key not like '%owner_forward%'
        and l.occurred_at>now()-interval '24 hours'
    ) latest on true
    where c.sms_allowed and c.phone is not null and c.due_at<=now()
      and (not c.email_allowed or c.step='ready' and c.ready_email_already_sent or exists(select from public.prephub_audit_outbox e
        where e.event_key=c.event_key and e.channel='email' and e.status='sent'))
      and not exists(select from private.prephub_sms_queue q where q.event_key=c.event_key
        or q.phone=c.phone and q.context->'dpa_journey'='true'::jsonb and q.status in ('queued','working'))
      and public.prephub_audit_sms_spacing(c.lead_id,c.phone)
    order by c.phone,c.due_at,c.priority,c.lead_id
  ), sms_jobs as (
    insert into private.prephub_sms_queue(lead_id,phone,event_key,kind,due_at,expires_at,context)
    select c.lead_id,c.phone,c.event_key,'manual',c.next_at,c.next_at+interval '7 days',
      jsonb_build_object('audit_guard',true,'dpa_journey',true,'step',c.step,'lead_id',c.lead_id)
    from sms_candidates c order by c.next_at,c.lead_id limit 100
    on conflict(event_key) do nothing returning id
  )
  select (select count(*) from email_jobs),(select count(*) from sms_jobs) into email_added,sms_added;
  return jsonb_build_object('email_queued',email_added,'sms_queued',sms_added);
end;
$$;
revoke all on function public.prephub_plan_dpa_journey(uuid) from public, anon, authenticated;
grant execute on function public.prephub_plan_dpa_journey(uuid) to service_role;
