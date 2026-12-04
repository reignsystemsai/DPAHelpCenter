-- This release schedules only the approved DPA email/SMS journey.
-- It has no call worker or change to the real-call release flag.
insert into private.prephub_dpa_journey_release(singleton,released_at)
select true,'2026-12-04 17:55 America/New_York'::timestamptz
from public.prephub_autopilot_settings s
where s.id and s.enabled and s.production_released and not s.paused and not s.calls_released
on conflict(singleton) do nothing;

select cron.schedule('prephub-dpa-readiness-journey','* * * * *',$job$
 select public.prephub_plan_dpa_journey()
 where exists(select from private.prephub_dpa_journey_release where singleton);
$job$);
