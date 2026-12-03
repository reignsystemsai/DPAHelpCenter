create function public.reserve_public_prephub_live_with_phone(
  p_webinar uuid,p_event timestamptz,p_email text,p_first text,p_question text,p_instagram boolean,p_visitor text,p_phone text
) returns jsonb language plpgsql set search_path='' as $$
declare
  reservation jsonb;
  existing_contact boolean;
  normalized_phone text:=private.prephub_e164(p_phone);
begin
  if normalized_phone is null or normalized_phone !~ '^[+]1[2-9][0-9]{2}[2-9][0-9]{6}$' then
    return jsonb_build_object('error','invalid_phone');
  end if;
  perform pg_advisory_xact_lock(hashtextextended(lower(p_email),0));
  select exists(select from public.prephub_leads where lower(email)=lower(p_email))
  into existing_contact;

  reservation:=public.reserve_public_prephub_live(p_webinar,p_event,p_email,p_first,p_question,p_instagram,p_visitor);
  if reservation ? 'error' then return reservation; end if;

  update public.webinar_registrations
  set phone=normalized_phone
  where id=(reservation->>'id')::uuid and nullif(btrim(webinar_registrations.phone),'') is null
    and tracking ? 'entry_source';

  if not existing_contact and reservation->>'duplicate'='false' then
    update public.prephub_leads
    set phone=normalized_phone
    where id=(reservation->>'lead_id')::uuid and nullif(btrim(prephub_leads.phone),'') is null;
  end if;
  return reservation;
end;
$$;

revoke all on function public.reserve_public_prephub_live_with_phone(uuid,timestamptz,text,text,text,boolean,text,text) from public,anon,authenticated;
grant execute on function public.reserve_public_prephub_live_with_phone(uuid,timestamptz,text,text,text,boolean,text,text) to service_role;
