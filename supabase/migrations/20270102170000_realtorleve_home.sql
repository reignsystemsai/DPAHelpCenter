-- RealtorLeve home for a realtor who came in through their client's invite. Server only, except the one count RealtorLeve's menu asks for.
-- Activity comes from PREPHUB itself: when each client was last in, what they're on right now, and how many of the last 14 days they showed up.
create function public.prephub_realtor_activity(p_leads uuid[], p_email text) returns jsonb language sql stable security definer set search_path to '' as $$
  with hits as (
    select lead_id, seen_at at from public.prephub_page_presence where lead_id = any(p_leads)
    union all select lead_id, saved_at from public.prephub_documents where lead_id = any(p_leads) and state = 'saved' and saved_at is not null
  ), act as (
    select lead_id, max(at) last, count(distinct (at at time zone 'America/New_York')::date) filter (where at > now() - interval '14 days') days from hits group by lead_id
  ), here as (
    select distinct on (lead_id) lead_id, tab from public.prephub_page_presence where lead_id = any(p_leads) and visible and seen_at > now() - interval '3 minutes' order by lead_id, seen_at desc
  ), space as (
    select w.id from public.ws_members m join public.ws_workspaces w on w.id = m.workspace_id
     where lower(m.email) = lower(p_email) and w.industry = 'real estate' and w.status = 'active' and w.billing_status in ('trialing', 'active')
  )
  select jsonb_build_object(
    'member', exists (select 1 from space),
    'clients', (select coalesce(jsonb_object_agg(a.lead_id, jsonb_build_object('last', a.last, 'days', a.days, 'now', h.tab)), '{}') from act a left join here h using (lead_id)),
    'next', (select coalesce(jsonb_agg(jsonb_build_object('at', b.at, 'n', b.n) order by b.at), '[]') from (
      select c.at, c.client_name n from public.ws_callbacks c where c.workspace_id in (select id from space) and c.at > now() and c.canceled_at is null and c.done_at is null
      union all select r.slot, coalesce(r.client_name, 'Your client') from public.ws_realtor_bookings r join public.ws_realtors t on t.id = r.realtor_id where t.member_workspace_id in (select id from space) and r.slot > now() and r.canceled_at is null and r.status <> 'declined'
      order by 1 limit 5) b));
$$;
revoke all on function public.prephub_realtor_activity(uuid[], text) from public, anon, authenticated; grant execute on function public.prephub_realtor_activity(uuid[], text) to service_role;

-- RealtorLeve's menu shows "My PREPHUB clients" only to a signed-in realtor who has some.
create function public.ws_prephub_clients(p_token text) returns int language sql stable security definer set search_path to '' as $$
  select count(*)::int from public.ws_sessions s join public.prephub_shares h on lower(h.email) = lower(s.email) and h.role = 'agent' and h.status = 'on'
   where s.token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex') and s.expires_at > now();
$$;
revoke all on function public.ws_prephub_clients(text) from public; grant execute on function public.ws_prephub_clients(text) to anon, authenticated;
