create function public.prephub_audit_consent_email_allowed(p_lead uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select from public.prephub_autopilot_snapshot l
    where l.id=p_lead and l.archived_at is null and l.deleted_at is null and l.purging_at is null
      and l.stop_reason is null and not coalesce(l.email_paused,false) and not coalesce(l.call_paused,false)
      and l.email ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
      and lower(l.email) not in ('info@dpahelpcenter.com','drtglobal@gmail.com')
      and l.email !~* '[.]invalid$' and l.lead_id !~* '(^test|[-_]test[-_])'
      and l.assessment#>>'{manychat,is_test}' is distinct from 'true'
      and not exists(select from public.prephub_email_suppressions e where e.email=lower(l.email))
      and not exists(select from public.lead_communications c where c.lead_id=l.id and c.channel='email'
        and c.status='failed' and c.metadata->>'resend_event' in ('bounced','complained'))
      and not exists(select from public.lead_communications c where c.lead_id=l.id and c.direction='inbound'
        and c.channel='email' and c.occurred_at>now()-interval '30 days')
      and not exists(select from private.prephub_sms_threads t where t.lead_id=l.id and t.pending_since is not null));
$$;
revoke all on function public.prephub_audit_consent_email_allowed(uuid) from public,anon,authenticated;
grant execute on function public.prephub_audit_consent_email_allowed(uuid) to service_role;

alter table public.prephub_audit_outbox add column available_at timestamptz not null default now();

create or replace function public.prephub_audit_claim()
returns setof public.prephub_audit_outbox language sql set search_path='' as $$
  with next as (
    select id from public.prephub_audit_outbox where status='pending' and available_at<=now()
    order by case when purpose='ready' then 0 when purpose='consent' then 1 when purpose='next_step' then 2 else 3 end,
      created_at,id limit 6 for update skip locked
  )
  update public.prephub_audit_outbox o set status='sending'
  from next where o.id=next.id returning o.*;
$$;
create or replace function public.prephub_audit_request_consent()
returns integer language plpgsql security definer set search_path='' as $$
declare queued integer;
begin
  with eligible as (
    select l.id,lower(btrim(l.email)) as email,private.prephub_e164(l.phone) as phone
    from public.prephub_autopilot_snapshot l
    where public.prephub_audit_consent_email_allowed(l.id)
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

