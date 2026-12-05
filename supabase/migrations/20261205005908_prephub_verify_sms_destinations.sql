create function public.prephub_sms_dispatch_destination(p_job uuid)
returns text language sql stable security definer set search_path='' as $$
  select q.phone
  from private.prephub_sms_queue q
  where q.id=p_job and q.status='working' and q.expires_at>now()
    and exists(select from private.prephub_sms_release where activated_at<=now())
    and q.phone<> '+16892681400'
    and (
      (q.kind='owner_forward' or q.is_test and q.event_key='doug-sms-acceptance-v1')
        and q.phone='+16892828783'
        and not exists(select from private.prephub_sms_suppression where phone=q.phone and stopped)
      or q.kind<>'owner_forward' and private.prephub_sms_can_send(q.lead_id,q.phone)
    );
$$;

create function public.prephub_sms_owner_receipt_allowed(p_sid text)
returns boolean language sql stable security definer set search_path='' as $$
  select p_sid ~ '^SM[0-9A-Fa-f]{32}$' and (
    exists(select from private.prephub_sms_queue q where q.provider_id=p_sid and q.phone='+16892828783')
    or exists(select from public.prephub_audit_outbox o where o.provider_id=p_sid and o.channel='sms')
  );
$$;

revoke all on function public.prephub_sms_dispatch_destination(uuid),public.prephub_sms_owner_receipt_allowed(text) from public,anon,authenticated;
grant execute on function public.prephub_sms_dispatch_destination(uuid),public.prephub_sms_owner_receipt_allowed(text) to service_role;
