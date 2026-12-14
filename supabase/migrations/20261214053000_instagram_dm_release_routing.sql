-- The Edge Function authenticates the ManyChat webhook before using these RPCs.
-- Pilot events remain isolated from production state and invite claims.
create function public.instagram_dm_release_stage(
  p_contact text, p_pilot boolean, p_patch jsonb default null, p_event text default null
)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_fields jsonb;
begin
  if p_contact is null or p_contact !~ '^[0-9]{1,16}$'
    or p_pilot is null
    or (p_pilot and p_contact is distinct from public.instagram_dm_pilot_contact())
  then return null; end if;
  if p_event is not null then
    insert into private.instagram_dm_pilot_inbounds (contact_id,event_id)
    values (p_contact, case when p_pilot then p_event else 'release:' || p_event end)
    on conflict do nothing;
    if not found then return '{"duplicate":true}'::jsonb; end if;
  end if;
  if p_patch is not null then
    insert into private.instagram_dm_backbone_state as existing(contact_id,pilot,fields)
    values (p_contact,p_pilot,p_patch)
    on conflict(contact_id,pilot) do update set fields=existing.fields||excluded.fields;
  end if;
  select fields into v_fields from private.instagram_dm_backbone_state
  where contact_id=p_contact and pilot=p_pilot;
  return coalesce(v_fields,'{}'::jsonb);
end;
$$;

create function public.instagram_dm_release_booking(p_contact text,p_email text,p_pilot boolean)
returns text language sql stable security definer set search_path='' as $$
  with unique_lead as (
    select l.id,l.assessment #>> '{manychat,manychat_contact_id}' as contact_id,count(*) over() as matches
    from public.prephub_leads l join public.lead_operations o on o.lead_id=l.id
    where lower(btrim(l.email))=p_email and l.current_readiness_score=100
      and o.archived_at is null and o.deleted_at is null and o.purging_at is null
  )
  select 'https://www.dpahelpcenter.com/booking/#'|| i.token
  from unique_lead l join private.doug_booking_invites i on i.lead_id=l.id
  where l.matches=1 and l.contact_id=p_contact
    and (p_pilot is false or (p_pilot and p_contact=public.instagram_dm_pilot_contact()))
$$;

create function public.instagram_dm_release_booking_tap(p_handle uuid, p_claim boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_row private.instagram_dm_backbone_state%rowtype;
  v_claimed boolean := false;
begin
  select * into v_row from private.instagram_dm_backbone_state
  where fields->>'booking_handle'=p_handle::text
    and (not pilot or contact_id=public.instagram_dm_pilot_contact())
  for update;
  if not found or coalesce((v_row.fields->>'booking_expires')::timestamptz <= now(),true) then return null; end if;
  if p_claim and v_row.fields->>'stage'='awaiting_booking' then
    update private.instagram_dm_backbone_state
      set fields=fields||'{"stage":"booking_opened"}'::jsonb
      where contact_id=v_row.contact_id and pilot=v_row.pilot;
    v_claimed := true;
  end if;
  return jsonb_build_object('url',v_row.fields->>'booking_url','claimed',v_claimed,
    'contact',v_row.contact_id,'pilot',v_row.pilot);
end;
$$;

revoke all on function public.instagram_dm_release_stage(text,boolean,jsonb,text),
  public.instagram_dm_release_booking(text,text,boolean),public.instagram_dm_release_booking_tap(uuid,boolean)
  from public,anon,authenticated;
grant execute on function public.instagram_dm_release_stage(text,boolean,jsonb,text),
  public.instagram_dm_release_booking(text,text,boolean),public.instagram_dm_release_booking_tap(uuid,boolean)
  to service_role;
