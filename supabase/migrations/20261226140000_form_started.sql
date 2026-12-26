-- People who gave their contact details on the home form and left before their results.
-- Nobody is texted, emailed or called from here, and nothing here becomes a lead until they finish.
create table if not exists public.form_started (
  form_key text primary key,            -- the lead_id the form will use if they finish
  first_name text not null, last_name text not null, email text not null, phone text not null,
  city text, zip text, home_price integer,
  may_contact boolean not null default false, -- they turned on calls and texts
  stopped_at text not null default 'credit' check (stopped_at in ('credit','income','job','taxes')), -- the question on their screen
  agreed_text text, agreed_version text,
  source text,
  started_at timestamptz not null default now(), updated_at timestamptz not null default now(), finished_at timestamptz
);
create index if not exists form_started_open on public.form_started (email) where finished_at is null;
create index if not exists form_started_when on public.form_started (started_at desc);
alter table public.form_started enable row level security;
revoke all on public.form_started from public, anon, authenticated;

-- The form is public, so this only ever adds or moves one unfinished form and never says what is on file.
create or replace function public.form_start(p jsonb) returns void
language plpgsql security definer set search_path to '' as $$
declare k text := p->>'lead_id'; e text := lower(btrim(p->>'email')); ph text := right(regexp_replace(coalesce(p->>'phone',''),'\D','','g'),10);
  st text := case when p->>'step' in ('credit','income','job','taxes') then p->>'step' else 'credit' end;
begin
  if length(p::text) > 4000 or coalesce(k,'') !~ '^DPA-[0-9]{13}-[A-Z0-9]{3,8}$' or coalesce(e,'') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(ph) <> 10
    or btrim(coalesce(p->>'first_name','')) = '' then return; end if;
  update public.form_started set stopped_at = st, updated_at = now() where form_key = k and email = e and finished_at is null;
  if found or exists (select 1 from public.form_started where form_key = k) then return; end if;
  -- Already a lead, so there is nothing unfinished to show.
  if exists (select 1 from public.prephub_leads where lower(email) = e) then return; end if;
  if (select count(*) from public.form_started where started_at > now() - interval '1 hour') >= 200 then return; end if;
  insert into public.form_started(form_key,first_name,last_name,email,phone,city,zip,home_price,may_contact,stopped_at,agreed_text,agreed_version,source)
  values (k,left(btrim(p->>'first_name'),80),left(btrim(coalesce(p->>'last_name','')),80),left(e,200),ph,left(p->>'city',80),left(p->>'zip',10),
    case when p->>'home_price' ~ '^[0-9]{1,8}$' then (p->>'home_price')::int end,coalesce(p->>'may_contact' = 'true',false),st,
    left(p->>'agreed_text',300),left(p->>'agreed_version',20),left(p->>'source',150))
  on conflict do nothing;
end $$;
revoke all on function public.form_start(jsonb) from public;
grant execute on function public.form_start(jsonb) to anon, authenticated, service_role;

-- The moment they become a lead, they leave this list. A problem here never blocks a lead.
create or replace function private.form_started_done() returns trigger language plpgsql security definer set search_path to '' as $$
begin
  begin
    update public.form_started set finished_at = now() where finished_at is null and (email = lower(new.email) or form_key = new.lead_id);
  exception when others then raise warning 'form_started: %', sqlerrm; end;
  return null;
end $$;
drop trigger if exists z_form_started_done on public.prephub_leads;
create trigger z_form_started_done after insert or update of assessment on public.prephub_leads for each row execute function private.form_started_done();

create or replace function public.manager_form_started() returns jsonb language plpgsql stable security definer set search_path to '' as $$
begin
  if not private.is_manager() then raise exception 'Manager access required' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(to_jsonb(q) order by q.at desc) from (
    select distinct on (s.email) s.form_key id, btrim(s.first_name||' '||s.last_name) as name, s.email, s.phone, s.city, s.may_contact ok, s.stopped_at step, s.started_at at
    from public.form_started s where s.finished_at is null and s.started_at > now() - interval '90 days' and s.updated_at < now() - interval '15 minutes'
      and not public.ws_is_test_lead(s.form_key, s.email, null) order by s.email, s.started_at desc) q), '[]'::jsonb);
end $$;
revoke all on function public.manager_form_started() from public, anon;
grant execute on function public.manager_form_started() to authenticated, service_role;

-- The Manager reloads when someone joins or leaves the list.
do $$ declare d text := pg_get_functiondef('public.manager_change_stamp'::regproc); begin
  if d not like '%form_started%' then
    d := replace(d, 'union all select ''ws_hub_pool''', 'union all select ''form_started'' as t, count(*) filter (where x.finished_at is null and x.updated_at < now() - interval ''15 minutes'') as n, max(x.xmin::text::bigint) as v from public.form_started x' || E'\n      union all select ''ws_hub_pool''');
    if d not like '%form_started%' then raise exception 'manager_change_stamp changed shape'; end if;
    execute d;
  end if;
end $$;
