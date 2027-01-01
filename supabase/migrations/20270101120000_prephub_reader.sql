-- What the reader found in each uploaded file. Only the server can touch it; the page gets it through the prephub-reader function.
create table if not exists public.prephub_reads (
  document_id uuid primary key,
  lead_id uuid not null references public.prephub_leads(id) on delete cascade,
  source text not null check (source in ('document','report')),
  facts jsonb not null,
  model text not null,
  tokens_in integer not null default 0,
  tokens_out integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists prephub_reads_lead_idx on public.prephub_reads(lead_id, created_at desc);
alter table public.prephub_reads enable row level security;
revoke all on public.prephub_reads from public, anon, authenticated;
grant select, insert, update, delete on public.prephub_reads to service_role;
