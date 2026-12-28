-- Test pilot: the FT Homebuyers tools for a realtor's own clients, inside RealtorLeve and the Manager.
alter table public.ft_homes add column if not exists mine uuid references public.ft_clients(id) on delete cascade; -- added by a realtor for one client. Never in anyone's search.
create index if not exists ft_homes_mine on public.ft_homes (mine) where mine is not null;
alter table public.ft_clients add column if not exists brand text; -- the broker's name on this client's texts
alter table public.ft_agents add column if not exists pilot jsonb not null default '{}'; -- the test list they check off
alter table public.ft_offers add column if not exists kind text not null default 'offer' check (kind in ('offer','agreement'));
-- Notes both sides see, kept in the section they belong to. Never bank or wire details.
create table if not exists public.ft_notes (id bigint generated always as identity primary key, client_id uuid not null references public.ft_clients(id) on delete cascade, area text not null check (area in ('offers','homes','tours','title','lender','inspector','insurance','docs','general')), who text not null check (who in ('agent','client','daisy')), body text not null check (length(body) between 1 and 1200), shared boolean not null default true, at timestamptz not null default now());
create index if not exists ft_notes_client on public.ft_notes (client_id, id desc);
alter table public.ft_notes enable row level security; revoke all on public.ft_notes from anon, authenticated; grant all on public.ft_notes to service_role;
notify pgrst, 'reload schema';
