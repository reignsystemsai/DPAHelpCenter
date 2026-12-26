-- How each showing went. Private: the agent sees their own scores, the office sees everything, buyers never see it.
create table ft_ratings (id uuid primary key default gen_random_uuid(), showing_id uuid unique references ft_showings(id) on delete set null, agent_id uuid not null references ft_agents(id) on delete cascade, buyer text not null default '',
  stars smallint not null check (stars between 1 and 5), on_time boolean, helpful boolean, again boolean, comment text check (length(comment) <= 1000), created_at timestamptz not null default now());
create index ft_ratings_agent on ft_ratings (agent_id, created_at desc);
alter table ft_ratings enable row level security; revoke all on ft_ratings from anon, authenticated;  grant all on ft_ratings to service_role;
-- One line per agent, carrying their RealtorLeve member id so RealtorLeve can show the same score.
create function ft_scores(p_agent uuid default null) returns table (agent_id uuid, source_id uuid, n int, stars numeric, on_time int, helpful int, again int) language sql stable security definer set search_path = '' as $$
  select a.id, a.source_id, count(*)::int, round(avg(r.stars), 1), round(100 * avg(r.on_time::int))::int, round(100 * avg(r.helpful::int))::int, round(100 * avg(r.again::int))::int
  from public.ft_ratings r join public.ft_agents a on a.id = r.agent_id where (p_agent is null or a.id = p_agent) group by a.id, a.source_id $$;
revoke all on function ft_scores(uuid) from public, anon, authenticated; grant execute on function ft_scores(uuid) to service_role;
