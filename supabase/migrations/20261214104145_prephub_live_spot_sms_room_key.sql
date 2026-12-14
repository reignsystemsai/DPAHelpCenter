create or replace function public.prephub_live_spot_sms_claim(p_test boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  upcoming_at timestamptz := private.prephub_live_spot_event();
  link text;
  jobs jsonb;
begin
  if not pg_try_advisory_xact_lock(59212041) then return '[]'; end if;
  if not p_test and not public.prephub_live_spot_sms_ready() then return '[]'; end if;

  select 'https://www.dpahelpcenter.com/webinar/live/?id=' || a.intro_webinar || '#invite=' || r.invite_key
  into link
  from public.prephub_autopilot_settings a
  join public.webinar_live_rooms r on r.webinar_id = a.intro_webinar
  where a.id and a.intro_webinar is distinct from a.dpa_webinar and r.invite_key is not null;
  if link is null then raise exception 'PREPHUB Manager Live Room is unavailable'; end if;

  with candidates as (
    select distinct on (phone.value, slot.piece)
      l.id as lead_id, phone.value as phone, l.first_name, slot.piece,
      case lower(trim(coalesce(l.assessment->>'state', '')))
        when 'fl' then 'FL' when 'florida' then 'FL'
        when 'ga' then 'GA' when 'georgia' then 'GA'
        else l.nurture_state end as state
    from public.prephub_leads l
    cross join lateral (select private.prephub_e164(l.phone) as value) phone
    cross join (values ('one_hour'), ('five_minutes')) as slot(piece)
    where l.nurture_track = 'prephub'
      and phone.value ~ '^\+1[2-9][0-9]{2}[2-9][0-9]{6}$'
      and phone.value <> '+16892681400'
      and private.prephub_sms_can_send(l.id, phone.value)
      and case when p_test then phone.value = '+16892828783' else
        phone.value <> '+16892828783'
        and private.prephub_live_spot_tagged(l.assessment)
        and slot.piece = private.prephub_live_spot_piece(upcoming_at)
      end
      and not exists (
        select from private.prephub_live_spot_sms d
        where d.event_at = upcoming_at and d.piece = slot.piece
          and d.is_test = p_test and (d.phone = phone.value or d.lead_id = l.id)
      )
    order by phone.value, slot.piece, l.created_at desc, l.id
    limit 32
  ), claimed as (
    insert into private.prephub_live_spot_sms (event_at, lead_id, phone, piece, is_test)
    select upcoming_at, lead_id, phone, piece, p_test from candidates
    on conflict do nothing
    returning id, lead_id, phone, piece
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', d.id, 'phone', d.phone, 'piece', d.piece, 'first_name', c.first_name, 'state', c.state, 'link', link
  )), '[]') into jobs
  from claimed d join candidates c using (lead_id, phone, piece);
  return jobs;
end;
$$;
