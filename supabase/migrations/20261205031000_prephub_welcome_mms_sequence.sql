create table private.prephub_welcome_mms (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null unique references private.prephub_sms_queue(id) on delete cascade,
  lead_id uuid not null unique references public.prephub_leads(id) on delete cascade,
  sms_body text not null check(length(sms_body) between 1 and 1600),
  created_at timestamptz not null default now(),
  provider_sid text unique,
  delivered_at timestamptz,
  failed_at timestamptz,
  next_attempt_at timestamptz not null default now(),
  followup_claimed_at timestamptz
);
alter table private.prephub_welcome_mms enable row level security;
revoke all on private.prephub_welcome_mms from public,anon,authenticated;

create function public.prephub_reserve_welcome_mms(p_job uuid,p_body text)
returns uuid language sql security definer set search_path='' as $$
  insert into private.prephub_welcome_mms(job_id,lead_id,sms_body)
  select q.id,q.lead_id,p_body from private.prephub_sms_queue q
  where q.id=p_job and q.status='working' and q.lead_id is not null
    and q.kind<>'owner_forward'
    and public.prephub_sms_dispatch_destination(q.id)=q.phone
    and private.prephub_sms_can_send(q.lead_id,q.phone)
    and exists(select from private.prephub_sms_contact_card_control where id and enabled)
    and not exists(select from private.prephub_sms_queue previous
      where previous.lead_id=q.lead_id and previous.status in ('sent','uncertain')
        and previous.kind<>'owner_forward' and previous.id<>q.id)
  on conflict do nothing returning id;
$$;

create function public.prephub_welcome_mms_banner(p_media uuid)
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('first_name',l.first_name,'state',l.assessment->>'state')
  from private.prephub_welcome_mms m join public.prephub_leads l on l.id=m.lead_id
  where m.id=p_media and m.created_at>now()-interval '2 days' and m.failed_at is null;
$$;

create function public.prephub_welcome_mms_receipt(p_media uuid,p_sid text,p_status text,p_to text)
returns void language plpgsql security definer set search_path='' as $$
declare m private.prephub_welcome_mms;
begin
  if p_sid !~ '^(SM|MM)[0-9a-fA-F]{32}$' then return; end if;
  update private.prephub_welcome_mms x
  set provider_sid=p_sid,
      delivered_at=case when p_status='delivered' then coalesce(x.delivered_at,now()) else x.delivered_at end,
      failed_at=case when p_status in ('undelivered','failed','canceled') then coalesce(x.failed_at,now()) else x.failed_at end
  from private.prephub_sms_queue q where x.id=p_media and q.id=x.job_id and q.phone=p_to
    and x.created_at>now()-interval '2 days'
    and (x.provider_sid is null or x.provider_sid=p_sid)
    and x.failed_at is null and x.delivered_at is null
  returning x.* into m;
  if m.id is null then return; end if;
  insert into public.lead_communications
    (lead_id,channel,direction,provider,template_key,subject,status,provider_message_id,metadata)
  values(m.lead_id,'sms','outbound','twilio','prephub_welcome_mms','PREPHUB welcome MMS',
    case when m.delivered_at is not null then 'delivered' when m.failed_at is not null then 'failed' else 'sent' end,
    p_sid,jsonb_build_object('sms_queue',m.job_id,'welcome_part',1))
  on conflict(provider,provider_message_id) where provider_message_id is not null
    do update set status=excluded.status;
  if m.failed_at is not null then
    perform public.prephub_sms_complete(m.job_id,'failed',null,'Welcome MMS failed before the plain SMS');
  end if;
end;
$$;

create function public.prephub_claim_welcome_sms_second_part()
returns jsonb language plpgsql security definer set search_path='' as $$
declare waiting record; result jsonb;
begin
  for waiting in
    select q.id from private.prephub_welcome_mms m join private.prephub_sms_queue q on q.id=m.job_id
    where q.status='working' and q.expires_at<=now() and m.followup_claimed_at is null
    order by q.expires_at limit 30
  loop
    perform public.prephub_sms_complete(waiting.id,'canceled',null,'Welcome second part expired before delivery or permission confirmation');
  end loop;
  with ready as (
    select m.id from private.prephub_welcome_mms m join private.prephub_sms_queue q on q.id=m.job_id
    where m.delivered_at is not null and m.failed_at is null and m.followup_claimed_at is null
      and m.next_attempt_at<=now()
      and q.status='working' and q.expires_at>now()
      and public.prephub_sms_dispatch_destination(q.id)=q.phone
      and private.prephub_sms_can_send(q.lead_id,q.phone)
      and exists(select from private.prephub_sms_contact_card_control where id and enabled)
    order by m.delivered_at limit 20 for update of m skip locked
  ), claimed as (
    update private.prephub_welcome_mms m set followup_claimed_at=now()
    from ready where m.id=ready.id returning m.job_id,m.sms_body
  )
  select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'lead_id',q.lead_id,'phone',q.phone,
    'kind',q.kind,'context',q.context,'is_test',q.is_test,'body',c.sms_body,
    'zip',l.zip,'state',l.nurture_state,'owner_allowed',private.prephub_owner_test_lead(q.lead_id,'sms'))),'[]'::jsonb)
  into result from claimed c join private.prephub_sms_queue q on q.id=c.job_id
    join public.prephub_autopilot_snapshot l on l.id=q.lead_id;
  return result;
end;
$$;

create function public.prephub_defer_welcome_sms_second_part(p_job uuid,p_at timestamptz)
returns void language sql security definer set search_path='' as $$
  update private.prephub_welcome_mms set followup_claimed_at=null,next_attempt_at=p_at
  where job_id=p_job and followup_claimed_at is not null and p_at>now();
$$;

revoke all on function public.prephub_reserve_welcome_mms(uuid,text),public.prephub_welcome_mms_banner(uuid),
  public.prephub_welcome_mms_receipt(uuid,text,text,text),public.prephub_claim_welcome_sms_second_part(),
  public.prephub_defer_welcome_sms_second_part(uuid,timestamptz)
  from public,anon,authenticated;
grant execute on function public.prephub_reserve_welcome_mms(uuid,text),public.prephub_welcome_mms_banner(uuid),
  public.prephub_welcome_mms_receipt(uuid,text,text,text),public.prephub_claim_welcome_sms_second_part(),
  public.prephub_defer_welcome_sms_second_part(uuid,timestamptz)
  to service_role;
