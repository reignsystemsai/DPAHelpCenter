-- Several homes in one trip: same buyer, same agent, best driving order.
alter table ft_showings add tour_id uuid;
create index ft_showings_tour on ft_showings (tour_id) where tour_id is not null;
-- An agent's upcoming stops by their RealtorLeve member id, so RealtorLeve can draw the same route.
create function ft_stops(p_source uuid) returns table (showing_id uuid, slot timestamptz, status text, tour_id uuid, buyer text, address text, city text, state text, zip text, lat double precision, lng double precision) language sql stable security definer set search_path = '' as $$
  select s.id, s.slot, s.status, s.tour_id, c.first_name, h.address, h.city, h.state, h.zip, h.lat::double precision, h.lng::double precision
  from public.ft_showings s join public.ft_agents a on a.id = s.agent_id join public.ft_clients c on c.id = s.client_id join public.ft_homes h on h.id = s.home_id
  where a.source_id = p_source and s.status in ('pending','accepted','confirmed') and s.slot > now() - interval '6 hours' order by s.slot $$;
revoke all on function ft_stops(uuid) from public, anon, authenticated; grant execute on function ft_stops(uuid) to service_role;
