create table if not exists private.prephub_sms_release (
  singleton boolean primary key default true check (singleton),
  activated_at timestamptz
);
insert into private.prephub_sms_release(singleton) values(true) on conflict do nothing;
create table if not exists private.prephub_sms_queue (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.prephub_leads(id) on delete cascade,
  phone text not null,
  event_key text not null unique,
  kind text not null check (kind in ('welcome','step','live','callback')),
  due_at timestamptz not null,
  expires_at timestamptz not null,
  status text not null default 'queued' check(status in ('queued','working','sent','failed','uncertain','canceled')),
  attempted_at timestamptz,
  provider_id text unique,
  is_test boolean not null default false,
  registration_id uuid,
  detail text
);
create index if not exists prephub_sms_due on private.prephub_sms_queue(status,due_at);
create index if not exists prephub_sms_phone_recent on private.prephub_sms_queue(phone,attempted_at desc);
create table if not exists private.prephub_sms_suppression (
  phone text primary key,
  stopped boolean not null,
  updated_at timestamptz not null default now()
);
create table if not exists private.prephub_sms_receipts (
  sid text primary key,
  phone text not null,
  kind text not null,
  received_at timestamptz not null default now()
);

create or replace function public.prephub_sms_config() returns jsonb
language sql stable security definer set search_path to '' as $$
  select jsonb_build_object(
    'service',(select decrypted_secret from vault.decrypted_secrets where name='TWILIO_MESSAGING_SERVICE_SID' limit 1),
    'worker',(select decrypted_secret from vault.decrypted_secrets where name='prephub_autopilot_worker' limit 1)
  );
$$;

create or replace function private.prephub_sms_can_send(p_lead uuid,p_phone text)
returns boolean language sql stable set search_path to '' as $$
  select not exists(select 1 from private.prephub_sms_suppression where phone=p_phone and stopped)
    and public.prephub_outreach_access(p_phone,'sms')
    and exists(select 1 from public.prephub_autopilot_snapshot l where l.id=p_lead
      and private.prephub_e164(l.phone)=p_phone and private.prephub_e164(l.assessment #>> '{sms_consent,phone}')=p_phone
      and l.assessment #> '{sms_consent,opted_in}'='true'::jsonb
      and l.assessment #>> '{sms_consent,disclosure_version}'='2026-12-01'
      and l.assessment #>> '{sms_consent,capture_method}'='optional_web_checkbox'
      and l.assessment #>> '{sms_consent,received_at}' is not null
      and l.archived_at is null and l.deleted_at is null and l.purging_at is null
      and coalesce(l.assessment #>> '{manychat,is_test}','false')<>'true');
$$;

create or replace function public.prephub_sms_claim() returns jsonb
language plpgsql security definer set search_path to '' as $$
declare released timestamptz;
begin
  select activated_at into released from private.prephub_sms_release;
  if released is null or not pg_try_advisory_xact_lock(59209021) then return '[]'::jsonb; end if;
  update private.prephub_sms_queue set status='canceled',detail='Expired before delivery' where status='queued' and expires_at<=now();
  with permitted as (
    select l.*,private.prephub_e164(l.phone) as sms_phone
    from public.prephub_autopilot_snapshot l
    where l.assessment #> '{sms_consent,opted_in}'='true'::jsonb and private.prephub_e164(l.phone)<>'+16892828783'
      and private.prephub_sms_can_send(l.id,private.prephub_e164(l.phone))
  ), candidates as (
    select l.id,l.sms_phone,'welcome:'||l.id as event_key,'welcome' as kind,l.created_at as due_at,l.created_at+interval '1 day' as expires_at,null::uuid as registration_id
    from permitted l where l.created_at>=released and l.created_at>now()-interval '1 day' and l.nurture_track='prephub'
    union all
    select l.id,l.sms_phone,'missed:'||c.id,'step',c.updated_at,c.updated_at+interval '1 day',null::uuid
    from permitted l join public.daisy_crm_actions c on c.lead_id=l.id
    where c.kind='call' and (c.result->>'call_status'='no-answer' or c.result->>'outcome'='voicemail')
      and c.updated_at>=greatest(released,now()-interval '1 day') and l.nurture_track='prephub'
    union all
    select l.id,l.sms_phone,'stall:'||l.id||':'||l.next_section||':'||
      extract(epoch from greatest(l.created_at,l.last_seen_at,l.section_completed_at))::bigint::text,
      'step',greatest(l.created_at,l.last_seen_at,l.section_completed_at)+interval '3 days',now()+interval '3 days',null::uuid
    from permitted l where l.nurture_track='prephub' and l.next_section is not null and l.claimed_at is not null
      and greatest(l.created_at,l.last_seen_at,l.section_completed_at)<=now()-interval '3 days'
      and greatest(l.created_at,l.last_seen_at,l.section_completed_at)>=released
    union all
    select l.id,l.sms_phone,'live:'||r.id,'live',r.session_at-interval '1 hour',r.session_at,r.id
    from permitted l join public.webinar_registrations r on r.lead_id=l.id
    where r.source='prephub-live' and r.session_at>now() and r.session_at<=now()+interval '1 hour'
      and (r.session_at at time zone 'America/New_York')::time=time '19:00'
      and r.tracking #> '{webinar_sms_opt_in}'='true'::jsonb and private.prephub_e164(r.phone)=l.sms_phone
  )
  insert into private.prephub_sms_queue(lead_id,phone,event_key,kind,due_at,expires_at,registration_id) select * from candidates
  on conflict(event_key) do nothing;

  return (
    with due as (
      select distinct on (q.phone) q.id,q.due_at from private.prephub_sms_queue q
      where q.status='queued' and not q.is_test and q.due_at<=now() and q.expires_at>now()
        and not exists(select 1 from private.prephub_sms_queue recent where recent.phone=q.phone and not recent.is_test
          and recent.status in ('working','sent','uncertain') and recent.attempted_at>now()-interval '3 days')
      order by q.phone,case q.kind when 'live' then 0 when 'welcome' then 1 else 2 end,q.due_at,q.id
    ), claimed as (
      update private.prephub_sms_queue q set status='working',attempted_at=now()
      where q.id in (select id from due order by due_at,id limit 5) returning q.*
    )
    select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'phone',q.phone,'kind',q.kind,'first_name',l.first_name,
      'zip',l.zip,'state',l.nurture_state,'timezone',l.assessment->>'timezone')),'[]'::jsonb)
    from claimed q join public.prephub_autopilot_snapshot l on l.id=q.lead_id
  );
end;
$$;

create or replace function public.prephub_sms_eligible(p_id uuid) returns boolean
language sql stable security definer set search_path to '' as $$
  select exists(select 1 from private.prephub_sms_queue q join public.prephub_autopilot_snapshot l on l.id=q.lead_id
    where q.id=p_id and q.status='working' and q.expires_at>now() and not q.is_test
      and exists(select 1 from private.prephub_sms_release where activated_at is not null)
      and private.prephub_sms_can_send(q.lead_id,q.phone)
      and (q.kind='live' or l.nurture_track='prephub')
      and (q.kind<>'live' or exists(select 1 from public.webinar_registrations r where r.id=q.registration_id
        and r.lead_id=q.lead_id and r.source='prephub-live' and r.session_at>now()
        and private.prephub_e164(r.phone)=q.phone and r.tracking #> '{webinar_sms_opt_in}'='true'::jsonb))
      and (l.created_at<now()-interval '14 days' or
        (select count(*) from private.prephub_sms_queue sent where sent.phone=q.phone and sent.id<>q.id and not sent.is_test
          and sent.status in ('working','sent','uncertain') and sent.attempted_at>=now()-interval '14 days')<4));
$$;

create or replace function public.prephub_sms_test(p_phone text) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare result jsonb;
begin
  if p_phone is distinct from '+16892828783' then return null; end if;
  if exists(select 1 from private.prephub_sms_suppression where phone=p_phone and stopped) then return null; end if;
  with queued as (
    insert into private.prephub_sms_queue(lead_id,phone,event_key,kind,due_at,expires_at,status,attempted_at,is_test)
    select l.id,p_phone,'doug-sms-acceptance-v1','welcome',now(),now()+interval '1 hour','working',now(),true
    from public.prephub_autopilot_snapshot l where private.prephub_e164(l.phone)=p_phone and l.archived_at is null and l.deleted_at is null and l.purging_at is null
    order by l.created_at desc,l.id limit 1
    on conflict(event_key) do nothing returning id,phone,kind
  ) select to_jsonb(queued)||'{"first_name":"Doug"}'::jsonb into result from queued;
  return result;
end;
$$;

create or replace function public.prephub_sms_defer(p_id uuid,p_due timestamptz,p_reason text) returns void
language sql security definer set search_path to '' as $$
  update private.prephub_sms_queue set status=case when p_due is null or p_due>=expires_at then 'canceled' else 'queued' end,
    due_at=coalesce(p_due,due_at),attempted_at=null,detail=p_reason where id=p_id and status='working';
$$;

create or replace function public.prephub_sms_complete(p_id uuid,p_status text,p_sid text,p_detail text) returns void
language plpgsql security definer set search_path to '' as $$
declare q private.prephub_sms_queue;
begin
  update private.prephub_sms_queue set status=p_status,provider_id=p_sid,detail=left(p_detail,200) where id=p_id and status='working' returning * into q;
  if q.id is null then return; end if;
  insert into public.lead_communications(id,lead_id,channel,direction,provider,template_key,subject,summary,status,provider_message_id,metadata)
  values(q.id,q.lead_id,'sms','outbound','twilio','prephub_sms_'||q.kind,
    (case when q.is_test then 'TEST · ' else '' end)||'PREPHUB '||q.kind||' SMS',left(p_detail,200),
    case when p_status='uncertain' then 'failed' else p_status end,p_sid,jsonb_build_object('sms_queue',q.id,'test',q.is_test))
  on conflict(id) do nothing;
end;
$$;

create or replace function public.prephub_sms_delivery(p_sid text,p_status text,p_code text) returns void
language sql security definer set search_path to '' as $$
  update public.lead_communications set status=case when p_status='delivered' then 'delivered' else 'failed' end,
    metadata=metadata||jsonb_build_object('twilio_status',p_status,'twilio_error',p_code)
  where provider='twilio' and direction='outbound' and provider_message_id=p_sid
    and p_status in ('delivered','undelivered','failed') and status<>'delivered';
$$;

create or replace function public.prephub_sms_inbound(p_phone text,p_sid text,p_kind text,p_text text,p_auto boolean) returns boolean
language plpgsql security definer set search_path to '' as $$
declare number text:=private.prephub_e164(p_phone); recipient uuid;
begin
  if number is null or p_kind not in ('STOP','START','HELP','MESSAGE') then return false; end if;
  insert into private.prephub_sms_receipts(sid,phone,kind) values(p_sid,number,p_kind) on conflict do nothing;
  if not found then return false; end if;
  if p_kind in ('STOP','START') then
    insert into private.prephub_sms_suppression(phone,stopped) values(number,p_kind='STOP')
    on conflict(phone) do update set stopped=excluded.stopped,updated_at=now();
  end if;
  if p_kind='STOP' then
    update private.prephub_sms_queue set status='canceled',detail='Recipient opted out' where phone=number and status='queued';
  end if;
  select l.id into recipient from public.prephub_leads l
  left join public.lead_operations o on o.lead_id=l.id
  where private.prephub_e164(l.phone)=number and o.archived_at is null and o.deleted_at is null
  order by l.created_at desc,l.id limit 1;
  if recipient is not null then
    insert into public.lead_communications(lead_id,channel,direction,provider,template_key,subject,summary,status,provider_message_id,metadata)
    values(recipient,'sms','inbound','twilio','prephub_sms_reply','PREPHUB SMS · '||p_kind,left(p_text,1000),'answered',p_sid,
      jsonb_build_object('keyword',p_kind,'provider_auto_replied',p_auto,'test',number='+16892828783'));
  end if;
  return true;
end;
$$;

do $$
declare proc regprocedure;
begin
  for proc in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname in ('prephub_sms_config','prephub_sms_claim','prephub_sms_eligible','prephub_sms_test',
      'prephub_sms_defer','prephub_sms_complete','prephub_sms_delivery','prephub_sms_inbound')
  loop
    execute format('revoke all on function %s from public, anon, authenticated',proc);
    execute format('grant execute on function %s to service_role',proc);
  end loop;
end;
$$;
