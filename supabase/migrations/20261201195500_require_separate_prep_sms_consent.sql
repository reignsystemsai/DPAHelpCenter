CREATE OR REPLACE FUNCTION public.prephub_outreach_access(p_phone text, p_channel text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select private.prephub_e164(p_phone) is not null and not exists(
    select 1 from public.prephub_phone_suppressions where phone=private.prephub_e164(p_phone)
  ) and not exists(
    select 1 from public.prephub_leads l join public.prephub_contact_preferences p on p.lead_id=l.id
    where private.prephub_e164(l.phone)=private.prephub_e164(p_phone) and p.call_paused
  ) and exists (
    select 1 from public.prephub_leads l left join public.lead_operations o on o.lead_id=l.id
    where private.prephub_e164(l.phone)=private.prephub_e164(p_phone) and o.archived_at is null and o.deleted_at is null
      and coalesce(l.assessment #>> array[case when p_channel='sms' then 'sms_consent' else 'voice_consent' end,case when p_channel='sms' then 'opted_in' else 'requested' end],'false')='true'
      and (
        (p_channel='sms' and l.assessment #>> '{sms_consent,disclosure_version}'='2026-12-01'
          and l.assessment #> '{sms_consent,opted_in}'='true'::jsonb
          and l.assessment #>> '{sms_consent,capture_method}'='optional_web_checkbox'
          and not exists (
            select 1 from public.prephub_leads recent
            left join public.lead_operations recent_op on recent_op.lead_id=recent.id
            where private.prephub_e164(recent.phone)=private.prephub_e164(l.phone)
              and recent_op.archived_at is null and recent_op.deleted_at is null
              and recent.assessment #>> '{sms_consent,disclosure_version}'='2026-12-01'
              and recent.assessment #>> '{sms_consent,received_at}'>l.assessment #>> '{sms_consent,received_at}'
          ))
        or (p_channel='call' and l.assessment #>> '{voice_consent,disclosure_version}' in ('2026-11-30','2026-12-01'))
      )
      and l.assessment #>> array[case when p_channel='sms' then 'sms_consent' else 'voice_consent' end,'received_at'] is not null
      and private.prephub_e164(l.assessment #>> array[case when p_channel='sms' then 'sms_consent' else 'voice_consent' end,'phone'])=private.prephub_e164(l.phone)
  );
$function$
;
