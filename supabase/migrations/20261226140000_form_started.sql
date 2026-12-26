-- People who gave their contact details on the home form and left before their results.
-- Nothing here becomes a lead until they finish. Reminders to finish are at the bottom of this file.
create table if not exists public.form_started (
  form_key text primary key,            -- the lead_id the form will use if they finish
  first_name text not null, last_name text not null, email text not null, phone text not null,
  city text, state text, zip text, home_price integer,
  token text not null unique default translate(encode(extensions.gen_random_bytes(12),'base64'),'+/','-_'), -- opens their own form from a reminder
  may_contact boolean not null default false, -- they turned on calls and texts
  contact_wording text, contact_at timestamptz,   -- the exact words beside the switch, and when they turned it on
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
  ok boolean := coalesce(p->>'may_contact' = 'true' and btrim(coalesce(p->>'contact_wording','')) <> '',false);
begin
  if length(p::text) > 4000 or coalesce(k,'') !~ '^DPA-[0-9]{13}-[A-Z0-9]{3,8}$' or coalesce(e,'') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(ph) <> 10
    or btrim(coalesce(p->>'first_name','')) = '' then return; end if;
  update public.form_started set stopped_at = st, updated_at = now(), phone = ph, may_contact = ok,
    contact_wording = case when ok then left(p->>'contact_wording',300) end, contact_at = case when ok then coalesce(contact_at,now()) end
    where form_key = k and email = e and finished_at is null;
  if found or exists (select 1 from public.form_started where form_key = k) then return; end if;
  -- Already a lead, so there is nothing unfinished to show.
  if exists (select 1 from public.prephub_leads where lower(email) = e) then return; end if;
  if (select count(*) from public.form_started where started_at > now() - interval '1 hour') >= 200 then return; end if;
  insert into public.form_started(form_key,first_name,last_name,email,phone,city,state,zip,home_price,may_contact,contact_wording,contact_at,stopped_at,agreed_text,agreed_version,source)
  values (k,left(btrim(p->>'first_name'),80),left(btrim(coalesce(p->>'last_name','')),80),left(e,200),ph,left(p->>'city',80),left(p->>'state',40),left(p->>'zip',10),
    case when p->>'home_price' ~ '^[0-9]{1,8}$' then (p->>'home_price')::int end,ok,case when ok then left(p->>'contact_wording',300) end,case when ok then now() end,st,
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

-- Reminders to finish. At most one of each per person, and only while they are unfinished.
create table if not exists private.form_finish_settings (id boolean primary key default true check (id), messages_on boolean not null default true, calls_on boolean not null default true);
insert into private.form_finish_settings (id) values (true) on conflict do nothing;
create table if not exists private.form_finish_messages (
  id uuid primary key default gen_random_uuid(),
  form_key text not null references public.form_started(form_key) on delete cascade,
  kind text not null check (kind in ('text','email','email_next_day','call')),
  email text not null, phone text not null,
  status text not null default 'sending', provider_id text, detail text,
  result jsonb not null default '{}'::jsonb, transcript jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(), ended_at timestamptz,
  unique (form_key, kind)
);
create index if not exists form_finish_messages_person on private.form_finish_messages (email, kind, created_at desc);
alter table private.form_finish_settings enable row level security;
alter table private.form_finish_messages enable row level security;
revoke all on private.form_finish_settings, private.form_finish_messages from public, anon, authenticated;

-- Still unfinished, not a lead under this email or phone, and has not opted out of anything.
create or replace function private.form_finish_open(s public.form_started) returns boolean
language sql stable security definer set search_path to '' as $$
  select s.finished_at is null and not public.ws_sms_stopped(s.phone)
    and not exists (select 1 from public.prephub_email_suppressions x where lower(x.email) = s.email)
    and not exists (select 1 from public.prephub_phone_suppressions x where right(regexp_replace(x.phone,'\D','','g'),10) = s.phone)
    and not exists (select 1 from public.prephub_leads l where lower(l.email) = s.email or right(regexp_replace(coalesce(l.phone,''),'\D','','g'),10) = s.phone)
$$;
-- Texts and calls need the switch on. Daisy calls only on this exact line, whose Terms popup names her.
create or replace function private.form_finish_may(s public.form_started, k text) returns boolean
language sql stable security definer set search_path to '' as $$
  select private.form_finish_open(s) and case k when 'text' then s.may_contact and s.contact_at is not null
    when 'call' then s.may_contact and s.contact_at is not null and s.contact_wording = 'Yes, I want calls and texts to help me get access to down payment assistance'
    when 'email' then not s.may_contact else true end
$$;
-- 9 AM to 8 PM where they live: Eastern for ZIP codes 0 to 3, and noon to 8 PM Eastern everywhere else. Emails: 8 AM to 9 PM Eastern.
create or replace function private.form_finish_hours(k text, z text, at timestamptz default now()) returns boolean
language sql stable set search_path to '' as $$
  select case when k like 'email%' then (at at time zone 'America/New_York')::time between '08:00' and '20:59'
    else (at at time zone 'America/New_York')::time between case when coalesce(z,'') ~ '^[0-3]' then time '09:00' else time '12:00' end and '19:59' end
$$;

create or replace function private.form_finish_due() returns table (form_key text, kind text)
language sql stable security definer set search_path to '' as $$
  select distinct on (s.email) s.form_key, k.kind
  from public.form_started s
  cross join lateral (values (1,'text',interval '1 hour'),(2,'email',interval '1 hour'),(3,'email_next_day',interval '24 hours'),(4,'call',interval '48 hours')) k(n,kind,wait)
  cross join private.form_finish_settings g
  where g.id and g.messages_on and (k.kind <> 'call' or g.calls_on)
    and s.finished_at is null and s.updated_at <= now() - k.wait and s.updated_at > now() - interval '5 days'
    and not exists (select 1 from public.form_started n where n.email = s.email and n.started_at > s.started_at)
    and not exists (select 1 from private.form_finish_messages m where (m.email = s.email or m.phone = s.phone) and m.kind = k.kind and m.created_at > now() - interval '30 days')
    -- Someone who already had the next-day email is not sent the first one.
    and not (k.kind = 'email' and exists (select 1 from private.form_finish_messages m where m.email = s.email and m.created_at > now() - interval '30 days'))
    and not exists (select 1 from private.form_finish_messages m where (m.email = s.email or m.phone = s.phone) and m.created_at > now() - interval '4 hours')
    and private.form_finish_hours(k.kind, s.zip) and private.form_finish_may(s, k.kind)
    and (k.kind <> 'call' or not exists (select 1 from public.ws_realtors where kind = 'doug' and blocked ? to_char(now() at time zone 'America/New_York','YYYY-MM-DD')))
    and not public.ws_is_test_lead(s.form_key, s.email, null)
  order by s.email, k.n
$$;
-- Each one is written down before it goes out, so nothing can ever go twice.
create or replace function public.form_finish_claim(p_test text default null, p_kind text default null) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare out jsonb;
begin
  perform pg_advisory_xact_lock(hashtext('form_finish'));
  if p_test is not null then -- our own tests, to our own addresses only
    if not exists (select 1 from public.form_started s where s.form_key = p_test and public.ws_is_test_lead(s.form_key, s.email, null)) then raise exception 'Test forms only'; end if;
    delete from private.form_finish_messages where form_key = p_test and kind = p_kind;
  end if;
  with due as (select * from private.form_finish_due() where p_test is null union all select p_test, p_kind where p_test is not null limit 25),
  put as (insert into private.form_finish_messages (form_key,kind,email,phone,result)
    select d.form_key, d.kind, s.email, s.phone, case when p_test is null then '{}'::jsonb else '{"owner_test":true}'::jsonb end from due d join public.form_started s using (form_key) on conflict do nothing returning *)
  select coalesce(jsonb_agg(jsonb_build_object('id',put.id,'kind',put.kind,'first',s.first_name,'email',s.email,'phone',s.phone,'token',s.token,'may_contact',s.may_contact)),'[]'::jsonb) into out
  from put join public.form_started s using (form_key);
  return out;
end $$;
create or replace function public.form_finish_result(p_id uuid, p_status text, p_provider text default null, p_detail text default null) returns void
language sql security definer set search_path to '' as $$
  update private.form_finish_messages set status = p_status, provider_id = coalesce(p_provider,provider_id), detail = left(p_detail,300) where id = p_id
$$;
-- What a reminder's button needs to put them back on their own form.
create or replace function public.form_finish_resume(p_token text) returns jsonb
language sql stable security definer set search_path to '' as $$
  select jsonb_build_object('lead_id',s.form_key,'first_name',s.first_name,'last_name',s.last_name,'email',s.email,'phone',s.phone,'city',s.city,'state',s.state,'zip',s.zip,'home_price',s.home_price,
    'may_contact',s.may_contact,'agreed_text',s.agreed_text,'agreed_version',s.agreed_version,'agreed_at',s.started_at)
  from public.form_started s where s.token = p_token and s.finished_at is null and s.started_at > now() - interval '30 days'
$$;
-- Daisy's call: permission is checked again right before the phone rings.
create or replace function public.form_finish_call(p_id uuid, p_action text, p jsonb default '{}') returns jsonb
language plpgsql security definer set search_path to '' as $$
declare m private.form_finish_messages; s public.form_started;
begin
  select * into m from private.form_finish_messages where id = p_id and kind = 'call'; select * into s from public.form_started where form_key = m.form_key;
  if m.id is null then return null; end if;
  if p_action = 'context' then
    return jsonb_build_object('first',s.first_name,'phone',s.phone,'token',s.token,'step',s.stopped_at,'scene',m.result->>'scene','loop',m.result->>'mode' = 'loop',
      'ok',m.status = 'dialing' and (m.result ? 'owner_test' or private.form_finish_may(s,'call') and private.form_finish_hours('call',s.zip)));
  elsif p_action = 'save' then update private.form_finish_messages set result = result || p where id = p_id;
  elsif p_action = 'note' then update private.form_finish_messages set result = result || jsonb_build_object('notes',coalesce(result->'notes','[]'::jsonb) || jsonb_build_array(left(p->>'note',400))) where id = p_id;
  elsif p_action = 'stop' then
    update private.form_finish_messages set result = result || '{"stopped":true}'::jsonb where id = p_id;
    if not m.result ? 'owner_test' then
      update public.form_started set may_contact = false where phone = s.phone;
      insert into public.prephub_phone_suppressions (phone,source) select '+1'||s.phone,'form_finish_call' on conflict do nothing;
    end if;
  elsif p_action = 'end' then
    update private.form_finish_messages set status = case when p->>'no_answer' = 'true' then 'no_answer' when p->>'status' = 'failed' then 'failed' else 'done' end,
      transcript = coalesce(p->'transcript','[]'::jsonb), provider_id = coalesce(p->>'sid',provider_id), ended_at = now() where id = p_id;
  end if;
  return '{"ok":true}'::jsonb;
end $$;
create or replace function private.form_finish_tick() returns void language plpgsql security definer set search_path to '' as $$
begin
  update private.form_finish_messages set status = 'failed', detail = 'No answer from the sender' where status in ('sending','dialing') and created_at < now() - interval '20 minutes';
  if exists (select 1 from private.form_finish_due()) then
    perform net.http_post(url := 'https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/form-finish',
      headers := jsonb_build_object('Content-Type','application/json','x-worker-secret',public.prephub_autopilot_secret()), body := '{"action":"work"}'::jsonb, timeout_milliseconds := 60000);
  end if;
end $$;
revoke all on function private.form_finish_open(public.form_started), private.form_finish_may(public.form_started,text), private.form_finish_hours(text,text,timestamptz), private.form_finish_due(), private.form_finish_tick(),
  public.form_finish_claim(text,text), public.form_finish_result(uuid,text,text,text), public.form_finish_resume(text), public.form_finish_call(uuid,text,jsonb) from public, anon, authenticated;
grant execute on function public.form_finish_claim(text,text), public.form_finish_result(uuid,text,text,text), public.form_finish_resume(text), public.form_finish_call(uuid,text,jsonb) to service_role;
select cron.schedule('form-finish', '*/5 * * * *', 'select private.form_finish_tick()');

create or replace function public.manager_form_started() returns jsonb language plpgsql stable security definer set search_path to '' as $$
begin
  if not private.is_manager() then raise exception 'Manager access required' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(to_jsonb(q) order by q.at desc) from (
    select distinct on (s.email) s.form_key id, btrim(s.first_name||' '||s.last_name) as name, s.email, s.phone, s.city, s.may_contact ok, s.stopped_at step, s.started_at at,
      (select jsonb_build_object('kind',m.kind,'status',m.status,'at',m.created_at,'outcome',m.result->>'outcome') from private.form_finish_messages m where m.form_key = s.form_key order by m.created_at desc limit 1) last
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

-- The switch has new words from this release. The Terms popup beside it covers calls by Daisy, so its yes covers her calls too, and the record keeps both.
do $$ declare d text := pg_get_functiondef('private.dpa_save_permissions(public.prephub_leads)'::regprocedure); o text := d; begin
  if d not like '%named boolean%' then
    d := replace(d, 'ticked boolean := coalesce(v', 'named boolean := coalesce(a->>''form_version'' >= ''home-steps-2026-12-27'' and steps,false);' || E'\n  ticked boolean := coalesce(v');
    d := replace(d, E'\nbegin\n', E'\nbegin\n  if named then shown := ''Yes, I want calls and texts to help me get access to down payment assistance''; end if;\n');
    d := replace(d, '''ai_call'', not steps and (booking or ticked),', '''ai_call'', case when named then texts else not steps and (booking or ticked) end,');
    d := replace(d, 'case when steps then ''not_checked'' when ticked', 'case when named and texts then ''checkbox'' when steps then ''not_checked'' when ticked');
    d := replace(d, 'case when steps then ''Not asked about AI calls.', 'case when named then shown || ''. Terms popup, Calls: I agree to be called by DPA Help Center, including by its AI assistant Daisy, at the number provided.'' when steps then ''Not asked about AI calls.');
    if d not like '%case when named then texts%' or d not like '%named and texts then%' or d not like '%when named then shown%' or d not like '%if named then shown%' then raise exception 'dpa_save_permissions changed shape'; end if;
    execute d;
  end if;
end $$;
