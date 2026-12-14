create table private.instagram_dm_pilot_inbounds (
  contact_id text not null,
  event_id text not null,
  primary key (contact_id, event_id)
);

create function public.instagram_dm_pilot_stage(p_contact text, p_patch jsonb default null, p_event text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_fields jsonb;
begin
  if p_contact is distinct from (public.instagram_dm_backbone_pilot_config()->>'contact') then
    return null;
  end if;
  if p_event is not null then
    insert into private.instagram_dm_pilot_inbounds (contact_id,event_id)
    values (p_contact,p_event) on conflict do nothing;
    if not found then return '{"duplicate":true}'::jsonb; end if;
  end if;
  if p_patch is not null then
    insert into private.instagram_dm_backbone_state as current_state(contact_id,pilot,fields)
    values (p_contact,true,p_patch)
    on conflict(contact_id,pilot) do update set fields=current_state.fields||excluded.fields;
  end if;
  select fields into v_fields from private.instagram_dm_backbone_state where contact_id=p_contact and pilot;
  return coalesce(v_fields,'{}'::jsonb);
end;
$$;
revoke all on function public.instagram_dm_pilot_stage(text,jsonb,text) from public,anon,authenticated;
grant execute on function public.instagram_dm_pilot_stage(text,jsonb,text) to service_role;

create function public.instagram_dm_pilot_booking(p_contact text,p_email text)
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
    and p_contact=public.instagram_dm_backbone_pilot_config()->>'contact'
$$;
revoke all on function public.instagram_dm_pilot_booking(text,text) from public,anon,authenticated;
grant execute on function public.instagram_dm_pilot_booking(text,text) to service_role;

create function public.instagram_dm_pilot_contact()
returns text language sql stable security definer set search_path='' as $$
  select public.instagram_dm_backbone_pilot_config()->>'contact'
$$;
revoke all on function public.instagram_dm_pilot_contact() from public,anon,authenticated;
grant execute on function public.instagram_dm_pilot_contact() to service_role;

create function public.instagram_dm_pilot_booking_tap(p_handle uuid, p_claim boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_contact text := public.instagram_dm_pilot_contact();
  v_fields jsonb;
  v_claimed boolean := false;
begin
  select fields into v_fields from private.instagram_dm_backbone_state
  where contact_id=v_contact and pilot and fields->>'booking_handle'=p_handle::text for update;
  if not found or coalesce((v_fields->>'booking_expires')::timestamptz <= now(),true) then return null; end if;
  if p_claim and v_fields->>'stage'='awaiting_booking' then
    update private.instagram_dm_backbone_state
      set fields=fields||'{"stage":"booking_opened"}'::jsonb
      where contact_id=v_contact and pilot;
    v_claimed := true;
  end if;
  return jsonb_build_object('url',v_fields->>'booking_url','claimed',v_claimed);
end;
$$;
revoke all on function public.instagram_dm_pilot_booking_tap(uuid,boolean) from public,anon,authenticated;
grant execute on function public.instagram_dm_pilot_booking_tap(uuid,boolean) to service_role;
