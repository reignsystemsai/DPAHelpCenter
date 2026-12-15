create or replace function public.daisy_text_sms_allowed(p_action_id uuid, p_phone text, p_brief jsonb)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.daisy_crm_actions a
    where a.id = p_action_id
      and a.kind = 'call'
      and a.created_at > now() - interval '30 minutes'
      and a.status in ('executing', 'submitted')
      and a.payload->>'voice_section' = 'daisy-text'
      and a.payload->>'call_mode' = 'direct_number'
      and a.payload->'personal_vault_text' = p_brief
      and a.payload #>> '{recipient,phone}' = p_phone
      and (
        exists (
          select 1 from private.daisy_owner_phone_numbers o
          where o.phone_digits = regexp_replace(p_phone, '[^0-9]', '', 'g')
            or (p_phone like '+1%' and o.phone_digits = substring(p_phone from 3))
        )
        or exists (
          select 1 from public.prephub_leads l
          where private.prephub_e164(l.phone) = p_phone
            and private.prephub_sms_can_send(l.id, p_phone)
        )
      )
  )
  and not exists (
    select 1 from private.prephub_sms_suppression s where s.phone = p_phone and s.stopped
  )
  and not exists (
    select 1 from public.prephub_phone_suppressions s where s.phone = p_phone
  );
$$;

revoke all on function public.daisy_text_sms_allowed(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.daisy_text_sms_allowed(uuid, text, jsonb) to service_role;
