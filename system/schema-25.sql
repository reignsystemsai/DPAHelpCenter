-- Offers: written by the realtor, signed by the buyer and the seller, saved with the buyer's documents. Plus who is handling title and the loan for each buyer.
alter table public.ft_clients add column if not exists deal jsonb not null default '{}'; -- {title:{company,person,phone,email}, lender:{...}, appraisal, needs}. Never wire details.
alter table public.ft_agents add column if not exists signature jsonb; -- {name, mark}: put on an offer only when they tap Send
create table if not exists public.ft_offers (id uuid primary key default gen_random_uuid(), client_id uuid not null references public.ft_clients(id) on delete cascade, agent_id uuid not null references public.ft_agents(id) on delete cascade, home_id text not null, home jsonb not null,
  buyer text not null, terms jsonb not null default '{}', status text not null default 'draft' check (status in ('draft','buyer','seller','signed','declined','hold')), version int not null default 1, base_path text, doc_path text, doc_sha text, seller_hash text unique, seller_opened timestamptz, ask text,
  created_at timestamptz not null default now(), sent_at timestamptz, signed_at timestamptz);
create index if not exists ft_offers_client on public.ft_offers (client_id, created_at desc); create index if not exists ft_offers_agent on public.ft_offers (agent_id);
-- Who signed, when, from where, and a fingerprint of the exact pages they saw.
create table if not exists public.ft_offer_signs (id bigint generated always as identity primary key, offer_id uuid not null references public.ft_offers(id) on delete cascade, version int not null, who text not null check (who in ('agent','buyer','seller')), name text not null, mark text, at timestamptz not null default now(), ip text, device text, doc_sha text not null, unique (offer_id, version, who));
alter table public.ft_offers enable row level security; alter table public.ft_offer_signs enable row level security;
revoke all on public.ft_offers, public.ft_offer_signs from anon, authenticated; grant all on public.ft_offers, public.ft_offer_signs to service_role;
-- Daisy can now call the title company and the lender too.
alter table public.ft_calls drop constraint if exists ft_calls_kind_check; alter table public.ft_calls add constraint ft_calls_kind_check check (kind in ('inspector','insurance','title','lender'));
notify pgrst, 'reload schema';
