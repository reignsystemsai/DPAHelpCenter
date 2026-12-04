create function public.prephub_claim_owner_cohort_intake_sms()
returns jsonb language sql security definer set search_path='' as $$
  with eligible as (
    select l.id, l.first_name, l.current_readiness_score, l.nurture_state, l.next_section,
      l.assessment, r.slot_at, a.dpa_webinar
    from private.prephub_cohort_attempts r
    join public.prephub_autopilot_snapshot l on l.lead_id=r.lead_key
    cross join public.prephub_autopilot_settings a
    where a.id and a.enabled and a.production_released and not a.paused
      and exists(select from private.prephub_sms_release where activated_at is not null)
      and r.slot_at >= timestamptz '2026-12-04 18:30 America/New_York'
      and extract(isodow from now() at time zone 'America/New_York') <> 7
      and r.slot_at between now()-interval '2 hours' and now()+interval '10 minutes'
      and (now() at time zone 'America/New_York')::time >= time '09:00'
      and (now() at time zone 'America/New_York')::time < time '20:00'
      and r.sample_no in (1,2)
      and l.email=case r.sample_no when 1 then 'drtglobal+doug100@gmail.com' else 'drtglobal+doug75@gmail.com' end
      and l.current_readiness_score=case r.sample_no when 1 then 100 else 75 end
      and private.prephub_e164(l.phone)='+16892828783'
      and l.assessment#>>'{test_cohort,source}'='scheduled-production-test'
      and l.assessment#>>'{test_cohort,kind}'='owner'
      and l.assessment#>'{test_cohort,is_test}'='true'::jsonb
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

create function private.prephub_owner_cohort_sms_results(p_slot timestamptz)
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

create function private.prephub_owner_cohort_sms_metrics()
returns trigger language plpgsql set search_path='' as $$
begin
  new.metrics:=new.metrics||jsonb_build_object('owner_cohort_sms',private.prephub_owner_cohort_sms_results(new.slot_at));
  return new;
end;
$$;
create trigger prephub_owner_cohort_sms_metrics before insert on public.prephub_half_hour_reports
for each row execute function private.prephub_owner_cohort_sms_metrics();

create function private.prephub_owner_cohort_sms_report()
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
create trigger prephub_owner_cohort_sms_report before insert on public.prephub_audit_outbox
for each row execute function private.prephub_owner_cohort_sms_report();

create function public.prephub_intake_sms_details(p_job uuid)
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
    and (q.kind<>'manual' or q.is_test and q.context->'owner_cohort_intake'='true'::jsonb and q.phone='+16892828783')
    and private.prephub_sms_can_send(l.id,q.phone);
$$;
revoke all on function public.prephub_intake_sms_details(uuid) from public,anon,authenticated;
grant execute on function public.prephub_intake_sms_details(uuid) to service_role;
