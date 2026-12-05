-- Configuration is private and initialized from the existing verified owner fixtures.
create table private.prephub_owner_test_allowlist (
  email text primary key check(email ~ '^[a-z0-9.]+@gmail[.]com$'),
  phone text not null unique check(phone ~ '^[+]1[0-9]{10}$'),
  allow_aliases boolean not null default true,
  channels text[] not null check(channels <@ array['email','sms','call']::text[])
);
alter table private.prephub_owner_test_allowlist enable row level security;
revoke all on private.prephub_owner_test_allowlist from public,anon,authenticated;

insert into private.prephub_owner_test_allowlist(email,phone,channels)
select distinct regexp_replace(lower(btrim(l.email)), '[+][^@]+@','@'),
  private.prephub_e164(l.phone),array['email','sms','call']
from public.prephub_autopilot_snapshot l
where private.prephub_owner_cohort_recipient(l.id)
on conflict(email) do nothing;

-- Match both contacts so a coincidentally shared phone or entered alias never suffices.
create function private.prephub_owner_test_contact(p_email text,p_phone text,p_channel text)
returns boolean language sql stable set search_path='' as $$
  select exists(select from private.prephub_owner_test_allowlist a
    cross join lateral (select lower(btrim(p_email)) as email) candidate
    where a.phone=private.prephub_e164(p_phone) and p_channel=any(a.channels)
      and (candidate.email=a.email or a.allow_aliases
        and candidate.email ~ '^[a-z0-9.]+[+][a-z0-9._+-]+@gmail[.]com$'
        and regexp_replace(candidate.email,'[+][^@]+@','@')=a.email));
$$;
revoke all on function private.prephub_owner_test_contact(text,text,text) from public,anon,authenticated;

create or replace function public.prephub_owner_cohort_journey_cap_exempt(p_lead uuid,p_channel text,p_job uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select from public.prephub_autopilot_snapshot l
    where l.id=p_lead and private.prephub_owner_cohort_recipient(p_lead)
      and private.prephub_owner_test_contact(l.email,l.phone,p_channel)) and (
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
      l.assessment, r.slot_at, a.dpa_webinar
    from private.prephub_cohort_attempts r
    join public.prephub_autopilot_snapshot l on l.lead_id=r.lead_key
    cross join public.prephub_autopilot_settings a
    where a.id and a.enabled and a.production_released and not a.paused
      and exists(select from private.prephub_sms_release where activated_at<=now())
      and r.slot_at between now()-interval '2 hours' and now()+interval '10 minutes'
      and private.prephub_owner_cohort_recipient(l.id)
      and private.prephub_owner_test_contact(l.email,l.phone,'sms')
      and l.current_readiness_score=case r.sample_no when 1 then 100 else 75 end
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
      and (s.step='application_submitted' or not exists(
        select from public.lead_communications c where c.lead_id=s.lead_id and c.channel='email'
          and c.direction='inbound' and c.occurred_at>now()-interval '30 days'))
      and exists(select from private.prephub_sms_queue q where q.id=p_sms_job and q.lead_id=s.lead_id
        and q.phone=s.phone and q.status='working' and q.expires_at>now() and q.kind='manual'
        and q.context->'audit_guard'='true'::jsonb and q.context->'dpa_journey'='true'::jsonb
        and q.event_key=private.prephub_dpa_journey_event_key(s.lead_id,s.step))
    );
$$;
revoke all on function public.prephub_dpa_journey_job(uuid,text,text,uuid) from public, anon, authenticated;
grant execute on function public.prephub_dpa_journey_job(uuid,text,text,uuid) to service_role;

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
    select s.*, (private.prephub_owner_cohort_recipient(s.lead_id)
      and exists(select from public.prephub_autopilot_snapshot l where l.id=s.lead_id
        and private.prephub_owner_test_contact(l.email,l.phone,'sms'))) as owner_cohort,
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
CREATE OR REPLACE FUNCTION public.prephub_sms_complete(p_id uuid, p_status text, p_sid text, p_detail text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare q private.prephub_sms_queue;
begin
  update private.prephub_sms_queue set status=p_status,provider_id=p_sid,detail=left(p_detail,200) where id=p_id and status='working' returning * into q;
  if q.id is null then return; end if;
  insert into public.lead_communications(id,lead_id,channel,direction,provider,template_key,subject,summary,status,provider_message_id,metadata)
  values(q.id,q.lead_id,'sms','outbound','twilio',case when q.context->'dpa_journey'='true'::jsonb then 'prephub_dpa_journey_'||(q.context->>'step') else 'prephub_sms_'||q.kind end,
    (case when q.is_test then 'TEST · ' else '' end)||'PREPHUB '||q.kind||' SMS',coalesce(left(p_detail,200),''),
    case when p_status='uncertain' then 'failed' else p_status end,p_sid,jsonb_build_object('sms_queue',q.id,'test',q.is_test or private.prephub_report_cohort(q.lead_id),
      'owner_test',q.context->'owner_test'='true'::jsonb,
      'audience',case when q.context->'owner_test'='true'::jsonb then 'owner test' end)||
      case when q.context->'dpa_journey'='true'::jsonb then jsonb_build_object('journey_step',q.context->>'step') else '{}'::jsonb end)
  on conflict(id) do nothing;
end;
$function$;

