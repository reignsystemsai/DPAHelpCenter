create table private.prephub_callback_consent (
  lead_id uuid primary key references public.prephub_leads(id) on delete cascade,
  token uuid not null unique default gen_random_uuid(),
  email text not null,
  phone text not null,
  disclosure text not null,
  requested_at timestamptz not null default now(),
  signed_at timestamptz
);
alter table private.prephub_callback_consent enable row level security;

create function public.prephub_audit_allowed_email(p_lead uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select from public.prephub_autopilot_snapshot l where l.id=p_lead
    and l.archived_at is null and l.deleted_at is null and l.purging_at is null and l.stop_reason is null
    and not coalesce(l.email_paused,false)
    and l.email ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
    and l.assessment#>>'{manychat,is_test}' is distinct from 'true'
    and l.assessment#>'{marketing_email_consent,opted_in}'='true'::jsonb
    and l.assessment#>>'{marketing_email_consent,version}'='2026-12-02'
    and lower(l.email)=l.assessment#>>'{marketing_email_consent,email}'
    and l.assessment#>>'{marketing_email_consent,recorded_at}' is not null
    and not exists(select from public.prephub_email_suppressions e where e.email=lower(l.email))
    and not exists(select from public.lead_communications c where c.lead_id=l.id and c.direction='inbound'
      and c.channel='email' and c.occurred_at>now()-interval '30 days')
    and not exists(select from private.prephub_sms_threads t where t.lead_id=l.id and t.pending_since is not null));
$$;

create function public.prephub_audit_can_call(p_lead uuid,p_phone text)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select from public.prephub_autopilot_snapshot l where l.id=p_lead
    and private.prephub_e164(l.phone)=p_phone and l.archived_at is null and l.deleted_at is null and l.purging_at is null
    and l.stop_reason is null and not coalesce(l.call_paused,false)
    and l.assessment#>>'{manychat,is_test}' is distinct from 'true'
    and p_phone not in ('+16892828783','+13055189384')
    and not exists(select from public.prephub_phone_suppressions where phone=p_phone)
    and not exists(select from private.prephub_sms_suppression where phone=p_phone and stopped)
    and not exists(select from private.prephub_sms_threads t where t.lead_id=l.id and t.pending_since is not null)
    and not exists(select from public.lead_communications c where c.lead_id=l.id and c.direction='inbound'
      and c.channel='email' and c.occurred_at>now()-interval '30 days')
    and (
      (l.assessment#>'{voice_consent,requested}'='true'::jsonb
       and l.assessment#>>'{voice_consent,disclosure_version}'='2026-12-01'
       and l.assessment#>>'{voice_consent,capture_method}'='optional_web_checkbox'
       and l.assessment#>>'{voice_consent,received_at}' is not null
       and private.prephub_e164(l.assessment#>>'{voice_consent,phone}')=p_phone
       and public.prephub_outreach_access(p_phone,'call'))
      or public.manychat_welcome_call_allowed(l.id,p_phone)
      or exists(select from private.prephub_callback_consent c where c.lead_id=l.id and c.phone=p_phone
        and c.email=lower(l.email) and c.signed_at is not null
        and not exists(select from public.prephub_leads recent where private.prephub_e164(recent.phone)=p_phone
          and recent.assessment#>'{voice_consent,requested}'='false'::jsonb
          and (recent.assessment#>>'{voice_consent,received_at}')>to_char(c.signed_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')))
    ));
$$;

create function public.prephub_audit_request_consent()
returns integer language plpgsql security definer set search_path='' as $$
declare queued integer;
begin
  with eligible as (
    select l.id,lower(btrim(l.email)) as email,private.prephub_e164(l.phone) as phone
    from public.prephub_autopilot_snapshot l
    where public.prephub_audit_allowed_email(l.id)
      and private.prephub_e164(l.phone) is not null
      and not coalesce(l.call_paused,false) and not public.prephub_audit_can_call(l.id,private.prephub_e164(l.phone))
      and not exists(select from public.prephub_phone_suppressions where phone=private.prephub_e164(l.phone))
      and not exists(select from private.prephub_sms_suppression where phone=private.prephub_e164(l.phone) and stopped)
      and private.prephub_e164(l.phone) not in ('+16892828783','+13055189384')
  ), unique_recipient as (
    select distinct on(email) id,email,phone from eligible order by email,id
  ), invites as (
    insert into private.prephub_callback_consent(lead_id,email,phone,disclosure)
    select id,email,phone,'By checking this box and selecting YES, I electronically sign and authorize DPA Help Center to call me at the displayed number about my PREPHUB plan, which may include marketing about homebuyer assistance, using an autodialer or an artificial or prerecorded voice, including its AI assistant Daisy. Consent is optional and is not a condition of buying or receiving any goods or services.'
    from unique_recipient
    on conflict(lead_id) do nothing returning *
  )
  insert into public.prephub_audit_outbox(event_key,lead_id,channel,purpose,subject,content)
  select 'consent:'||lead_id,lead_id,'email','consent','Want Daisy to call about your PREPHUB plan?',token::text from invites
  on conflict(event_key,channel) do nothing;
  get diagnostics queued=row_count;
  return queued;
end;
$$;

create function public.prephub_audit_consent_link(p_token uuid,p_sign boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  contact private.prephub_callback_consent%rowtype;
begin
  select c.* into contact from private.prephub_callback_consent c
  join public.prephub_autopilot_snapshot l on l.id=c.lead_id
  where c.token=p_token and c.requested_at>=now()-interval '21 days'
    and c.phone=private.prephub_e164(l.phone) and c.email=lower(l.email)
    and l.archived_at is null and l.deleted_at is null and l.purging_at is null
    and not coalesce(l.call_paused,false) and l.stop_reason is null
    and not exists(select from public.prephub_phone_suppressions where phone=c.phone)
    and not exists(select from private.prephub_sms_suppression where phone=c.phone and stopped)
  for update of c;
  if not found then return null; end if;
  if p_sign and contact.signed_at is null then
    update private.prephub_callback_consent set signed_at=now() where lead_id=contact.lead_id;
    insert into public.lead_communications(lead_id,channel,direction,provider,template_key,subject,status,metadata)
    values(contact.lead_id,'system','internal','dpahelpcenter','prephub_written_call_consent','Written consent for Daisy call','completed',
      jsonb_build_object('capture_method','email_link_explicit_signature','version','2026-12-04','disclosure',contact.disclosure,'phone',contact.phone,'signed_at',now()));
  end if;
  return jsonb_build_object('phone',contact.phone,'disclosure',contact.disclosure,'signed',p_sign or contact.signed_at is not null);
end;
$$;

revoke all on function public.prephub_audit_allowed_email(uuid),public.prephub_audit_can_call(uuid,text),
public.prephub_audit_request_consent(),public.prephub_audit_consent_link(uuid,boolean) from public,anon,authenticated;
grant execute on function public.prephub_audit_allowed_email(uuid),public.prephub_audit_can_call(uuid,text),
public.prephub_audit_request_consent(),public.prephub_audit_consent_link(uuid,boolean) to service_role;
