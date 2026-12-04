create or replace view private.prephub_dpa_journey_state with (security_invoker=true) as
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
  and (app.submitted_at>=l.dpa_entered_at or (not exists(select from private.prephub_sms_threads t where t.lead_id=l.id and t.pending_since is not null)
  and not exists(select from public.lead_communications inbound
    where inbound.lead_id=l.id and inbound.direction='inbound' and inbound.channel='email'
      and inbound.occurred_at>=l.dpa_entered_at)));