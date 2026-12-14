update public.prephub_credit_journey_templates t
set body=approved.body, revision=t.revision+1
from (values
  ('n-day-0-3h-text','Hi {{first_name}}, it''s DPA Help Center. Your homebuyer plan is ready — credit is the only piece left. Take a look 👇
Questions? Just reply — we answer fast. Reply STOP to opt out.'),
  ('n-day-10-text','{{first_name}}, it''s DPA Help Center. One tap gets you into your PREPHUB plan — your first step takes about 5 minutes 👇
Questions? Just reply — we answer fast. Reply STOP to opt out.'),
  ('n-day-30-text','{{first_name}}, down payment assistance funds are limited each year. Your plan is saved — log in and let''s finish your credit 👇
Questions? Just reply — we answer fast. Reply STOP to opt out.'),
  ('d-day-0-3h-text','Good to see you in PREPHUB, {{first_name}} 👏 Step 1 is Gather My Three Credit Reports — about 5 minutes. Start here 👇
Questions? Just reply — we answer fast. Reply STOP to opt out.'),
  ('d-day-5-text','Quick one, {{first_name}}: how do you want to handle your credit? Our plan, your own plan, or free in PREPHUB — tap to choose 👇
Questions? Just reply — we answer fast. Reply STOP to opt out.'),
  ('d-day-30-text','{{first_name}}, down payment assistance funds are limited each year. Want to finish your credit while they''re available? 👇
Questions? Just reply — we answer fast. Reply STOP to opt out.'),
  ('a-day-3-text','{{first_name}}, our credit partner is reaching out today about your Credit Pathway 📞 Keep an eye out for the call.
Questions? Just reply — we answer fast. Reply STOP to opt out.'),
  ('a-day-21-text','{{first_name}}, your credit is in motion 💪 Anything new on your report? Log it in PREPHUB so we can see your progress.
Questions? Just reply — we answer fast. Reply STOP to opt out.'),
  ('a2-day-14-text','{{first_name}}, your plan is still saved. Tap to pick up where you left off — or switch paths, no pressure 👇
Questions? Just reply — we answer fast. Reply STOP to opt out.'),
  ('b-day-2-text','Got it, {{first_name}} — love that you''re already working on it. We''ll check back around {{check_back_date}}. Your plan stays saved in PREPHUB.
Questions? Just reply — we answer fast. Reply STOP to opt out.'),
  ('c-day-5-text','2 steps today, {{first_name}} — you''re flying 🔥 Next up: your disputes, about 10 minutes 👇
Questions? Just reply — we answer fast. Reply STOP to opt out.'),
  ('c-day-45-text','{{first_name}}, it''s been 30 days since your disputes. Pull fresh reports and see what moved 👇
Questions? Just reply — we answer fast. Reply STOP to opt out.'),
  ('c2-day-5-text','{{first_name}}, your free credit analysis is ready and waiting — it shows exactly what to fix first 👇
Questions? Just reply — we answer fast. Reply STOP to opt out.'),
  ('c2-day-30-text','{{first_name}}, down payment assistance funds are limited each year. Let''s finish your credit while they''re available 👇
Questions? Just reply — we answer fast. Reply STOP to opt out.'),
  ('q-any-day-text','Do I have to pay for the analysis? >> No — My Free Homebuyer Credit Analysis is free in PREPHUB and takes about 2 minutes. Here''s your link 👇'),
  ('o-any-day-text','You''re unsubscribed from DPA Help Center texts. No more texts. Reply START to rejoin.'),
  ('o-any-day-text-2','Sorry I missed you, {{first_name}} — it''s Daisy with DPA Help Center. Here''s what I was calling about 👇
Questions? Just reply — we answer fast. Reply STOP to opt out.'),
  ('handoff-100-text','{{first_name}}, you did it 🎉 Your readiness score just hit 100%. Next step: start your application 👇
Questions? Just reply — we answer fast. Reply STOP to opt out.')
) as approved(id,body)
where t.id=approved.id and t.channel='text' and t.body is distinct from approved.body;

update private.credit_journey_release set enabled_at=null where enabled_at is not null;
update private.prephub_live_sequence set enabled=true where not enabled;
select cron.alter_job(jobid,active:=true) from cron.job
where jobname='prephub-live-spot-reminder-sms' and not active;

create table private.prephub_credit_sms_links (
  code_hash bytea primary key,
  kind text not null check(kind in ('p','a')),
  destination text not null,
  expires_at timestamptz not null default now()+interval '14 days'
);
revoke all on private.prephub_credit_sms_links from public,anon,authenticated;

create function public.prephub_credit_sms_mint(p_destination text)
returns text language plpgsql security definer set search_path='' as $$
declare
  code text:=translate(encode(extensions.gen_random_bytes(16),'base64'),'+/=','-_');
  kind text;
begin
  kind:=case
    when p_destination ~ '^https://www[.]dpahelpcenter[.]com/prephub/open[.]html[?][^#]*#[A-Za-z0-9_%.-]+$' then 'p'
    when p_destination ~ '^https://www[.]dpahelpcenter[.]com/application/([?][^#]*)?#entry=[A-Za-z0-9_%.-]+$' then 'a'
  end;
  if kind is null or length(p_destination)>850 then raise exception 'Unsupported short SMS destination'; end if;
  delete from private.prephub_credit_sms_links where expires_at<=now();
  insert into private.prephub_credit_sms_links(code_hash,kind,destination)
    values(extensions.digest(code,'sha256'),kind,p_destination);
  return 'https://www.dpahelpcenter.com/s/'||kind||'/#'||code;
end;
$$;

create function public.prephub_credit_sms_open(p_kind text,p_code text)
returns text language sql stable security definer set search_path='' as $$
  select destination from private.prephub_credit_sms_links
  where kind=p_kind and p_code ~ '^[A-Za-z0-9_-]{22}$'
    and code_hash=extensions.digest(p_code,'sha256') and expires_at>now()
$$;
revoke all on function public.prephub_credit_sms_mint(text),public.prephub_credit_sms_open(text,text) from public,anon,authenticated;
grant execute on function public.prephub_credit_sms_mint(text) to service_role;
grant execute on function public.prephub_credit_sms_open(text,text) to anon,service_role;

create or replace function private.prephub_pause_legacy_test_sms()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  -- Reign authorized these two messages to his own opted-in phone. Keep every other legacy test paused.
  if new.is_test and new.kind='manual' and new.phone='+16892828783'
    and new.context->>'template_id' in ('n-day-0-3h-text','handoff-100-text')
    and new.event_key=(case when new.context->>'credit_qa_sender'='tollfree_approved' then 'reign-credit-qa-approved-dec14-'
      when new.context->>'credit_qa_sender'='a2p_short' and new.context->>'template_id'='n-day-0-3h-text' then 'reign-credit-qa-short-dec14-'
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

create function public.prephub_credit_qa_queue_approved_texts()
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
  select target,'+16892828783','reign-credit-qa-approved-dec14-'||piece.id,'manual','queued',
    now(),least(now()+interval '15 minutes',deadline),true,
    jsonb_build_object('credit_qa_text',true,'credit_qa_sender','tollfree_approved','owner_test',true,'template_id',piece.id)
  from (values ('n-day-0-3h-text'),('handoff-100-text')) piece(id)
  on conflict(event_key) do nothing;
  get diagnostics added=row_count;
  return added;
end;
$$;

create function public.prephub_credit_qa_claim_approved_texts()
returns jsonb language sql security definer set search_path='' as $$
  with due as (
    select j.id from private.prephub_sms_queue j
    join public.prephub_leads l on l.id=j.lead_id
    join private.credit_journey_qa_handoff fixture on fixture.lead_id=j.lead_id
    where j.event_key in ('reign-credit-qa-approved-dec14-n-day-0-3h-text','reign-credit-qa-approved-dec14-handoff-100-text')
      and j.kind='manual' and j.is_test and j.context->'credit_qa_text'='true'::jsonb
      and j.context->>'credit_qa_sender'='tollfree_approved'
      and j.phone='+16892828783' and lower(trim(l.email))='drtglobal+prep1213@gmail.com'
      and private.prephub_report_cohort(j.lead_id) and fixture.expires_at>now()
      and j.status='queued' and j.due_at<=now() and j.expires_at>now()
      and private.prephub_sms_can_send(j.lead_id,j.phone)
      and exists(select 1 from private.prephub_sms_release where activated_at<=now())
      and not exists(select 1 from private.credit_journey_release where enabled_at is not null)
    order by j.event_key desc limit 2 for update of j skip locked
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

revoke all on function public.prephub_credit_qa_queue_approved_texts(),public.prephub_credit_qa_claim_approved_texts() from public,anon,authenticated;
grant execute on function public.prephub_credit_qa_queue_approved_texts(),public.prephub_credit_qa_claim_approved_texts() to service_role;
