-- Sign in to LeadLeve with a cell phone. Only numbers on this list can, and each one opens only its own section.
create table private.ws_phones (phone text primary key check (phone ~ '^[2-9]\d{9}$'), workspace_id uuid not null references public.ws_workspaces(id) on delete cascade, email text not null, added_at timestamptz not null default now());
create table private.ws_phone_codes (id bigint generated always as identity primary key, phone text not null, code_hash text not null, ip text, tries int not null default 0, used_at timestamptz, created_at timestamptz not null default now());
create index on private.ws_phone_codes (phone, created_at);
alter table private.ws_phones enable row level security;
alter table private.ws_phone_codes enable row level security;
revoke all on private.ws_phones, private.ws_phone_codes from public, anon, authenticated;

create function public.leve_phone_start(p_phone text, p_hash text, p_ip text) returns text language plpgsql security definer set search_path to '' as $$
begin
  perform pg_advisory_xact_lock(hashtext('leve-phone:' || p_phone));
  if (select count(*) from private.ws_phone_codes where phone = p_phone and created_at > now() - interval '1 hour') >= 5
    or (select count(*) from private.ws_phone_codes where ip = p_ip and created_at > now() - interval '1 hour') >= 15 then return 'limit'; end if;
  insert into private.ws_phone_codes (phone, code_hash, ip) values (p_phone, p_hash, p_ip);
  return case when exists (select 1 from private.ws_phones f join public.ws_workspaces w on w.id = f.workspace_id and w.status = 'active' where f.phone = p_phone) then 'send' else 'quiet' end;
end $$;
-- The right code within 10 minutes opens a 30-day session. Five wrong tries end that code.
create function public.leve_phone_verify(p_phone text, p_hash text, p_token text) returns text language plpgsql security definer set search_path to '' as $$
declare c private.ws_phone_codes; f record;
begin
  select * into c from private.ws_phone_codes where phone = p_phone and used_at is null and created_at > now() - interval '10 minutes' order by created_at desc limit 1 for update;
  if c.id is null or c.tries >= 5 then return null; end if;
  if c.code_hash <> p_hash then update private.ws_phone_codes set tries = tries + 1 where id = c.id; return null; end if;
  update private.ws_phone_codes set used_at = now() where id = c.id;
  select p.workspace_id, p.email, w.industry into f from private.ws_phones p join public.ws_workspaces w on w.id = p.workspace_id and w.status = 'active'
    join public.ws_members m on m.workspace_id = p.workspace_id and m.email = p.email where p.phone = p_phone;
  if f.workspace_id is null then return null; end if;
  insert into public.ws_sessions (token_hash, email, workspace_id, expires_at) values (p_token, f.email, f.workspace_id, now() + interval '30 days');
  return case f.industry when 'tax' then '/taxleve/' when 'mortgage' then '/mortgageleve/' else '/app/' end;
end $$;
revoke all on function public.leve_phone_start(text, text, text), public.leve_phone_verify(text, text, text) from public, anon, authenticated;
grant execute on function public.leve_phone_start(text, text, text), public.leve_phone_verify(text, text, text) to service_role;

-- The tax professional signs in to TaxLeve with the number already on file for tax requests.
do $$ declare ws uuid := private.tl_ws(); ph text; begin
  select right(regexp_replace(phone, '\D', '', 'g'), 10) into strict ph from private.tax_partner limit 1;
  insert into public.ws_members (workspace_id, email, role) values (ws, 'phone-' || ph, 'member');
  insert into private.ws_phones (phone, workspace_id, email) values (ph, ws, 'phone-' || ph);
end $$;
