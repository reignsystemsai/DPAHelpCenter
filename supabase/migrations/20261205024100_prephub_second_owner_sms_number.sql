-- Owner identity is recognized independently on each approved destination.
create table private.prephub_owner_test_sms_numbers (
  phone text primary key check (phone ~ '^[+]1[2-9][0-9]{2}[2-9][0-9]{6}$'),
  automatic_intake_from timestamptz not null default '-infinity'
);
alter table private.prephub_owner_test_sms_numbers enable row level security;
revoke all on private.prephub_owner_test_sms_numbers from public,anon,authenticated;
insert into private.prephub_owner_test_sms_numbers(phone,automatic_intake_from)
values ('+13055189384','2026-12-04 21:38 America/New_York');

CREATE OR REPLACE FUNCTION private.prephub_owner_test_contact(p_email text, p_phone text, p_channel text)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select (p_channel='sms' and exists(select from private.prephub_owner_test_sms_numbers n where n.phone=private.prephub_e164(p_phone))) or exists(select from private.prephub_owner_test_allowlist a
    cross join lateral (select lower(btrim(p_email)) as email) candidate
    where p_channel=any(a.channels) and (
      p_channel='sms' and a.phone=private.prephub_e164(p_phone)
      or p_channel in ('email','call') and (p_channel='email' or a.phone=private.prephub_e164(p_phone))
        and (candidate.email=a.email or a.allow_aliases
          and candidate.email ~ '^[a-z0-9.]+[+][a-z0-9._+-]+@gmail[.]com$'
          and regexp_replace(candidate.email,'[+][^@]+@','@')=a.email)));
$function$;

CREATE OR REPLACE FUNCTION public.prephub_claim_owner_cohort_intake_sms()
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with eligible as (
    select l.id, l.first_name, l.current_readiness_score, l.nurture_state, l.next_section,
      l.assessment,r.slot_at,a.dpa_webinar,private.prephub_e164(l.phone) as destination
    from public.prephub_autopilot_snapshot l
    left join private.prephub_cohort_attempts r on l.lead_id=r.lead_key
    cross join public.prephub_autopilot_settings a
    where a.id and a.enabled and a.production_released and not a.paused
      and exists(select from private.prephub_sms_release where activated_at<=now())
      and private.prephub_owner_test_lead(l.id,'sms')
      and ((r.slot_at between now()-interval '2 hours' and now()+interval '10 minutes'
            and l.current_readiness_score=case r.sample_no when 1 then 100 else 75 end)
        or (r.lead_key is null and l.nurture_track in ('dpa','prephub')
            and (l.created_at>=now()-interval '2 hours'
              or exists(select from private.prephub_owner_test_sms_numbers n
                where n.phone=private.prephub_e164(l.phone)
                  and l.created_at between n.automatic_intake_from and n.automatic_intake_from+interval '10 minutes'
                  and l.created_at>=now()-interval '24 hours'))
            and not exists(select from private.prephub_sms_queue q where q.lead_id=l.id
              and q.event_key='owner-verified-ready:'||l.id and q.status in ('queued','working','sent','uncertain'))))
      and private.prephub_sms_can_send(l.id,private.prephub_e164(l.phone))
      and not exists(select from private.prephub_owner_test_sms_numbers n
        where n.phone=private.prephub_e164(l.phone) and l.created_at<n.automatic_intake_from)
      and not exists(select from private.prephub_sms_queue j where j.lead_id=l.id
        and j.event_key='dpa-journey:ready:'||l.id and j.status in ('working','sent','uncertain'))
      and not exists(select from private.prephub_sms_threads t where t.lead_id=l.id and t.pending_since is not null)
  ), claimed as (
    insert into private.prephub_sms_queue(lead_id,phone,event_key,kind,status,due_at,expires_at,attempted_at,is_test,context)
    select id,destination,'owner-cohort-intake:'||id,'manual','working',now(),now()+interval '15 minutes',now(),true,
      jsonb_build_object('owner_cohort_intake',true,'owner_test',true,'round',slot_at,'score',current_readiness_score)
    from eligible on conflict(event_key) do nothing returning id,lead_id,phone,kind,is_test,context
  )
  select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'lead_id',q.lead_id,'phone',q.phone,'kind',q.kind,'is_test',q.is_test,
     'context',q.context,'first_name',e.first_name,'state',e.nurture_state,'score',e.current_readiness_score,
     'section',coalesce(e.next_section,case when e.current_readiness_score=75 and e.slot_at is not null then 'taxes' end),
     'workshop_id',e.dpa_webinar)),'[]'::jsonb)
  from claimed q join eligible e on e.id=q.lead_id;
$function$;

CREATE OR REPLACE FUNCTION public.prephub_intake_sms_details(p_job uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
      and q.phone=private.prephub_e164(l.phone) and private.prephub_owner_test_lead(l.id,'sms')
      and s.enabled and s.production_released and not s.paused
      and exists(select from private.prephub_sms_release where activated_at<=now()))
    and private.prephub_sms_can_send(l.id,q.phone);
$function$;

CREATE OR REPLACE FUNCTION public.prephub_owner_cohort_journey_cap_exempt(p_lead uuid, p_channel text, p_job uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select private.prephub_owner_test_lead(p_lead,p_channel) and (
    p_channel='email' and exists(select from public.prephub_audit_outbox o
      where o.id=p_job and o.lead_id=p_lead and o.channel='email' and o.status='sending'
        and o.event_key=private.prephub_dpa_journey_event_key(p_lead,o.content))
    or p_channel='sms'
      and exists(select from private.prephub_sms_queue q
        where q.id=p_job and q.lead_id=p_lead and q.status='working' and private.prephub_sms_can_send(p_lead,q.phone)
          and private.prephub_owner_test_contact(null,q.phone,'sms')
          and q.context->'dpa_journey'='true'::jsonb
          and (q.context->>'step'='application_submitted' or not exists(
            select from public.lead_communications c where c.lead_id=q.lead_id and c.channel='email'
              and c.direction='inbound' and c.occurred_at>now()-interval '30 days'))
          and q.event_key=private.prephub_dpa_journey_event_key(p_lead,q.context->>'step')));
$function$;

CREATE OR REPLACE FUNCTION public.prephub_sms_owner_receipt_allowed(p_sid text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select p_sid ~ '^SM[0-9A-Fa-f]{32}$' and (
    exists(select from private.prephub_sms_queue q where q.provider_id=p_sid and private.prephub_owner_test_contact(null,q.phone,'sms'))
    or exists(select from public.prephub_audit_outbox o where o.provider_id=p_sid and o.channel='sms')
  );
$function$;

create or replace function private.prephub_mark_owner_test_intake()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  new.assessment:=coalesce(new.assessment,'{}'::jsonb)-'owner_test';
  if (private.prephub_owner_test_contact(new.email,new.phone,'sms') or private.prephub_owner_test_contact(new.email,new.phone,'email'))
    and new.assessment#>>'{test_cohort,kind}' is distinct from 'fake'
    and new.assessment#>>'{manychat,is_test}' is distinct from 'true' then
    new.assessment:=new.assessment||'{"owner_test":true}'::jsonb;
  end if;
  return new;
end;
$$;
