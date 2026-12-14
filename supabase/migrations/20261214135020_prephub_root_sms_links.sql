create table private.prephub_sms_root_links (
  code text not null check (code ~ '^[A-Z2-9]{5}$'),
  kind text not null check (kind in ('p','a','l')),
  lead_id uuid not null,
  recipient text not null,
  destination text not null,
  expires_at timestamptz not null,
  primary key (code,recipient)
);
revoke all on private.prephub_sms_root_links from public,anon,authenticated;

create function public.prephub_sms_root_mint(p_destination text,p_lead uuid default null,p_spot_job uuid default null,p_live_job uuid default null,p_template text default null)
returns text language plpgsql security definer set search_path='' as $$
declare
  item text:=p_template;
  recipient_email text;
  code text;
  kind text;
  target uuid:=p_lead;
  release_at timestamptz;
begin
  kind:=case
    when p_destination ~ '^https://www[.]dpahelpcenter[.]com/prephub/open[.]html[?][^#]*#[A-Za-z0-9_%.-]+$' then 'p'
    when p_destination ~ '^https://www[.]dpahelpcenter[.]com/application/([?][^#]*)?#entry=[A-Za-z0-9_%.-]+$' then 'a'
    when p_destination ~ '^https://www[.]dpahelpcenter[.]com/webinar/live/[?]id=[A-Za-z0-9-]+#invite=[A-Za-z0-9_.%-]+$' then 'l'
    when p_destination ~ '^https://fklchtsxahepzfzgcqdp[.]supabase[.]co/functions/v1/prephub-live-sequence[?]action=join&token=[a-f0-9-]{36}[.][a-f0-9]{64}$' then 'l'
  end;
  if num_nonnulls(p_lead,p_spot_job,p_live_job)<>1 then raise exception 'One SMS recipient reference is required'; end if;
  if p_live_job is not null then
    if kind is distinct from 'l' then raise exception 'Invalid PREPHUB Live SMS link'; end if;
    select lead_id,(event_date+1)::timestamp at time zone 'America/New_York',piece into target,release_at,item
      from private.prephub_live_deliveries where id=p_live_job and channel='sms';
  end if;
  if p_spot_job is not null then
    if p_lead is not null or kind is distinct from 'l' then raise exception 'Invalid PREPHUB Live SMS link'; end if;
    select lead_id,event_at,piece into target,release_at,item from private.prephub_live_spot_sms where id=p_spot_job;
  end if;
  select lower(trim(email)) into recipient_email from public.prephub_leads where id=target;
  if kind is null or nullif(recipient_email,'') is null or length(p_destination)>850 then
    raise exception 'Unsupported root SMS destination';
  end if;
  select routes.code into code
  from (values
    ('n-day-0-3h-text','PLAN2','p'),
    ('n-day-10-text','PLAN3','p'),
    ('n-day-30-text','PLAN4','p'),
    ('d-day-0-3h-text','STEP2','p'),
    ('d-day-5-text','PATH2','p'),
    ('d-day-30-text','PATH3','p'),
    ('a-day-3-text','PROG2','p'),
    ('a-day-21-text','PROG3','p'),
    ('a2-day-14-text','PLAN5','p'),
    ('b-day-2-text','PLAN6','p'),
    ('c-day-5-text','STEP3','p'),
    ('c-day-45-text','PROG4','p'),
    ('c2-day-5-text','STEP4','p'),
    ('c2-day-30-text','PLAN7','p'),
    ('q-any-day-text','STEP5','p'),
    ('o-any-day-text-2','PLAN8','p'),
    ('handoff-100-text','GA3LT','a'),
    ('tomorrowSms','LIVE2','l'),
    ('hourSms','LIVE3','l'),
    ('quarterSms','LIVE4','l'),
    ('one_hour','LIVE5','l'),
    ('five_minutes','LIVE6','l')
  ) routes(template,code,category) where routes.template=item and routes.category=kind;
  if code is null then raise exception 'No root SMS page for the template'; end if;

  insert into private.prephub_sms_root_links(code,kind,lead_id,recipient,destination,expires_at)
    values(code,kind,target,recipient_email,p_destination,
      case when kind='l' then coalesce(release_at,now()+interval '2 days')+interval '12 hours' else now()+interval '14 days' end)
    on conflict on constraint prephub_sms_root_links_pkey do update
      set lead_id=excluded.lead_id,destination=excluded.destination,expires_at=excluded.expires_at;
  return 'dpahelpcenter.com/'||code;
end;
$$;

create function public.prephub_sms_root_open(p_code text)
returns text language sql stable security definer set search_path='' as $$
  select r.destination
  from private.prephub_sms_root_links r
  join public.prephub_leads l on l.id=r.lead_id
  join auth.users u on u.id=auth.uid() and u.email_confirmed_at is not null
  where r.code=p_code and r.expires_at>now()
    and r.recipient=lower(trim(u.email)) and lower(trim(l.email))=r.recipient
$$;

revoke all on function public.prephub_sms_root_mint(text,uuid,uuid,uuid,text),public.prephub_sms_root_open(text) from public,anon,authenticated;
grant execute on function public.prephub_sms_root_mint(text,uuid,uuid,uuid,text) to service_role;
grant execute on function public.prephub_sms_root_open(text) to authenticated;

create or replace function private.prephub_pause_legacy_test_sms()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  -- Reign authorized these two messages to his own opted-in phone. Keep every other legacy test paused.
  if new.is_test and new.kind='manual' and new.phone='+16892828783'
    and new.context->>'template_id' in ('n-day-0-3h-text','handoff-100-text')
    and new.event_key=(case when new.context->>'credit_qa_sender'='tollfree_root' and new.context->>'template_id'='handoff-100-text' then 'reign-credit-qa-root-dec14-'
      when new.context->>'credit_qa_sender'='tollfree_approved' then 'reign-credit-qa-approved-dec14-'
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

create function public.prephub_credit_qa_queue_root_done()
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
  select target,'+16892828783','reign-credit-qa-root-dec14-'||piece.id,'manual','queued',
    now(),least(now()+interval '15 minutes',deadline),true,
    jsonb_build_object('credit_qa_text',true,'credit_qa_sender','tollfree_root','owner_test',true,'template_id',piece.id)
  from (values ('handoff-100-text')) piece(id)
  on conflict(event_key) do nothing;
  get diagnostics added=row_count;
  return added;
end;
$$;

create function public.prephub_credit_qa_claim_root_done()
returns jsonb language sql security definer set search_path='' as $$
  with due as (
    select j.id from private.prephub_sms_queue j
    join public.prephub_leads l on l.id=j.lead_id
    join private.credit_journey_qa_handoff fixture on fixture.lead_id=j.lead_id
    where j.event_key='reign-credit-qa-root-dec14-handoff-100-text'
      and j.kind='manual' and j.is_test and j.context->'credit_qa_text'='true'::jsonb
      and j.context->>'credit_qa_sender'='tollfree_root'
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

revoke all on function public.prephub_credit_qa_queue_root_done(),public.prephub_credit_qa_claim_root_done() from public,anon,authenticated;
grant execute on function public.prephub_credit_qa_queue_root_done(),public.prephub_credit_qa_claim_root_done() to service_role;
