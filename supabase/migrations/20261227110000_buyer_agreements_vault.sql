-- Every buyer agreement signed on FT Homebuyers, kept as its own permanent record tied to the client.
-- ft_clients only holds the latest signature; this keeps each one and never changes or loses it.
create table if not exists public.ft_signed_agreements (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null, -- no cascade on purpose: the record outlives the client row
  lead_id uuid,
  sample boolean not null default false,
  client_name text, client_phone text, client_email text, client_city text,
  signed_name text not null, signed_at timestamptz not null,
  version text, body text not null, pay text,
  doc_hash text not null,
  created_at timestamptz not null default now(),
  unique (client_id, signed_at)
);
create index if not exists ft_signed_agreements_lead on public.ft_signed_agreements (lead_id);
alter table public.ft_signed_agreements enable row level security;
revoke all on public.ft_signed_agreements from anon, authenticated;

create or replace function private.ft_keep_agreement() returns trigger language plpgsql security definer set search_path to '' as $$
declare l record;
begin
  if new.signed_at is null or new.signed_text is null or (tg_op = 'UPDATE' and old.signed_at is not distinct from new.signed_at) then return null; end if;
  select first_name, last_name, email into l from public.prephub_leads where id = new.lead_id;
  insert into public.ft_signed_agreements (client_id, lead_id, sample, client_name, client_phone, client_email, client_city, signed_name, signed_at, version, body, pay, doc_hash)
  values (new.id, new.lead_id, new.sample, coalesce(nullif(btrim(concat_ws(' ', l.first_name, l.last_name)), ''), new.first_name), new.phone, l.email, new.city, coalesce(new.signed_name, new.first_name), new.signed_at, new.signed_version, new.signed_text, new.signed_pay,
    encode(sha256(convert_to(concat_ws(E'\n', new.id, new.signed_name, new.signed_at, new.signed_version, new.signed_pay, new.signed_text), 'UTF8')), 'hex'))
  on conflict (client_id, signed_at) do nothing;
  return null;
end $$;
drop trigger if exists ft_keep_agreement on public.ft_clients;
create trigger ft_keep_agreement after insert or update of signed_at on public.ft_clients for each row execute function private.ft_keep_agreement();

-- Signed is signed: real records can't be edited or deleted.
create or replace function private.ft_agreement_locked() returns trigger language plpgsql set search_path to '' as $$
begin
  if old.sample then return case when tg_op = 'DELETE' then old else new end; end if;
  raise exception 'Signed buyer agreements are permanent records';
end $$;
drop trigger if exists ft_agreement_locked on public.ft_signed_agreements;
create trigger ft_agreement_locked before update or delete on public.ft_signed_agreements for each row execute function private.ft_agreement_locked();

create or replace function public.manager_buyer_agreements() returns jsonb language plpgsql stable security definer set search_path to '' as $$
begin
  if not exists (select 1 from public.manager_members where user_id = auth.uid() and active and role = 'owner') then
    raise exception 'Owner access required' using errcode = '42501';
  end if;
  return coalesce((select jsonb_agg(to_jsonb(a) - 'sample' - 'created_at' order by a.signed_at desc) from public.ft_signed_agreements a where not a.sample), '[]'::jsonb);
end $$;
revoke all on function public.manager_buyer_agreements() from public, anon;
grant execute on function public.manager_buyer_agreements() to authenticated, service_role;
