-- Doug, Dec 26 2026: PREPHUB Live emails go to everyone we already have permission to email. No separate webinar checkbox.
-- Unsubscribed, bounced and STOP people stay out.
create or replace function private.event_email_ok(p_lead uuid, p_email text, p_event date, p_piece text) returns boolean
language sql stable security definer set search_path to '' as $$
  select private.prephub_live_email_ok(p_lead, p_email)
    or (public.prephub_audit_consent_email_allowed(p_lead)
      and exists (select 1 from public.prephub_leads l where l.id = p_lead and lower(btrim(l.email)) = lower(btrim(p_email)) and not public.ws_sms_stopped(l.phone)
        and not exists (select 1 from public.prephub_phone_suppressions p where p.phone = private.prephub_e164(l.phone))))
    or ((p_piece in ('win','tomorrowin','todayin') and private.event_signed_up(p_lead, p_event) or p_piece in ('after','came') and private.event_signed_up(p_lead, private.prephub_live_date((p_event - interval '1 month')::date)))
      and p_email ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
      and not exists (select 1 from public.prephub_email_suppressions s where s.email = lower(p_email))
      and not exists (select 1 from public.prephub_leads l where l.id = p_lead and (public.ws_sms_stopped(l.phone) or exists (select 1 from public.prephub_phone_suppressions p where p.phone = private.prephub_e164(l.phone)))))
$$;
