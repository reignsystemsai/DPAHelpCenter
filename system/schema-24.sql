-- Shopping together, with their agent on the list. The agent always follows the buyer who added them: if that buyer changes agents, the list does too.
alter table ft_groups add column if not exists agent_client uuid references ft_clients(id) on delete set null, add column if not exists agent_by text;
create index if not exists ft_groups_agent_client on ft_groups (agent_client) where agent_client is not null;
-- Who added which home, and when, so everyone can follow along.
create table if not exists ft_group_adds (id bigint generated always as identity primary key, group_id uuid not null references ft_groups(id) on delete cascade, device_id text not null, name text not null, home_id text not null, at timestamptz not null default now(), unique (group_id, device_id, home_id));
create index if not exists ft_group_adds_group on ft_group_adds (group_id, at desc);
alter table ft_group_adds enable row level security; revoke all on ft_group_adds from anon, authenticated; grant all on ft_group_adds to service_role;
notify pgrst, 'reload schema';
