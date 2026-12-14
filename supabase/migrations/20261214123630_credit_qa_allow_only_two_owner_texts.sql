create or replace function private.prephub_pause_legacy_test_sms()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  -- Reign authorized these two messages to his own opted-in phone. Keep every other legacy test paused.
  if new.is_test and new.kind='manual' and new.phone='+16892828783'
    and new.event_key in ('reign-credit-qa-dec14-n-day-0-3h-text','reign-credit-qa-dec14-handoff-100-text')
    and new.event_key='reign-credit-qa-dec14-'||(new.context->>'template_id')
    and new.context->'credit_qa_text'='true'::jsonb
    and new.expires_at>now() and new.expires_at<=timestamptz '2026-12-14 20:00 America/New_York'
    and private.prephub_sms_can_send(new.lead_id,new.phone)
    and not exists(select 1 from private.credit_journey_release where enabled_at is not null)
    and exists(select 1 from private.credit_journey_qa_handoff q join public.prephub_leads l on l.id=q.lead_id
      where q.lead_id=new.lead_id and q.expires_at>now()
        and lower(trim(l.email))='drtglobal+prep1213@gmail.com' and private.prephub_report_cohort(q.lead_id))
  then
    return new;
  end if;
  if new.status in ('queued','working') and (tg_op='INSERT' or new.status='queued') and (
    new.is_test or new.context->>'owner_test'='true'
    or new.context->>'requested_routing_test'='true'
    or new.event_key like 'owner-cohort-intake:%'
    or private.prephub_stopped_test_lead(new.lead_id)
  ) then
    new.status:='canceled';
    new.detail:='Owner paused legacy test outreach';
  end if;
  return new;
end;
$$;

create or replace function public.prephub_credit_qa_queue_texts()
returns integer language plpgsql security definer set search_path='' as $$
declare
  target uuid;
  added integer;
  deadline constant timestamptz := '2026-12-14 20:00 America/New_York';
begin
  if exists(select 1 from private.credit_journey_release where enabled_at is not null) then
    raise exception 'Credit Journey real-lead delivery must be off';
  end if;
  select q.lead_id into target from private.credit_journey_qa_handoff q
  join public.prephub_leads l on l.id=q.lead_id
  where q.expires_at>now() and lower(trim(l.email))='drtglobal+prep1213@gmail.com'
    and private.prephub_report_cohort(q.lead_id)
    and private.prephub_sms_can_send(q.lead_id,'+16892828783');
  if target is null then raise exception 'Consent-verified Reign test phone unavailable'; end if;
  -- Reign requested immediate delivery to his own explicitly consented QA phone on Dec 14.
  if timezone('America/New_York',now())::date<>date '2026-12-14' or now()>=deadline then
    raise exception 'The one-time owner test authorization has expired';
  end if;

  insert into private.prephub_sms_queue(lead_id,phone,event_key,kind,status,due_at,expires_at,is_test,context)
  select target,'+16892828783','reign-credit-qa-dec14-'||piece.id,'manual','queued',
    now(),least(now()+interval '15 minutes',deadline),true,
    jsonb_build_object('credit_qa_text',true,'owner_test',true,'template_id',piece.id)
  from (values ('n-day-0-3h-text'),('handoff-100-text')) piece(id)
  on conflict(event_key) do update
    set status='queued',due_at=excluded.due_at,expires_at=excluded.expires_at,detail=null
  where prephub_sms_queue.status='canceled' and prephub_sms_queue.attempted_at is null
    and prephub_sms_queue.provider_id is null and prephub_sms_queue.is_test
    and prephub_sms_queue.phone=excluded.phone and prephub_sms_queue.lead_id=excluded.lead_id
    and prephub_sms_queue.context=excluded.context
    and prephub_sms_queue.detail='Owner paused legacy test outreach';
  get diagnostics added=row_count;
  return added;
end;
$$;
