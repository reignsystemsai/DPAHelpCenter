update public.prephub_credit_journey_templates t
set body=shortened.body,revision=t.revision+1
from (values
  ('n-day-0-3h-text','Your PREPHUB plan is ready. Open it to take your first credit step:'),
  ('n-day-10-text','Your first PREPHUB credit step takes about 5 minutes. Get started here:'),
  ('n-day-30-text','Down payment assistance funds are limited. Open your saved plan to keep working on credit:'),
  ('d-day-0-3h-text','Start step 1 in PREPHUB: Gather your three credit reports in about 5 minutes:'),
  ('d-day-5-text','Pick a credit path: a plan from our team, your own plan, or free tools in PREPHUB:'),
  ('d-day-30-text','Down payment assistance funds are limited. Choose your next credit step:'),
  ('a-day-3-text','Our credit partner is reaching out today about your plan. Track your progress:'),
  ('a-day-21-text','Any changes on your credit report? Log your progress in PREPHUB:'),
  ('a2-day-14-text','Your credit plan is saved. Pick up where you left off or choose a different path:'),
  ('b-day-2-text','We''ll check back around {{check_back_date}}. Your credit plan is saved in PREPHUB:'),
  ('c-day-5-text','Ready for step 3? Start your disputes in PREPHUB in about 10 minutes:'),
  ('c-day-45-text','It has been 30 days since your disputes. Pull fresh reports and check your progress:'),
  ('c2-day-5-text','Your free homebuyer credit analysis is ready. See what to work on first:'),
  ('c2-day-30-text','Down payment assistance funds are limited. Take your next credit step:'),
  ('q-any-day-text','Your homebuyer credit analysis is free in PREPHUB and takes about 2 minutes:'),
  ('o-any-day-text','You''re unsubscribed from DPA Help Center texts. Reply START to rejoin.'),
  ('o-any-day-text-2','Daisy here. I missed you on the phone. Find your next PREPHUB step here:'),
  ('handoff-100-text','Your readiness score just hit 100%. Next: start your application.')
) as shortened(id,body)
where t.id=shortened.id and t.channel='text' and t.body is distinct from shortened.body;

update private.credit_journey_release set enabled_at=null where enabled_at is not null;
update private.prephub_live_sequence set sms_released=false where sms_released;
select cron.alter_job(jobid,active:=false) from cron.job
where jobname='prephub-live-spot-reminder-sms' and active;

create or replace function private.prephub_pause_legacy_test_sms()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  -- Reign authorized these two messages to his own opted-in phone. Keep every other legacy test paused.
  if new.is_test and new.kind='manual' and new.phone='+16892828783'
    and new.context->>'template_id' in ('n-day-0-3h-text','handoff-100-text')
    and new.event_key=(case when new.context->>'credit_qa_sender'='a2p_short' and new.context->>'template_id'='n-day-0-3h-text' then 'reign-credit-qa-short-dec14-'
      when new.context->>'credit_qa_sender'='a2p' then 'reign-credit-qa-a2p-dec14-'
      else 'reign-credit-qa-dec14-' end) || (new.context->>'template_id')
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

create function public.prephub_credit_qa_queue_short_welcome()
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
  select target,'+16892828783','reign-credit-qa-short-dec14-'||piece.id,'manual','queued',
    now(),least(now()+interval '15 minutes',deadline),true,
    jsonb_build_object('credit_qa_text',true,'credit_qa_sender','a2p_short','owner_test',true,'template_id',piece.id)
  from (values ('n-day-0-3h-text')) piece(id)
  on conflict(event_key) do nothing;
  get diagnostics added=row_count;
  return added;
end;
$$;

create function public.prephub_credit_qa_claim_short_welcome()
returns jsonb language sql security definer set search_path='' as $$
  with due as (
    select j.id from private.prephub_sms_queue j
    join public.prephub_leads l on l.id=j.lead_id
    join private.credit_journey_qa_handoff fixture on fixture.lead_id=j.lead_id
    where j.event_key='reign-credit-qa-short-dec14-n-day-0-3h-text'
      and j.kind='manual' and j.is_test and j.context->'credit_qa_text'='true'::jsonb
      and j.context->>'credit_qa_sender'='a2p_short'
      and j.phone='+16892828783' and lower(trim(l.email))='drtglobal+prep1213@gmail.com'
      and private.prephub_report_cohort(j.lead_id) and fixture.expires_at>now()
      and j.status='queued' and j.due_at<=now() and j.expires_at>now()
      and private.prephub_sms_can_send(j.lead_id,j.phone)
      and exists(select 1 from private.prephub_sms_release where activated_at<=now())
      and not exists(select 1 from private.credit_journey_release where enabled_at is not null)
    order by j.event_key desc limit 1 for update of j skip locked
  ), claimed as (
    update private.prephub_sms_queue j set status='working',attempted_at=now()
      from due where j.id=due.id returning j.*
  )
  select coalesce(jsonb_agg(to_jsonb(j)||jsonb_build_object('first_name',l.first_name,'email',l.email,
    'state',l.nurture_state,'assessment',l.assessment,'zip',l.zip,'test_run',true,
    'template_id',j.context->>'template_id','readiness_score',l.current_readiness_score) order by
      (j.context->>'template_id'='handoff-100-text')), '[]'::jsonb)
  from claimed j join public.prephub_leads l on l.id=j.lead_id
$$;

revoke all on function public.prephub_credit_qa_queue_short_welcome(),public.prephub_credit_qa_claim_short_welcome() from public,anon,authenticated;
grant execute on function public.prephub_credit_qa_queue_short_welcome(),public.prephub_credit_qa_claim_short_welcome() to service_role;
