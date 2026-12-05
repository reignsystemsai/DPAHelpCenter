-- Direct intake uses the same configured pair as the scheduled owner fixtures.
create function private.prephub_owner_test_lead(p_lead uuid,p_channel text)
returns boolean language sql stable set search_path='' as $$
  select exists(select from public.prephub_autopilot_snapshot l
    where l.id=p_lead and l.archived_at is null and l.deleted_at is null and l.purging_at is null
      and l.stop_reason is null and not coalesce(l.call_paused,false)
      and l.assessment#>>'{manychat,is_test}' is distinct from 'true'
      and private.prephub_owner_test_contact(l.email,l.phone,p_channel)
      and (l.assessment#>>'{test_cohort,is_test}' is distinct from 'true'
        or private.prephub_owner_cohort_recipient(l.id)));
$$;
revoke all on function private.prephub_owner_test_lead(uuid,text) from public,anon,authenticated;

create or replace function public.prephub_owner_cohort_journey_cap_exempt(p_lead uuid,p_channel text,p_job uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select private.prephub_owner_test_lead(p_lead,p_channel) and (
    p_channel='email' and exists(select from public.prephub_audit_outbox o
      where o.id=p_job and o.lead_id=p_lead and o.channel='email' and o.status='sending'
        and o.event_key=private.prephub_dpa_journey_event_key(p_lead,o.content))
    or p_channel='sms' and private.prephub_sms_can_send(p_lead,'+16892828783')
      and exists(select from private.prephub_sms_queue q
        where q.id=p_job and q.lead_id=p_lead and q.phone='+16892828783' and q.status='working'
          and q.context->'dpa_journey'='true'::jsonb
          and (q.context->>'step'='application_submitted' or not exists(
            select from public.lead_communications c where c.lead_id=q.lead_id and c.channel='email'
              and c.direction='inbound' and c.occurred_at>now()-interval '30 days'))
          and q.event_key=private.prephub_dpa_journey_event_key(p_lead,q.context->>'step')));
$$;
revoke all on function public.prephub_owner_cohort_journey_cap_exempt(uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.prephub_owner_cohort_journey_cap_exempt(uuid,text,uuid) to service_role;

create or replace function public.prephub_claim_owner_cohort_intake_sms()
returns jsonb language sql security definer set search_path='' as $$
  with eligible as (
    select l.id, l.first_name, l.current_readiness_score, l.nurture_state, l.next_section,
      l.assessment,r.slot_at,a.dpa_webinar
    from public.prephub_autopilot_snapshot l
    left join private.prephub_cohort_attempts r on l.lead_id=r.lead_key
    cross join public.prephub_autopilot_settings a
    where a.id and a.enabled and a.production_released and not a.paused
      and exists(select from private.prephub_sms_release where activated_at<=now())
      and private.prephub_owner_test_lead(l.id,'sms')
      and ((r.slot_at between now()-interval '2 hours' and now()+interval '10 minutes'
            and l.current_readiness_score=case r.sample_no when 1 then 100 else 75 end)
        or (r.lead_key is null and l.nurture_track='dpa' and l.current_readiness_score=100
            and l.dpa_entered_at>=now()-interval '2 hours'
            and not exists(select from private.prephub_sms_queue q where q.lead_id=l.id
              and q.event_key='owner-verified-ready:'||l.id and q.status in ('queued','working','sent','uncertain'))))
      and private.prephub_sms_can_send(l.id,'+16892828783')
      and not exists(select from private.prephub_sms_threads t where t.lead_id=l.id and t.pending_since is not null)
  ), claimed as (
    insert into private.prephub_sms_queue(lead_id,phone,event_key,kind,status,due_at,expires_at,attempted_at,is_test,context)
    select id,'+16892828783','owner-cohort-intake:'||id,'manual','working',now(),now()+interval '15 minutes',now(),true,
      jsonb_build_object('owner_cohort_intake',true,'owner_test',true,'round',slot_at,'score',current_readiness_score)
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
      and q.phone='+16892828783' and private.prephub_owner_test_lead(l.id,'sms')
      and s.enabled and s.production_released and not s.paused
      and exists(select from private.prephub_sms_release where activated_at<=now()))
    and private.prephub_sms_can_send(l.id,q.phone);
$$;
revoke all on function public.prephub_intake_sms_details(uuid) from public,anon,authenticated;
grant execute on function public.prephub_intake_sms_details(uuid) to service_role;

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
    select s.*, private.prephub_owner_test_lead(s.lead_id,'sms') as owner_cohort,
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
      and (not c.owner_cohort or (c.step<>'ready' and (c.step='application_submitted' or not exists(
        select from public.lead_communications m where m.lead_id=c.lead_id and m.channel='email'
          and m.direction='inbound' and m.occurred_at>now()-interval '30 days'))))
      and (c.owner_cohort or public.prephub_audit_sms_spacing(c.lead_id,c.phone))
    order by c.phone,c.due_at,c.priority,c.lead_id
  ), sms_jobs as (
    insert into private.prephub_sms_queue(lead_id,phone,event_key,kind,due_at,expires_at,context)
    select c.lead_id,c.phone,c.event_key,'manual',c.next_at,c.next_at+interval '7 days',
      jsonb_build_object('audit_guard',true,'dpa_journey',true,'owner_test',c.owner_cohort,'step',c.step,'lead_id',c.lead_id)
    from sms_candidates c order by c.next_at,c.lead_id limit 100
    on conflict(event_key) do nothing returning id
  )
  select (select count(*) from email_jobs),(select count(*) from sms_jobs) into email_added,sms_added;
  return jsonb_build_object('email_queued',email_added,'sms_queued',sms_added);
end;
$$;
revoke all on function public.prephub_plan_dpa_journey(uuid) from public, anon, authenticated;
grant execute on function public.prephub_plan_dpa_journey(uuid) to service_role;
create or replace function public.prephub_audit_consent_email_allowed(p_lead uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select from public.prephub_autopilot_snapshot l
    where l.id=p_lead and l.archived_at is null and l.deleted_at is null and l.purging_at is null
      and l.stop_reason is null and not coalesce(l.email_paused,false) and not coalesce(l.call_paused,false)
      and l.email ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
      and lower(l.email)<>'info@dpahelpcenter.com'
      and (lower(l.email)<>'drtglobal@gmail.com' or private.prephub_owner_test_lead(l.id,'email'))
      and not exists(select from public.prephub_leads q where q.id=l.id and lower(q.first_name)='test' and lower(q.last_name)='idontlikespam')
      and l.email !~* '[.]invalid$' and l.lead_id !~* '(^test|[-_]test[-_])'
      and l.assessment#>>'{manychat,is_test}' is distinct from 'true'
      and not exists(select from public.prephub_email_suppressions e where e.email=lower(l.email))
      and not exists(select from public.lead_communications c where c.lead_id=l.id and c.channel='email'
        and c.status='failed' and c.metadata->>'resend_event' in ('bounced','complained'))
      and not exists(select from public.lead_communications c where c.lead_id=l.id and c.direction='inbound'
        and c.channel='email' and c.occurred_at>now()-interval '30 days')
      and not exists(select from private.prephub_sms_threads t where t.lead_id=l.id and t.pending_since is not null));
$$;
revoke all on function public.prephub_audit_consent_email_allowed(uuid) from public,anon,authenticated;
grant execute on function public.prephub_audit_consent_email_allowed(uuid) to service_role;


