-- Derive the reporting flag from server-side configuration, never from intake JSON.
-- A single match identifies an owner test without granting cross-destination link permissions.
create function private.prephub_mark_owner_test_intake()
returns trigger language plpgsql security definer set search_path='' as $$
declare is_owner boolean;
begin
  select exists(select from private.prephub_owner_test_allowlist a
    where a.phone=private.prephub_e164(new.phone)
       or a.email=lower(btrim(new.email))
       or a.allow_aliases and lower(btrim(new.email)) ~ '^[a-z0-9.]+[+][a-z0-9._+-]+@gmail[.]com$'
          and a.email=regexp_replace(lower(btrim(new.email)),'[+][^@]+@','@')) into is_owner;
  new.assessment:=coalesce(new.assessment,'{}'::jsonb)-'owner_test';
  if is_owner and new.assessment#>>'{test_cohort,kind}' is distinct from 'fake'
    and new.assessment#>>'{manychat,is_test}' is distinct from 'true' then
    new.assessment:=new.assessment||'{"owner_test":true}'::jsonb;
  end if;
  return new;
end;
$$;
revoke all on function private.prephub_mark_owner_test_intake() from public,anon,authenticated;
create trigger prephub_mark_owner_test_intake
before insert or update of email,phone,assessment on public.prephub_leads
for each row execute function private.prephub_mark_owner_test_intake();

-- Keep historical verified owner contact pairs available when QA fixtures were archived.
insert into private.prephub_owner_test_allowlist(email,phone,channels)
select distinct regexp_replace(lower(btrim(l.email)),'[+][^@]+@','@'),
  private.prephub_e164(l.phone),array['email','sms','call']
from public.prephub_leads l join private.prephub_cohort_attempts r on r.lead_key=l.lead_id
where r.sample_no in (1,2) and r.request_id is not null
  and l.assessment#>>'{test_cohort,kind}'='owner'
  and l.assessment#>>'{test_cohort,source}'='scheduled-production-test'
  and l.assessment#>'{test_cohort,is_test}'='true'::jsonb
  and l.assessment#>>'{test_cohort,round_key}'=to_char(r.slot_at at time zone 'UTC','YYYYMMDDHH24MI')
on conflict(email) do nothing;

update public.prephub_leads l set assessment=l.assessment
where l.assessment#>>'{test_cohort,kind}' is distinct from 'fake'
  and l.assessment#>>'{manychat,is_test}' is distinct from 'true'
  and not coalesce(l.assessment->'owner_test'='true'::jsonb,false)
  and exists(select from private.prephub_owner_test_allowlist a where a.phone=private.prephub_e164(l.phone)
    or a.email=lower(btrim(l.email)) or a.allow_aliases
      and lower(btrim(l.email)) ~ '^[a-z0-9.]+[+][a-z0-9._+-]+@gmail[.]com$'
      and a.email=regexp_replace(lower(btrim(l.email)),'[+][^@]+@','@'));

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
        or (r.lead_key is null and l.nurture_track in ('dpa','prephub')
            and l.created_at>=now()-interval '2 hours'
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
     'section',coalesce(e.next_section,case when e.current_readiness_score=75 and e.slot_at is not null then 'taxes' end),
     'workshop_id',e.dpa_webinar)),'[]'::jsonb)
  from claimed q join eligible e on e.id=q.lead_id;
$$;
revoke all on function public.prephub_claim_owner_cohort_intake_sms() from public,anon,authenticated;
grant execute on function public.prephub_claim_owner_cohort_intake_sms() to service_role;


create or replace function private.prephub_report_cohort(p_lead uuid) returns boolean language sql stable set search_path='' as $$
 select exists(select from public.prephub_leads l where l.id=p_lead and (l.assessment->'owner_test'='true'::jsonb or
  (l.created_at between '2026-12-04 17:19 America/New_York'::timestamptz and '2026-12-04 20:00 America/New_York'::timestamptz
   and lower(btrim(l.email)) ~ '^drtglobal([+][a-z0-9._-]+)?@gmail[.]com$')
  or (l.assessment#>>'{test_cohort,source}'='scheduled-production-test'
   and l.assessment#>'{test_cohort,is_test}'='true'::jsonb
   and exists(select from private.prephub_cohort_attempts attempt where attempt.lead_key=l.lead_id))
 ))
$$;


-- Only expressly queued owner welcome resends may bypass the previous quiet-hours deferral.
create function public.prephub_claim_requested_owner_welcome()
returns jsonb language sql security definer set search_path='' as $$
  with due as (
    select q.id from private.prephub_sms_queue q
    join public.prephub_autopilot_snapshot l on l.id=q.lead_id
    join public.prephub_autopilot_settings cfg on cfg.id and cfg.enabled and cfg.production_released and not cfg.paused
    where q.status='queued' and q.kind='manual' and q.context->'owner_test'='true'::jsonb
      and q.event_key='owner-verified-ready:'||l.id and q.expires_at>now()
      and (q.due_at<=now() or q.detail='Recipient quiet hours')
      and q.phone=private.prephub_e164(l.phone)
      and private.prephub_owner_test_lead(l.id,'sms')
      and private.prephub_sms_can_send(l.id,q.phone)
      and exists(select from private.prephub_sms_release where activated_at<=now())
    order by q.due_at,q.id for update of q skip locked limit 5
  ), claimed as (
    update private.prephub_sms_queue q set status='working',attempted_at=now()
    from due where q.id=due.id returning q.id,q.phone,q.kind,q.is_test,q.context
  )
  select coalesce(jsonb_agg(to_jsonb(c)),'[]'::jsonb) from claimed c;
$$;
revoke all on function public.prephub_claim_requested_owner_welcome() from public,anon,authenticated;
grant execute on function public.prephub_claim_requested_owner_welcome() to service_role;
