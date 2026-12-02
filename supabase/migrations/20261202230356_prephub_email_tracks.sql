alter table public.prephub_leads
  add column nurture_track text not null default 'prephub' check (nurture_track in ('prephub','dpa')),
  add column dpa_entered_at timestamptz;

create function public.prephub_set_nurture_track()
returns trigger language plpgsql set search_path='' as $$
begin
  if tg_op='UPDATE' and old.nurture_track='dpa' then
    new.nurture_track:='dpa';
    new.dpa_entered_at:=old.dpa_entered_at;
  elsif new.initial_readiness_score>=100 or new.current_readiness_score>=100 then
    new.nurture_track:='dpa';
    new.dpa_entered_at:=case when tg_op='INSERT' then coalesce(new.created_at,now()) else now() end;
  else
    new.nurture_track:='prephub';
    new.dpa_entered_at:=null;
  end if;
  return new;
end;
$$;
revoke all on function public.prephub_set_nurture_track() from public,anon,authenticated;

update public.prephub_leads
set nurture_track='dpa', dpa_entered_at=case when initial_readiness_score>=100 then created_at else updated_at end
where initial_readiness_score>=100 or current_readiness_score>=100;

create trigger prephub_set_nurture_track
before insert or update of initial_readiness_score,current_readiness_score,nurture_track,dpa_entered_at on public.prephub_leads
for each row execute function public.prephub_set_nurture_track();

alter table public.prephub_autopilot_jobs add column call_note text;

alter table public.prephub_autopilot_copy drop constraint prephub_autopilot_copy_step_key_check;
alter table public.prephub_autopilot_copy add constraint prephub_autopilot_copy_step_key_check
  check (step_key in ('welcome','day-2','day-5','day-14','day-21','day-30','monthly','welcome-back',
    'engaged','completed','almost-ready','ready','application','office-day','office-hour','dpa-welcome',
    'webinar-live-7d','webinar-live-1d','webinar-live-1h'));

create or replace view public.prephub_autopilot_snapshot with (security_invoker=true) as
select l.id,l.lead_id,l.first_name,l.email,l.phone,l.zip,l.assessment,
 l.created_at,l.claimed_at,l.current_readiness_score,l.updated_at,l.credit_plan_request,
 o.archived_at,o.deleted_at,o.purging_at,o.app_started,o.updated_at as operation_updated_at,
 p.call_paused,p.email_paused,p.callback_requested_at,
 a.legacy_at,a.stop_reason,
 (select max(seen_at) from public.prephub_page_presence where lead_id=l.id) as last_seen_at,
 t.task_key as next_section,
 (select max(completed_at) from public.preparation_tasks where lead_id=l.id and completed) as section_completed_at,
 (select min(first_seen) from (
   select min(r.attended_at) as first_seen from public.webinar_registrations r
   join public.prephub_autopilot_settings cfg on cfg.intro_webinar=r.webinar_id
   where r.lead_id=l.id and r.watched_percent >= 50
   union all
   select min(w.started_at) from public.webinar_watch_sessions w
   join public.prephub_autopilot_settings cfg on cfg.intro_webinar=w.webinar_id
   join public.webinars webinar on webinar.id=w.webinar_id
   where w.lead_id=l.id and w.kind='on_demand'
   and w.watched_seconds*2>=coalesce(webinar.duration_seconds,webinar.duration_minutes*60)
 ) seen) as watched_at,l.nurture_state,l.nurture_track,l.dpa_entered_at
from public.prephub_leads l
left join public.lead_operations o on o.lead_id=l.id
left join public.prephub_contact_preferences p on p.lead_id=l.id
left join public.prephub_autopilot_leads a on a.lead_id=l.id
left join lateral(select task_key from public.preparation_tasks where lead_id=l.id and not completed order by position limit 1)t on true;

create or replace function public.prephub_autopilot_claim(p_channels text[],p_limit integer)
returns setof public.prephub_autopilot_jobs language sql set search_path='' as $$
  with due as (
    select j.id from public.prephub_autopilot_jobs j
    join public.prephub_autopilot_settings s on s.id and s.enabled and not s.paused
    join public.prephub_autopilot_leads l on l.lead_id=j.lead_id
    join public.prephub_leads lead on lead.id=j.lead_id
    where j.status='pending' and j.due_at<=now() and (j.expires_at is null or j.expires_at>now())
      and (l.stage=j.stage or (j.step_key like 'webinar-live-%' and lead.nurture_track='prephub')
        or (j.step_key='dpa-welcome' and lead.nurture_track='dpa'))
      and j.channel=any(p_channels) and (s.pilot_lead_id is null or s.pilot_lead_id=j.lead_id)
      and (j.channel<>'call' or s.calls_released)
      and (j.channel<>'sms' or (s.sms_released and j.step_key like 'webinar-live-%'))
    order by case when j.step_key like 'webinar-live-%' then 0 when j.step_key='watch-no-login' then 1 else 2 end,j.due_at,j.id
    for update of j skip locked limit greatest(0,least(12,p_limit))
  )
  update public.prephub_autopilot_jobs j set status='working', attempts=j.attempts+1,updated_at=now()
  from due where j.id=due.id returning j.*
$$;
