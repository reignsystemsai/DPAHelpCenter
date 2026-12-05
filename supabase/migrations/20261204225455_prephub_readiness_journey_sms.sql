alter table public.prephub_autopilot_settings add column readiness_journey_start_at timestamptz;
comment on column public.prephub_autopilot_settings.readiness_journey_start_at is
  'Explicit release boundary for the 100% readiness journey. NULL leaves all cohorts on the existing delivery paths.';

create function private.prephub_readiness_enrolled(p_lead uuid)
returns boolean language sql stable set search_path='' as $$
  select exists(select 1 from public.prephub_leads l cross join public.prephub_autopilot_settings s
    where l.id=p_lead and l.nurture_track='dpa' and s.id and l.dpa_entered_at>=s.readiness_journey_start_at);
$$;

alter table public.webinar_watch_sessions add column readiness_qualified_at timestamptz;

create function private.prephub_record_readiness_watch()
returns trigger language plpgsql security definer set search_path='' as $$
declare duration integer;
begin
  if new.lead_id is null or new.kind<>'on_demand' or new.readiness_qualified_at is not null
    or not private.prephub_readiness_enrolled(new.lead_id) then return new; end if;
  select coalesce(w.duration_seconds,w.duration_minutes*60) into duration
  from public.webinars w join public.prephub_autopilot_settings s on s.id and s.dpa_webinar=w.id
  where w.id=new.webinar_id;
  if duration>0 and new.watched_seconds >= duration*.75 then new.readiness_qualified_at:=now(); end if;
  return new;
end;
$$;
create trigger prephub_record_readiness_watch before insert or update of watched_seconds on public.webinar_watch_sessions
for each row execute function private.prephub_record_readiness_watch();

create function private.prephub_readiness_progress(p_leads uuid[])
returns table(lead_id uuid,ready_at timestamptz,watched_at timestamptz,watch_percent integer,
  opened_at timestamptz,submitted_at timestamptz)
language sql stable set search_path='' as $$
  select l.id,l.dpa_entered_at,watch.first_qualified,watch.max_percent,
    least(referral.clicked_at,draft.created_at),app.submitted_at
  from public.prephub_autopilot_snapshot l
  join public.prephub_autopilot_settings s on s.id
  left join public.webinars webinar on webinar.id=s.dpa_webinar
  left join public.prephub_applications app on app.lead_id=l.id and app.submitted_at>=l.dpa_entered_at
  left join private.prephub_application_referrals referral on referral.lead_id=l.id and referral.clicked_at>=l.dpa_entered_at
  left join lateral (
    select min(a.occurred_at) created_at from public.prephub_application_audit a
    where a.lead_id=l.id and a.event='created' and a.occurred_at>=l.dpa_entered_at
  ) draft on true
  left join lateral (
    select min(w.readiness_qualified_at) first_qualified,
      max(least(100,floor(w.watched_seconds*100.0/w.duration)))::integer max_percent
    from (
      select w.readiness_qualified_at,w.watched_seconds,coalesce(webinar.duration_seconds,webinar.duration_minutes*60) duration
      from public.webinar_watch_sessions w where w.lead_id=l.id and w.webinar_id=webinar.id
        and w.kind='on_demand' and w.started_at>=l.dpa_entered_at and w.watched_seconds>0
    ) w where w.duration>0
  ) watch on true
  where l.id=any(p_leads) and l.nurture_track='dpa' and l.dpa_entered_at>=s.readiness_journey_start_at
    and l.archived_at is null and l.deleted_at is null and l.purging_at is null;
$$;

revoke all on function private.prephub_readiness_enrolled(uuid),private.prephub_readiness_progress(uuid[]) from public,anon,authenticated;

create function public.prephub_readiness_progress(p_leads uuid[])
returns table(lead_id uuid,ready_at timestamptz,watched_at timestamptz,watch_percent integer,
  opened_at timestamptz,submitted_at timestamptz)
language sql stable security definer set search_path='' as $$
  select * from private.prephub_readiness_progress(p_leads);
$$;
revoke all on function public.prephub_readiness_progress(uuid[]) from public,anon,authenticated;
grant execute on function public.prephub_readiness_progress(uuid[]) to service_role;

create function public.prephub_readiness_funnel(p_leads uuid[])
returns table(lead_id uuid,ready_at timestamptz,watched_at timestamptz,watch_percent integer,
  opened_at timestamptz,submitted_at timestamptz)
language sql stable security definer set search_path='' as $$
  select progress.* from private.prephub_readiness_progress(p_leads) progress
  where private.is_manager() and not private.prephub_report_cohort(progress.lead_id);
$$;
revoke all on function public.prephub_readiness_funnel(uuid[]) from public,anon;
grant execute on function public.prephub_readiness_funnel(uuid[]) to authenticated;

create or replace function public.prephub_autopilot_claim(p_channels text[],p_limit integer)
returns setof public.prephub_autopilot_jobs language sql set search_path='' as $$
  with due as (
    select j.id from public.prephub_autopilot_jobs j
    join public.prephub_autopilot_settings s on s.id and not s.paused
    join public.prephub_autopilot_leads l on l.lead_id=j.lead_id
    join public.prephub_leads lead on lead.id=j.lead_id
    cross join lateral (
      select lead.nurture_track='dpa' and lead.dpa_entered_at>=s.readiness_journey_start_at
        and j.step_key ~ '^dpa-journey-(ready|watched|unwatched|day2|day5|submitted)(-sms)?$' as journey
    ) flags
    where j.status='pending' and j.due_at<=now() and (j.expires_at is null or j.expires_at>now())
      and (l.stage=j.stage or (j.step_key like 'webinar-live-%' and lead.nurture_track='prephub')
        or (j.step_key='dpa-welcome' and lead.nurture_track='dpa') or flags.journey)
      and (j.step_key not like 'dpa-journey-%' or flags.journey)
      and j.channel=any(p_channels) and (s.pilot_lead_id is null or s.pilot_lead_id=j.lead_id)
      and ((j.channel='call' and s.calls_released) or (j.channel<>'call' and s.enabled))
      and (j.channel<>'sms' or (s.sms_released and j.step_key like 'webinar-live-%')
        or (flags.journey and j.step_key like '%-sms'))
    order by case when j.step_key like 'webinar-live-%' then 0 when j.step_key='watch-no-login' then 1 else 2 end,
      j.due_at,case when flags.journey and j.channel='email' then 0 else 1 end,j.id
    for update of j skip locked limit greatest(0,least(12,p_limit))
  )
  update public.prephub_autopilot_jobs j set status='working',attempts=j.attempts+1,updated_at=now()
  from due where j.id=due.id returning j.*;
$$;

create function public.prephub_readiness_sms_reserve(p_job uuid,p_phone text)
returns text language plpgsql security definer set search_path='' as $$
declare
  candidate record;
  stage text;
  progress record;
begin
  select j.lead_id,j.step_key,l.created_at,l.assessment,l.email,l.stop_reason
    into candidate from public.prephub_autopilot_jobs j
    join public.prephub_autopilot_snapshot l on l.id=j.lead_id
    join public.prephub_autopilot_settings s on s.id and s.enabled and not s.paused
      and (s.pilot_lead_id is null or s.pilot_lead_id=j.lead_id)
    where j.id=p_job and j.channel='sms' and j.status='working'
      and j.step_key ~ '^dpa-journey-(ready|watched|unwatched|day2|day5|submitted)-sms$'
      and l.nurture_track='dpa' and l.dpa_entered_at>=s.readiness_journey_start_at
      and private.prephub_e164(l.phone)=p_phone and p_phone is not null;
  if not found or candidate.stop_reason is not null
    or candidate.assessment#>'{sms_consent,opted_in}' is distinct from 'true'::jsonb
    or not private.prephub_sms_can_send(candidate.lead_id,p_phone)
    or (p_phone='+16892828783' or private.prephub_report_cohort(candidate.lead_id)) and not coalesce((
      candidate.assessment#>>'{test_cohort,source}'='scheduled-production-test'
        and candidate.assessment#>>'{test_cohort,kind}'='owner'
        and p_phone='+16892828783' and lower(trim(candidate.email))='drtglobal+doug100@gmail.com'
        and private.prephub_report_cohort(candidate.lead_id)
    ),false)
  then return 'denied'; end if;
  if not exists(select 1 from private.prephub_sms_release where activated_at is not null) then return 'hold'; end if;
  if exists(select 1 from private.prephub_sms_threads t where t.lead_id=candidate.lead_id and t.pending_since is not null)
    or exists(select 1 from public.lead_communications c where c.lead_id=candidate.lead_id and c.channel='email'
      and c.direction='inbound' and c.occurred_at>now()-interval '30 days')
  then return 'hold'; end if;

  select * into progress from private.prephub_readiness_progress(array[candidate.lead_id]);
  if not found then return 'denied'; end if;
  stage:=substring(candidate.step_key from '^dpa-journey-([a-z0-9]+)-sms$');
  if (stage='submitted') is distinct from (progress.submitted_at is not null)
    or (stage='watched' and progress.watched_at is null)
    or (stage='unwatched' and (progress.watched_at is not null or progress.opened_at is not null
      or progress.ready_at+interval '24 hours'>now()))
    or (stage in ('day2','day5') and (progress.opened_at is null or
      progress.opened_at+case stage when 'day2' then interval '48 hours' else interval '120 hours' end>now()))
    or (stage='day2' and progress.opened_at+interval '120 hours'<=now())
  then return 'denied'; end if;

  -- Serialize per number as well as participating in the cross-channel reservation.
  perform pg_advisory_xact_lock(hashtextextended(p_phone,86393));
  if not public.prephub_audit_sms_spacing(candidate.lead_id,p_phone,p_job)
    or exists(
      select 1 from public.prephub_autopilot_jobs j join public.prephub_leads l on l.id=j.lead_id
      where private.prephub_e164(l.phone)=p_phone and j.id<>p_job and j.channel='sms'
        and j.step_key like 'dpa-journey-%' and j.status in ('working','sent','needs_review')
        and j.updated_at>now()-interval '3 days'
    )
    or (
      candidate.created_at+interval '14 days'>now() and (
        (select count(*) from private.prephub_sms_queue q where q.phone=p_phone and not q.is_test and q.kind<>'owner_forward'
          and q.status in ('sent','working','uncertain') and q.attempted_at>now()-interval '14 days')
        + (select count(*) from public.prephub_autopilot_jobs j join public.prephub_leads l on l.id=j.lead_id
          where private.prephub_e164(l.phone)=p_phone and j.id<>p_job and j.channel='sms'
            and j.step_key like 'dpa-journey-%' and j.status in ('working','sent','needs_review')
            and j.updated_at>now()-interval '14 days')
      )>=4
    )
  then return 'hold'; end if;
  if not coalesce(public.prephub_engagement_reserve_touch(candidate.lead_id,'sms',p_job),false) then return 'hold'; end if;
  return 'reserved';
end;
$$;
revoke all on function public.prephub_readiness_sms_reserve(uuid,text) from public,anon,authenticated;
grant execute on function public.prephub_readiness_sms_reserve(uuid,text) to service_role;

-- Leave existing queues and manager replies intact. A migrated buyer receives the new DPA track only.
alter function public.prephub_sms_eligible(uuid) set schema private;
alter function private.prephub_sms_eligible(uuid) rename to prephub_sms_eligible_before_readiness;
create function public.prephub_sms_eligible(p_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select private.prephub_sms_eligible_before_readiness(p_id) and not exists(
    select 1 from private.prephub_sms_queue q where q.id=p_id
      and q.kind in ('ready','dpa_start','dpa_resume') and private.prephub_readiness_enrolled(q.lead_id)
  );
$$;
revoke all on function public.prephub_sms_eligible(uuid) from public,anon,authenticated;
grant execute on function public.prephub_sms_eligible(uuid) to service_role;

create function private.prephub_readiness_report_metrics(p_slot timestamptz)
returns jsonb language sql stable set search_path='' as $$
  with period as (select p_slot-interval '30 minutes' as starts),
  relevant as (
    select l.id from public.prephub_leads l,period
      where l.dpa_entered_at>=period.starts and l.dpa_entered_at<p_slot
    union select w.lead_id from public.webinar_watch_sessions w,period
      where w.readiness_qualified_at<p_slot and w.readiness_qualified_at>=period.starts
    union select r.lead_id from private.prephub_application_referrals r,period
      where r.clicked_at>=period.starts and r.clicked_at<p_slot
    union select a.lead_id from public.prephub_application_audit a,period
      where a.event='created' and a.occurred_at>=period.starts and a.occurred_at<p_slot
    union select a.lead_id from public.prephub_applications a,period
      where a.submitted_at>=period.starts and a.submitted_at<p_slot
  )
  select jsonb_build_object(
    'reached_100',count(*) filter(where p.ready_at>=period.starts and p.ready_at<p_slot),
    'workshop_watched',count(*) filter(where p.watched_at>=period.starts and p.watched_at<p_slot),
    'application_opened',count(*) filter(where p.opened_at>=period.starts and p.opened_at<p_slot),
    'application_submitted',count(*) filter(where p.submitted_at>=period.starts and p.submitted_at<p_slot)
  )
  from private.prephub_readiness_progress(array(
    select id from relevant where id is not null and not private.prephub_report_cohort(id)
  )) p cross join period;
$$;

create function private.prephub_readiness_half_hour()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if exists(select from public.prephub_autopilot_settings s where s.id and s.readiness_journey_start_at<=new.slot_at) then
    new.metrics:=new.metrics||jsonb_build_object('readiness_journey',private.prephub_readiness_report_metrics(new.slot_at));
  end if;
  return new;
end;
$$;
create trigger prephub_readiness_half_hour before insert on public.prephub_half_hour_reports
for each row execute function private.prephub_readiness_half_hour();

create function private.prephub_readiness_audit_outbox()
returns trigger language plpgsql security definer set search_path='' as $$
declare journey jsonb;
begin
  if new.event_key like 'half-hour:%' and new.purpose='summary' and new.channel='email' then
    select r.metrics->'readiness_journey' into journey from public.prephub_half_hour_reports r
      where r.slot_at=substring(new.event_key from 11)::timestamptz;
    if journey is not null then
      new.content:=new.content||E'\n\n100% READINESS JOURNEY\n100% reached: '||(journey->>'reached_100')
        ||' · workshop watched: '||(journey->>'workshop_watched')
        ||' · application opened: '||(journey->>'application_opened')
        ||' · application submitted: '||(journey->>'application_submitted');
    end if;
  elsif new.lead_id is not null and private.prephub_readiness_enrolled(new.lead_id) and (
      new.event_key like 'webinar-75:%' or new.event_key like 'application-click:%'
      or new.purpose='next_step' and (new.event_key like 'next-step:%' or new.event_key like 'first-touch:%')
  ) then
    return null;
  end if;
  return new;
end;
$$;
create trigger prephub_readiness_audit_outbox before insert on public.prephub_audit_outbox
for each row execute function private.prephub_readiness_audit_outbox();
