create table private.nancy_stuck_steps (
  lead_id uuid not null references public.prephub_leads(id) on delete cascade,
  step text not null,
  track text not null check (track in ('dpa', 'prephub')),
  due_at timestamptz not null,
  stuck_since timestamptz not null default now(),
  reason text not null,
  status text not null default 'stuck' check (status in ('stuck', 'resolved')),
  push_key text,
  pushed_at timestamptz,
  primary key (lead_id, step, due_at)
);

create view private.nancy_due_steps as
with facts as (
  select l.*, a.submitted_at, a.updated_at as application_updated_at,
    app.started_at as application_started_at, b.id as booking_id,
    i.token as booking_token, invite.status as booking_invite_status,
    exists(select 1 from private.doug_booking_hours h
      where h.id=(select max(id) from private.doug_booking_hours) and jsonb_array_length(h.blocks)>0
    ) as booking_has_hours,
    public.prephub_audit_allowed_email(l.id) as email_allowed,
    private.prephub_sms_can_send(l.id, private.prephub_e164(l.phone)) as sms_allowed,
    exists(select 1 from public.lead_communications c where c.lead_id=l.id and c.direction='outbound'
      and c.channel='email' and c.template_key ~ '(intake|autopilot|manychat).*welcome'
      and c.status in ('sent','delivered','opened','clicked')) as welcome_email,
    exists(select 1 from public.lead_communications c where c.lead_id=l.id and c.direction='outbound'
      and c.channel in ('sms','text') and c.template_key ~ '(welcome|intake|ready)'
      and c.status in ('sent','accepted','delivered','queued')) as welcome_text,
    exists(select 1 from public.helux_cases c where c.lead_id=l.id and c.direction='outbound'
      and c.last_call_at is not null and nullif(c.last_call_result,'') is not null
      and c.last_call_result not in ('queued','failed','canceled','quiet_hours')) as called
  from public.prephub_autopilot_snapshot l
  left join public.prephub_applications a on a.lead_id=l.id
  left join lateral (
    select min(started_at) as started_at from public.prephub_application_access s where s.lead_id=l.id
  ) app on true
  left join private.doug_booking_invites i on i.lead_id=l.id
  left join private.doug_booking_notices invite on invite.lead_id=l.id and invite.kind='invite'
  left join private.doug_live_bookings b on b.lead_id=l.id
  where l.archived_at is null and l.deleted_at is null and l.purging_at is null
    and not private.prephub_report_cohort(l.id)
    and l.nurture_track in ('prephub','dpa')
), candidates as (
  select f.id as lead_id, f.nurture_track as track, s.step, s.due_at, s.priority, s.reason, s.subject, s.message,
    case when f.stop_reason is not null then 'Outreach stopped'
      when not f.email_allowed and s.subject is not null then 'No current email permission'
      when f.callback_requested_at is not null or exists (
        select 1 from public.lead_communications c
        where c.lead_id=f.id and c.direction='inbound' and c.occurred_at>now()-interval '30 days'
      ) then 'Lead replied or asked for a callback'
    end as hold_reason
  from facts f cross join lateral (
    values
      ('welcome_email', f.created_at+interval '15 minutes', 30, not f.welcome_email and f.submitted_at is null
        and f.claimed_at is null and f.last_seen_at is null,
        'No welcome email delivery recorded', 'Welcome to the DPA Help Center',
        'Thank you for connecting with the DPA Help Center. Your next step is available through your secure link.'),
      ('welcome_call', f.created_at+interval '30 minutes', 20, not f.called and f.submitted_at is null
        and public.prephub_audit_can_call(f.id,private.prephub_e164(f.phone)),
        coalesce((select nullif(j.detail,'') from public.prephub_autopilot_jobs j where j.lead_id=f.id
          and j.channel='call' and j.status in ('pending','blocked','needs_review') order by j.due_at desc limit 1),
          'No welcome call outcome recorded'), null, null),
      ('welcome_text', f.created_at+interval '30 minutes', 21, not f.welcome_text and f.sms_allowed and f.submitted_at is null,
        'No welcome text delivery recorded', null, null),
      ('webinar', coalesce(f.dpa_entered_at,f.created_at)+interval '24 hours', 50,
        f.watched_at is null and f.submitted_at is null and not coalesce(f.app_started,false),
        'No webinar attendance recorded', 'Catch up on the homebuyer webinar',
        'If you missed the homebuyer webinar, open your PrepHub dashboard to find the workshop and your next step.'),
      ('prephub_login', f.created_at+interval '48 hours', 10,
        f.nurture_track='prephub' and greatest(f.claimed_at,f.last_seen_at,f.section_completed_at) is null,
        'PrepHub login has not been recorded', 'Your PrepHub plan is ready',
        'Your PrepHub plan is ready to open. Sign in to see the checklist and your next step.'),
      ('prephub_'||f.next_section, greatest(f.claimed_at,f.section_completed_at)+interval '7 days', 11,
        f.nurture_track='prephub' and f.claimed_at is not null and f.next_section is not null and f.submitted_at is null,
        'PrepHub section is still open', 'Pick up your PrepHub plan',
        'Your next open section is '||replace(f.next_section,'_',' ')||'. Open your PrepHub plan to pick up where you left off.'),
      ('application_start', coalesce(f.dpa_entered_at,f.created_at)+interval '48 hours', 12,
        f.nurture_track='dpa' and f.application_started_at is null and f.application_updated_at is null and not coalesce(f.app_started,false),
        '100% readiness recorded and the application has not started', 'Your next step is the application',
        'Your next step is to start your DPA Help Center application. Use your secure link to get started.'),
      ('application_finish', coalesce(f.application_updated_at,f.application_started_at,f.operation_updated_at)+interval '48 hours', 13,
        f.submitted_at is null and (f.application_started_at is not null or f.application_updated_at is not null or f.app_started),
        'Application started and has not been submitted', 'Continue your DPA Help Center application',
        'Your application is waiting for you. Open your secure application link to continue where you left off.'),
      ('booking', f.submitted_at+interval '48 hours', 14, f.submitted_at is not null and f.booking_id is null,
        case when not f.booking_has_hours then 'Doug has not added booking hours'
          when f.booking_token is null then 'Application has no booking invitation'
          when f.booking_invite_status is distinct from 'accepted' then 'Booking invitation delivery is unconfirmed'
          else 'Application submitted and no call booked' end,
        case when f.booking_has_hours and f.booking_invite_status='accepted' then 'Book your call with Doug' end,
        case when f.booking_has_hours and f.booking_invite_status='accepted'
          then 'Congratulations on completing your application! Next step: meet with Doug. Reserve your time at https://www.dpahelpcenter.com/booking/#'||f.booking_token end)
  ) s(step,due_at,priority,needed,reason,subject,message)
  where s.needed and s.due_at<=now()
)
select * from candidates;

create function private.nancy_has_existing_touch(p_lead uuid, p_step text, p_due timestamptz, p_own_key text)
returns boolean language sql stable set search_path = '' as $$
  select exists (
    select 1 from public.lead_communications c where c.lead_id=p_lead and c.direction='outbound'
    and c.status in ('sent','delivered','opened','clicked','accepted','queued','submitted')
    and (c.occurred_at>now()-interval '24 hours' or
         c.occurred_at>=p_due-interval '24 hours' and lower(c.template_key) ~ case
           when p_step='prephub_login' then '(login|one.tap|access.recover)'
           when p_step like 'prephub_%' then '(next.step|weekly75|stall)'
           when p_step like 'application_%' then '(application|workshop_unwatched)'
           when p_step='booking' then 'booking' else 'welcome' end)
  ) or exists (
    select 1 from public.prephub_autopilot_jobs j
    where j.lead_id=p_lead and j.status in ('pending','working','submitted')
    and j.channel in ('email','sms') and j.due_at<=now()+interval '24 hours'
    and (j.expires_at is null or j.expires_at>now())
  ) or exists (
    select 1 from public.prephub_audit_outbox o
    where o.lead_id=p_lead and o.event_key is distinct from p_own_key
      and o.purpose in ('next_step','consent') and o.status in ('pending','sending')
      and o.available_at<=now()+interval '24 hours'
  ) or exists (
    select 1 from private.prephub_sms_queue q where q.lead_id=p_lead
      and q.status in ('queued','working','uncertain') and q.due_at<=now()+interval '24 hours'
      and q.expires_at>now()
  )
$$;

create function private.nancy_run()
returns integer language plpgsql security definer set search_path = '' as $$
declare queued_count integer;
begin
  if not pg_try_advisory_xact_lock(59212040) then return 0; end if;

  insert into private.nancy_stuck_steps as s (lead_id,step,track,due_at,reason)
  select d.lead_id,d.step,d.track,d.due_at,
    concat_ws(' · ', d.reason, d.hold_reason)
  from private.nancy_due_steps d
  on conflict(lead_id,step,due_at) do update
    set status='stuck',track=excluded.track,reason=excluded.reason
    where (s.status,s.track,s.reason) is distinct from ('stuck',excluded.track,excluded.reason);

  update private.nancy_stuck_steps s set status='resolved'
  where s.status='stuck' and not exists (
    select 1 from private.nancy_due_steps d
    where (d.lead_id,d.step,d.due_at)=(s.lead_id,s.step,s.due_at)
  );

  with candidates as materialized (
    select distinct on (d.lead_id) d.*, 'nancy:'||d.lead_id||':'||d.step||':'||
      (extract(epoch from d.due_at)::bigint)::text as event_key
    from private.nancy_due_steps d join private.nancy_stuck_steps s using (lead_id,step,due_at)
    where d.hold_reason is null and d.subject is not null and s.push_key is null
      and exists(select 1 from public.prephub_autopilot_settings a
        where a.id and a.enabled and a.production_released and not a.paused
          and (a.pilot_lead_id is null or a.pilot_lead_id=d.lead_id))
      and not private.nancy_has_existing_touch(d.lead_id,d.step,d.due_at,null)
    order by d.lead_id,d.priority,d.due_at
  ), sent_to_queue as (
    insert into public.prephub_audit_outbox(event_key,lead_id,channel,purpose,subject,content,available_at)
    select event_key,lead_id,'email','next_step',subject,message,now()
    from candidates order by due_at limit 30
    on conflict(event_key,channel) do nothing returning event_key
  )
  update private.nancy_stuck_steps s set push_key=c.event_key,pushed_at=now(),reason=s.reason||' · Nurture email queued'
  from candidates c join sent_to_queue q using (event_key)
  where (s.lead_id,s.step,s.due_at)=(c.lead_id,c.step,c.due_at);
  get diagnostics queued_count = row_count;
  return queued_count;
end;
$$;

create function public.manager_nancy_stuck_steps()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(r) order by r.due_at,r.step),'[]')
  from (
    select s.lead_id,s.step,s.track,s.due_at,s.stuck_since,s.reason,s.pushed_at,
      concat_ws(' ',l.first_name,l.last_name) as name,o.status as delivery_status
    from private.nancy_stuck_steps s
    join public.prephub_leads l on l.id=s.lead_id
    left join public.prephub_audit_outbox o on o.event_key=s.push_key and o.channel='email'
    where s.status='stuck' and (select private.is_manager())
  ) r
$$;
revoke all on function public.manager_nancy_stuck_steps() from public, anon, authenticated;
grant execute on function public.manager_nancy_stuck_steps() to authenticated;
revoke all on function private.nancy_run() from public, anon, authenticated;
select cron.schedule('nancy-nurture','*/30 * * * *','select private.nancy_run()');
