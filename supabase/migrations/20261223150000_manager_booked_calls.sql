-- Read-only: every booked call and callback for the Manager's CreditLeve, RealtorLeve and MortgageLeve calendars.
create or replace function public.manager_booked_calls(p_from timestamptz, p_to timestamptz)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not private.is_manager() then raise exception 'Manager access required' using errcode = '42501'; end if;
  return jsonb_build_object(
    'calls', coalesce((select jsonb_agg(to_jsonb(c) order by c.at) from (
      -- Calls booked onto a member's calendar.
      select b.id, 'booked' as kind,
             case when w.industry ilike '%mortgage%' then 'mortgage' when w.industry ilike 'real estate%' then 'realtor' else 'credit' end as hub,
             b.starts_at as at, btrim(concat_ws(' ', l.first_name, l.last_name)) as name, coalesce(b.client_phone, l.phone) as phone,
             l.city, l.state as st, coalesce(nullif(a.name, ''), nullif(w.owner_name, ''), nullif(w.company, ''), w.name) as agent,
             b.first_called_at as called, b.first_connected_at as talked, b.picked_up_at as picked, null::timestamptz as done
      from ws_bookings b join ws_workspaces w on w.id = b.workspace_id
      left join ws_leads l on l.id = b.lead_id left join ws_agents a on a.id = l.agent_id
      where b.starts_at >= p_from and b.starts_at < p_to and b.status <> 'canceled' and b.canceled_at is null
        and w.name !~* '\m(test|demo)\M' and coalesce(l.first_name, '') || ' ' || coalesce(l.last_name, '') !~* '\mtest\M'
        and not ws_is_test_lead(null, coalesce(b.client_email, l.email), null)
      union all
      -- Booked, but nobody was free to take it.
      select p.id, 'unassigned', case when p.industry ilike '%mortgage%' then 'mortgage' when p.industry ilike 'real estate%' then 'realtor' else 'credit' end,
             p.starts_at, btrim(concat_ws(' ', p.first_name, p.last_name)), p.phone, p.city, p.state, null, null, null, null, null
      from ws_pending_bookings p
      where p.starts_at >= p_from and p.starts_at < p_to and p.booking_id is null and p.status = 'unassigned'
        and coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '') !~* '\mtest\M' and not ws_is_test_lead(null, p.email, null)
      union all
      -- Callbacks an agent set. The booking page also writes one per booking; those are already counted above.
      select k.id, 'callback', case when w.industry ilike '%mortgage%' then 'mortgage' when w.industry ilike 'real estate%' then 'realtor' else 'credit' end,
             k.at, k.client_name, k.client_phone, l.city, l.state,
             coalesce(nullif(a.name, ''), nullif(w.owner_name, ''), nullif(w.company, ''), w.name), null, null, null, k.done_at
      from ws_callbacks k join ws_workspaces w on w.id = k.workspace_id
      left join ws_leads l on l.id = k.lead_id left join ws_agents a on a.id = k.agent_id
      where k.at >= p_from and k.at < p_to and k.canceled_at is null and coalesce(k.created_by, '') <> 'Booking page'
        and w.name !~* '\m(test|demo)\M' and coalesce(k.client_name, '') !~* '\mtest\M' and not ws_is_test_lead(null, l.email, null)
      union all
      -- Clients an agent booked with a realtor.
      select r.id, 'booked', 'realtor', r.slot, r.client_name, r.client_phone, l.city, l.state,
             btrim(concat_ws(' ', t.first_name, t.last_name)), null, l.rt_confirmed_at, null, r.closed_at
      from ws_realtor_bookings r join ws_realtors t on t.id = r.realtor_id join ws_workspaces w on w.id = r.workspace_id
      left join ws_leads l on l.id = r.lead_id
      where r.slot >= p_from and r.slot < p_to and r.canceled_at is null and r.realtor_canceled_at is null
        and w.name !~* '\m(test|demo)\M' and concat_ws(' ', t.first_name, t.last_name, r.client_name) !~* '\mtest' and not ws_is_test_lead(null, l.email, null)
      union all
      -- Clients an agent booked with Doug as the realtor.
      select h.id, 'booked', 'realtor', h.slot, h.client_name, h.phone, l.city, l.state, 'Doug', null, l.rt_confirmed_at, null, h.closed_at
      from private.doug_calendar_holds h left join ws_leads l on l.id = h.lead_id
      where h.slot >= p_from and h.slot < p_to and h.booker_workspace is not null and coalesce(h.client_name, '') !~* '\mtest\M' and not ws_is_test_lead(null, l.email, null)
    ) c), '[]'::jsonb),
    'realtors', coalesce((select jsonb_agg(jsonb_build_object('name', btrim(concat_ws(' ', t.first_name, t.last_name)), 'company', t.company, 'phone', t.phone,
        'on_hold', t.on_hold, 'by', coalesce(nullif(w.owner_name, ''), w.name)) order by t.created_at)
      from ws_realtors t join ws_workspaces w on w.id = t.workspace_id
      where t.active and w.name !~* '\m(test|demo)\M' and concat_ws(' ', t.first_name, t.last_name) !~* '\mtest'), '[]'::jsonb));
end $$;
revoke all on function public.manager_booked_calls(timestamptz, timestamptz) from public, anon;
grant execute on function public.manager_booked_calls(timestamptz, timestamptz) to authenticated, service_role;
