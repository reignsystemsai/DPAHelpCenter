-- Lenders outside our system. Nothing goes to one until the office has checked their NMLS record and they have accepted the privacy agreement.
create table ft_lenders (id uuid primary key default gen_random_uuid(), sample boolean not null default false, name text not null, company text not null, nmls text not null check (nmls ~ '^\d{3,10}$'), company_nmls text not null check (company_nmls ~ '^\d{3,10}$'), email text not null,
  status text not null default 'checking' check (status in ('checking','approved','declined')), checks jsonb, decided_by uuid references ft_agents(id) on delete set null, decided_at timestamptz,
  agreed_at timestamptz, agreed_name text, agreed_text text, code_hash text, code_expires timestamptz, code_sent timestamptz, code_tries int not null default 0, token_hash text, token_expires timestamptz, created_at timestamptz not null default now(), unique (nmls, email, sample), check (status <> 'approved' or checks is not null));
create table ft_client_lender (client_id uuid primary key references ft_clients(id) on delete cascade, lender_id uuid not null references ft_lenders(id) on delete cascade, ok_at timestamptz not null default now(), ok_text text not null);
create index ft_client_lender_l on ft_client_lender (lender_id);
create table ft_lender_docs (document_id uuid not null references ft_documents(id) on delete cascade, lender_id uuid not null references ft_lenders(id) on delete cascade, sent_at timestamptz not null default now(), primary key (document_id, lender_id));
create table ft_lender_opens (id bigint generated always as identity primary key, lender_id uuid not null references ft_lenders(id) on delete cascade, document_id uuid not null, name text not null, at timestamptz not null default now());
alter table ft_lenders enable row level security; alter table ft_client_lender enable row level security; alter table ft_lender_docs enable row level security; alter table ft_lender_opens enable row level security;
revoke all on ft_lenders, ft_client_lender, ft_lender_docs, ft_lender_opens from anon, authenticated;
create function ft_lender_try(p_id uuid) returns boolean language sql volatile security definer set search_path = '' as $$
  update public.ft_lenders set code_tries = code_tries + 1 where id = p_id and status = 'approved' and code_hash is not null and code_expires > now() and code_tries < 5 returning true $$;
revoke all on function ft_lender_try(uuid) from public, anon, authenticated; grant execute on function ft_lender_try(uuid) to service_role;
grant select, insert, update, delete on ft_lenders, ft_client_lender, ft_lender_docs, ft_lender_opens to service_role;
