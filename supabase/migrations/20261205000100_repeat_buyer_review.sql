-- Keep the existing consent evidence and route the contact to manual review.
-- This trigger runs in the same transaction as the initial lead insert.
create function private.initialize_repeat_buyer_review()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.lead_operations
     set next_action = 'Review homebuying options for repeat buyer',
         department_status = '{}'::jsonb
   where lead_id = new.id;

  insert into public.prephub_autopilot_leads (lead_id, stop_reason)
  values (new.id, 'Repeat buyer awaiting team review')
  on conflict (lead_id) do nothing;
  return new;
end;
$$;

revoke all on function private.initialize_repeat_buyer_review() from public, anon, authenticated;
-- Triggers of the same kind run in name order. Lead operations exist by this point.
create trigger prephub_leads_initialize_repeat_buyer_review
after insert on public.prephub_leads
for each row when (new.route = 'repeat_buyer_review'
    and new.assessment->>'submit_type' = 'repeat_buyer_capture')
execute function private.initialize_repeat_buyer_review();

-- SMS checks permission separately from the email and call hold above.
create or replace function private.prephub_sms_can_send(p_lead uuid,p_phone text)
returns boolean language sql stable set search_path to '' as $$
  select not exists(select 1 from private.prephub_sms_suppression where phone=p_phone and stopped)
    and not exists(select 1 from public.prephub_phone_suppressions where phone=p_phone)
    and not exists(select 1 from public.prephub_leads n join public.prephub_contact_preferences p on p.lead_id=n.id where private.prephub_e164(n.phone)=p_phone and p.call_paused)
    and exists(select 1 from public.prephub_autopilot_snapshot l where l.id=p_lead and private.prephub_e164(l.phone)=p_phone
      and l.assessment->>'submit_type' is distinct from 'repeat_buyer_capture'
      and l.archived_at is null and l.deleted_at is null and l.purging_at is null
      and coalesce(l.assessment #>> '{manychat,is_test}','false')<>'true'
      and ((public.prephub_outreach_access(p_phone,'sms') and l.assessment #> '{sms_consent,opted_in}'='true'::jsonb
        and private.prephub_e164(l.assessment #>> '{sms_consent,phone}')=p_phone
        and l.assessment #>> '{sms_consent,disclosure_version}'='2026-12-01'
        and l.assessment #>> '{sms_consent,capture_method}'='optional_web_checkbox'
        and l.assessment #>> '{sms_consent,received_at}' is not null)
        or exists(select 1 from private.prephub_sms_instagram_consent i where i.lead_id=l.id and i.phone=p_phone
          and not exists(select 1 from public.prephub_leads n where private.prephub_e164(n.phone)=p_phone
            and n.assessment #> '{sms_consent,opted_in}'='false'::jsonb
            and n.assessment #>> '{sms_consent,received_at}'>to_char(i.recorded_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')))));
$$;
