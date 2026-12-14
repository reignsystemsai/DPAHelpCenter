create function public.manager_nurture_track_status()
returns jsonb language sql stable security definer set search_path='' as $$
  with settings as (
    select s.enabled and s.production_released and not s.paused as autopilot,
      s.calls_released, s.pilot_lead_id
    from public.prephub_autopilot_settings s where s.id
  ), jobs as (
    select
      coalesce(bool_or(active) filter(where jobname='prephub-autopilot'),false) as autopilot,
      coalesce(bool_or(active) filter(where jobname='prephub-sms-minute'),false) as sms,
      coalesce(bool_or(active) filter(where jobname='prephub-dpa-readiness-journey'),false) as dpa,
      coalesce(bool_or(active) filter(where jobname='prephub-weekly-75-followup'),false) as weekly,
      coalesce(bool_or(active) filter(where jobname='prephub-self-audit-eastern'),false) as outbox,
      coalesce(bool_or(active) filter(where jobname='doug-live-booking-notices'),false) as booking
    from cron.job
  ), flags as (
    select s.autopilot and j.autopilot as prep_email,
      s.autopilot and s.calls_released and j.autopilot as calls,
      j.sms and exists(select 1 from private.prephub_sms_release r where r.activated_at<=now()) as sms,
      s.autopilot and j.dpa and j.outbox and exists(
        select 1 from private.prephub_dpa_journey_release r where r.activated_at<=now()
      ) as journey,
      s.autopilot and j.weekly and j.outbox as weekly,
      j.booking, s.pilot_lead_id
    from settings s cross join jobs j
  ), leads as (
    select count(*) filter(where l.nurture_track='prephub' and l.current_readiness_score<75) as foundation,
      count(*) filter(where l.nurture_track='prephub' and l.current_readiness_score>=75 and l.current_readiness_score<100) as almost,
      count(*) filter(where l.nurture_track='dpa' and l.current_readiness_score>=100) as ready
    from public.prephub_autopilot_snapshot l
    where l.archived_at is null and l.deleted_at is null and l.purging_at is null
      and l.stop_reason is null and not private.prephub_report_cohort(l.id)
  )
  select case when (select private.is_manager()) then jsonb_build_object(
    'pilot',f.pilot_lead_id is not null,
    'foundation',jsonb_build_object('leads',l.foundation,'steps',jsonb_build_object(
      'Welcome and follow-up email',f.prep_email,'Welcome and checklist texts',f.sms,'Daisy calls',f.calls)),
    'almost',jsonb_build_object('leads',l.almost,'steps',jsonb_build_object(
      'Progress email',f.prep_email,'Section follow-up',f.weekly,'Checklist texts',f.sms,'Daisy calls',f.calls)),
    'ready',jsonb_build_object('leads',l.ready,'steps',jsonb_build_object(
      '100% readiness and application email',f.journey or f.prep_email,'Readiness and application texts',f.sms,
      'Daisy handoff call',f.calls,'Booking notices',f.booking))
  ) end
  from flags f cross join leads l
$$;
revoke all on function public.manager_nurture_track_status() from public,anon,authenticated;
grant execute on function public.manager_nurture_track_status() to authenticated;
