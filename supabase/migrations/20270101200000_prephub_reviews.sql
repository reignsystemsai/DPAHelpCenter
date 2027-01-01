-- The look at all of a buyer's documents together, kept so it only runs again when a document or a question changes.
create table public.prephub_reviews (lead_id uuid primary key references public.prephub_leads(id) on delete cascade, hash text not null, result jsonb not null, model text not null, runs integer not null default 1, day date not null default current_date, created_at timestamptz not null default now());
alter table public.prephub_reviews enable row level security;
revoke all on public.prephub_reviews from public, anon, authenticated;
grant select, insert, update, delete on public.prephub_reviews to service_role;
