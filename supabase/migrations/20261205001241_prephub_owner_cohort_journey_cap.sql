-- Match the scheduler registry as well as the trusted intake metadata and recipient.
create function private.prephub_owner_cohort_recipient(p_lead uuid)
returns boolean language sql stable set search_path='' as $$
  select exists(select from public.prephub_autopilot_snapshot l
    join private.prephub_cohort_attempts r on r.lead_key=l.lead_id
    where l.id=p_lead and private.prephub_e164(l.phone)='+16892828783'
      and l.archived_at is null and l.deleted_at is null and l.purging_at is null
      and r.request_id is not null and r.sample_no in (1,2)
      and lower(btrim(l.email))=case r.sample_no when 1 then 'drtglobal+doug100@gmail.com' else 'drtglobal+doug75@gmail.com' end
      and l.assessment#>'{test_cohort,is_test}'='true'::jsonb
      and l.assessment#>>'{test_cohort,source}'='scheduled-production-test'
      and l.assessment#>>'{test_cohort,kind}'='owner'
      and l.assessment#>>'{test_cohort,round_key}'=to_char(r.slot_at at time zone 'UTC','YYYYMMDDHH24MI')
      and l.assessment#>>'{test_cohort,expected_score}'=case r.sample_no when 1 then '100' else '75' end);
$$;
revoke all on function private.prephub_owner_cohort_recipient(uuid) from public,anon,authenticated;

create function public.prephub_owner_cohort_journey_cap_exempt(p_lead uuid,p_channel text,p_job uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select private.prephub_owner_cohort_recipient(p_lead) and (
    p_channel='email' and exists(select from public.prephub_audit_outbox o
      where o.id=p_job and o.lead_id=p_lead and o.channel='email' and o.status='sending'
        and o.event_key=private.prephub_dpa_journey_event_key(p_lead,o.content))
    or p_channel='sms' and private.prephub_sms_can_send(p_lead,'+16892828783')
      and exists(select from private.prephub_sms_queue q
        where q.id=p_job and q.lead_id=p_lead and q.phone='+16892828783' and q.status='working'
          and q.context->'dpa_journey'='true'::jsonb
          and q.event_key=private.prephub_dpa_journey_event_key(p_lead,q.context->>'step')));
$$;
revoke all on function public.prephub_owner_cohort_journey_cap_exempt(uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.prephub_owner_cohort_journey_cap_exempt(uuid,text,uuid) to service_role;

-- The initial version of these objects was installed before the release pipeline.
create or replace function public.prephub_claim_owner_cohort_intake_sms()
returns jsonb language sql security definer set search_path='' as $$
  with eligible as (
    select l.id, l.first_name, l.current_readiness_score, l.nurture_state, l.next_section,
      l.assessment, r.slot_at, a.dpa_webinar
    from private.prephub_cohort_attempts r
    join public.prephub_autopilot_snapshot l on l.lead_id=r.lead_key
    cross join public.prephub_autopilot_settings a
    where a.id and a.enabled and a.production_released and not a.paused
      and exists(select from private.prephub_sms_release where activated_at<=now())
      and extract(isodow from now() at time zone 'America/New_York') <> 7
      and r.slot_at between now()-interval '2 hours' and now()+interval '10 minutes'
      and (now() at time zone 'America/New_York')::time >= time '09:00'
      and (now() at time zone 'America/New_York')::time < time '20:00'
      and private.prephub_owner_cohort_recipient(l.id)
      and l.current_readiness_score=case r.sample_no when 1 then 100 else 75 end
      and private.prephub_sms_can_send(l.id,'+16892828783')
      and not exists(select from private.prephub_sms_threads t where t.lead_id=l.id and t.pending_since is not null)
  ), claimed as (
    insert into private.prephub_sms_queue(lead_id,phone,event_key,kind,status,due_at,expires_at,attempted_at,is_test,context)
    select id,'+16892828783','owner-cohort-intake:'||id,'manual','working',now(),now()+interval '15 minutes',now(),true,
      jsonb_build_object('owner_cohort_intake',true,'round',slot_at,'score',current_readiness_score)
    from eligible on conflict(event_key) do nothing returning id,lead_id,phone,kind,is_test,context
  )
  select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'lead_id',q.lead_id,'phone',q.phone,'kind',q.kind,'is_test',q.is_test,
     'context',q.context,'first_name',e.first_name,'state',e.nurture_state,'score',e.current_readiness_score,
     'section',coalesce(e.next_section,case when e.current_readiness_score=75 then 'taxes' end),
     'workshop_id',e.dpa_webinar)),'[]'::jsonb)
  from claimed q join eligible e on e.id=q.lead_id;
$$;
revoke all on function public.prephub_claim_owner_cohort_intake_sms() from public,anon,authenticated;
grant execute on function public.prephub_claim_owner_cohort_intake_sms() to service_role;

create or replace function private.prephub_owner_cohort_sms_results(p_slot timestamptz)
returns jsonb language sql stable set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'lead',case a.sample_no when 1 then 'Doug TestRun100' else 'Doug TestRun75' end,
    'status',coalesce(c.status,q.status,'not sent'),
    'sent',coalesce(q.provider_id is not null,false),
    'delivered',coalesce(c.status='delivered',false)) order by a.sample_no),'[]'::jsonb)
  from private.prephub_cohort_attempts a
  left join public.prephub_leads l on l.lead_id=a.lead_key
  left join private.prephub_sms_queue q on q.event_key='owner-cohort-intake:'||l.id and q.phone='+16892828783'
  left join public.lead_communications c on c.id=q.id
  where a.slot_at=p_slot and a.sample_no in (1,2);
$$;
revoke all on function private.prephub_owner_cohort_sms_results(timestamptz) from public,anon,authenticated;

create or replace function private.prephub_owner_cohort_sms_metrics()
returns trigger language plpgsql set search_path='' as $$
begin
  new.metrics:=new.metrics||jsonb_build_object('owner_cohort_sms',private.prephub_owner_cohort_sms_results(new.slot_at));
  return new;
end;
$$;
create or replace trigger prephub_owner_cohort_sms_metrics before insert on public.prephub_half_hour_reports
for each row execute function private.prephub_owner_cohort_sms_metrics();

create or replace function private.prephub_owner_cohort_sms_report()
returns trigger language plpgsql set search_path='' as $$
declare checks text;
begin
  if new.purpose='summary' and new.channel='email' and new.event_key like 'half-hour:%' then
    select string_agg((r->>'lead')||' · sent '||(r->>'sent')||' · delivered '||(r->>'delivered')||
      ' · '||(r->>'status'),E'\n') into checks
    from jsonb_array_elements(private.prephub_owner_cohort_sms_results(substring(new.event_key from 11)::timestamptz)) r;
    if checks is not null then
      new.content:=new.content||E'\n\nTEST COHORT TEXTS TO DOUG · 689-282-8783\n'||checks;
    end if;
  end if;
  return new;
end;
$$;
create or replace trigger prephub_owner_cohort_sms_report before insert on public.prephub_audit_outbox
for each row execute function private.prephub_owner_cohort_sms_report();

create or replace function public.prephub_intake_sms_details(p_job uuid)
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('lead_id',l.id,'state',l.nurture_state,'zip',l.zip,'phone',l.phone,
    'assessment',jsonb_build_object('state',l.assessment->>'state','zip',l.assessment->>'zip',
      'source',l.assessment->>'source','utm_campaign',l.assessment->>'utm_campaign',
      'landing_path',l.assessment->>'landing_path'),
    'score',l.current_readiness_score,'section',l.next_section,'first_name',l.first_name,'workshop_id',s.dpa_webinar)
  from private.prephub_sms_queue q join public.prephub_autopilot_snapshot l on l.id=q.lead_id
  cross join public.prephub_autopilot_settings s
  where s.id and q.id=p_job and q.status='working' and q.expires_at>now()
    and q.kind in ('welcome','ready','dpa_start','manual')
    and (q.kind<>'manual' or q.is_test and q.context->'owner_cohort_intake'='true'::jsonb
      and q.phone='+16892828783' and private.prephub_owner_cohort_recipient(l.id)
      and s.enabled and s.production_released and not s.paused
      and exists(select from private.prephub_sms_release where activated_at<=now()))
    and private.prephub_sms_can_send(l.id,q.phone);
$$;
revoke all on function public.prephub_intake_sms_details(uuid) from public,anon,authenticated;
grant execute on function public.prephub_intake_sms_details(uuid) to service_role;

create or replace function public.prephub_dpa_journey_job(
  p_lead uuid, p_step text, p_channel text, p_sms_job uuid default null
) returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object(
    'eligible',true,'step',s.step,'lead_id',s.lead_id,'first_name',s.first_name,
    'workshop_id',s.workshop_id,'watched_percent',s.watched_percent,
    'hold_until', case when p_channel='sms'
      and not public.prephub_owner_cohort_journey_cap_exempt(s.lead_id,'sms',p_sms_job)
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
create or replace function public.prephub_plan_dpa_journey(p_lead uuid default null)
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
    select s.*, private.prephub_owner_cohort_recipient(s.lead_id) as owner_cohort,
      private.prephub_dpa_journey_event_key(s.lead_id,s.step) as event_key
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
      case when c.owner_cohort then c.due_at else greatest(c.due_at, coalesce(touch.held_at+interval '24 hours',c.due_at),
        coalesce(latest.sent_at+interval '24 hours',c.due_at)) end as next_at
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
      and (not c.owner_cohort or c.step<>'ready')
      and (c.owner_cohort or public.prephub_audit_sms_spacing(c.lead_id,c.phone))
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
