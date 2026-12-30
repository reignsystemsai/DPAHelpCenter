-- From a finished application to the keys. Twelve steps; each one has one person it is on, and the next starts when it is marked done.
-- The words live in manager/home-track.mjs. This file decides who gets what and when.
create table private.home_settings (id boolean primary key default true check (id), sending boolean not null default false, on_since timestamptz, owner_phone text not null default '6892828783');
insert into private.home_settings (id) values (true);
-- What only the team knows about a client's file. The letter is private until Send congratulations is pushed.
create table private.home_files (lead_id uuid primary key references public.prephub_leads(id) on delete cascade, talked_at timestamptz, sent_at timestamptz, letter_path text, letter_name text, letter_type text, letter_size integer, good_until date, approved_at timestamptz, not_yet_at timestamptz, not_yet_area text check (not_yet_area in ('credit','savings','income')),
  contacted_at timestamptz,
  -- Two links, so the realtor's can never open the client's papers. The client's works for two weeks after each message.
  client_token text not null unique default translate(encode(extensions.gen_random_bytes(9),'base64'),'+/','Zq'), realtor_token text not null unique default translate(encode(extensions.gen_random_bytes(9),'base64'),'+/','Zq'), client_until timestamptz, updated_at timestamptz not null default now());
-- When each step was first seen as done. Unmarking a step removes it.
create table private.home_marks (lead_id uuid references public.prephub_leads(id) on delete cascade, step text, at timestamptz not null default now(), primary key (lead_id, step));
create table private.home_sends (id uuid primary key default gen_random_uuid(), lead_id uuid not null references public.prephub_leads(id) on delete cascade, touch text not null, who text not null default 'client' check (who in ('client','realtor','owner')), channel text not null check (channel in ('sms','email','call')),
  status text not null default 'claimed', due_at timestamptz not null default now(), data jsonb not null default '{}', words text, provider_id text, created_at timestamptz not null default now(), sent_at timestamptz, unique (lead_id, touch, who, channel));
alter table private.home_settings enable row level security; alter table private.home_files enable row level security; alter table private.home_marks enable row level security; alter table private.home_sends enable row level security;
revoke all on private.home_settings, private.home_files, private.home_marks, private.home_sends from public, anon, authenticated;
alter table private.welcome_calls drop constraint welcome_calls_kind_check, add constraint welcome_calls_kind_check check (kind in ('first','retry','callback','track'));

create function private.home_date(p text) returns date language plpgsql immutable set search_path to '' as $$ begin return nullif(btrim(left(p,10)),'')::date; exception when others then return null; end $$;
create function private.home_time(p text) returns timestamptz language plpgsql stable set search_path to '' as $$ begin if p !~ '^\d{4}-\d\d-\d\dT\d\d:\d\d' then return null; end if; return left(p,16)::timestamp at time zone 'America/New_York'; exception when others then return null; end $$;

-- Everything known about each file, from the Manager's fields and the realtor's tools together.
create function private.home_state() returns table (lead_id uuid, first_name text, submitted timestamptz, talked timestamptz, booked timestamptz, papers timestamptz, sent timestamptz, approved timestamptz, not_yet timestamptz, not_yet_area text, contacted timestamptz, meeting timestamptz, showing timestamptz, contract timestamptz, deposit timestamptz, deposit_due date,
  insp_booked boolean, insured boolean, insp_in timestamptz, insp_due date, decided boolean, ordered timestamptz, good timestamptz, low boolean, needs text, clear timestamptz, disclosure boolean, closing timestamptz, closing_day date, closed timestamptz, signed_here boolean, replied timestamptz, texts boolean, emails boolean, realtor text, realtor_phone text, good_until date)
language sql stable security definer set search_path to '' as $$
  select l.id, l.first_name, a.submitted_at, coalesce(h.talked_at, b.completed_at), case when b.slot > now() - interval '1 hour' and b.completed_at is null and not private.call_closed(b.id, b.slot) then b.slot end,
    case when (select bool_and((i->>'done')::boolean) from jsonb_array_elements(p.f->'items') i where i->>'step' = '5' and i->>'k' <> 'rep') then coalesce((select max((i->>'at')::timestamptz) from jsonb_array_elements(p.f->'items') i where i->>'step' = '5' and i->>'k' <> 'rep'), now()) end,
    coalesce(h.sent_at, case when o.preapproval_received then o.updated_at end), case when h.not_yet_at is null then h.approved_at end, h.not_yet_at, h.not_yet_area,
    least(h.contacted_at, mb.made, case when b.booked_at > h.approved_at then b.booked_at end, sh.first_at), mb.slot, greatest(sh.last_at, case when w->>'showingStatus' in ('Scheduled','Complete') then private.home_time(w->>'preferredShowingTime') end),
    coalesce((f.steps#>>'{contract,done}')::timestamptz, case when w->>'executedContractReceived' = 'Yes' or o.pipeline_stage in ('Under Contract','Clear to Close','Closed Date') then coalesce(private.home_date(w->>'contractDate')::timestamptz, o.updated_at) end),
    coalesce((f.steps#>>'{deposit,done}')::timestamptz, case when w->>'earnestMoney' in ('Deposited','Confirmed by title') then o.updated_at end), coalesce(private.home_date(w->>'earnestMoneyDueDate'), private.home_date(f.steps#>>'{deposit,due}')),
    coalesce(w->>'callInspector' = 'Confirmed' or private.home_date(w->>'inspectionDate') is not null or f.deal ? 'inspector' and f.deal->'inspector' <> 'null', false), coalesce(w->>'insuranceBinderReceived' = 'Received' or f.steps#>>'{insurance,done}' is not null, false),
    coalesce((f.steps#>>'{inspection,done}')::timestamptz, case when w->>'inspectionResults' in ('Passed','Issues found') then o.updated_at end), coalesce(private.home_date(w->>'inspectionDeadline'), private.home_date(f.steps#>>'{inspection,due}')), coalesce(w->>'movingForward' in ('Yes','No'), false),
    case when w->>'appraisalStatus' in ('Ordered','Scheduled','Completed') or f.deal->>'appraisal' in ('ordered','scheduled','done','in') then o.updated_at end, case when w->>'appraisalResult' = 'Good' then o.updated_at end, coalesce(w->>'appraisalResult' = 'Low', false),
    nullif(btrim(coalesce(nullif(w->>'loanNeeds','—'), f.deal->>'needs', '')),''), case when w->>'clearToClose' = 'Yes' or o.pipeline_stage in ('Clear to Close','Closed Date') then o.updated_at end, coalesce(w->>'closingDisclosureReceived' in ('Sent','Received','Signed'), false),
    private.home_time(w->>'closingDateTime'), coalesce(private.home_date(w->>'closingDateTime'), private.home_date(f.steps#>>'{keys,due}')), coalesce((f.steps#>>'{keys,done}')::timestamptz, case when w->>'fundingStatus' in ('Funded','Closed') or o.pipeline_stage = 'Closed Date' then o.updated_at end),
    f.steps#>>'{contract,done}' is not null and exists (select 1 from public.ft_offers q where q.client_id = f.id and q.kind is distinct from 'agreement' and q.status = 'signed'),
    (select max(m.occurred_at) from public.lead_communications m where m.lead_id = l.id and m.direction = 'inbound' and m.channel in ('sms','email')), private.prephub_sms_can_send(l.id, private.prephub_e164(l.phone)), public.prephub_audit_consent_email_allowed(l.id),
    nullif(nullif(btrim(w->>'realtorName'),'—'),''), right(regexp_replace(coalesce(w->>'realtorPhone',''),'\D','','g'),10), h.good_until
  from public.prephub_leads l join public.lead_operations o on o.lead_id = l.id cross join lateral (select coalesce(o.transaction_workflow,'{}') w) w0
    left join public.prephub_applications a on a.lead_id = l.id left join private.home_files h on h.lead_id = l.id left join private.doug_live_bookings b on b.lead_id = l.id
    left join lateral (select * from public.ft_clients c where c.lead_id = l.id and not c.sample order by c.created_at desc limit 1) f on true
    left join lateral (select max(x.slot) filter (where x.status = 'confirmed') slot, min(x.created_at) filter (where x.status in ('pending','confirmed','done')) made from public.meet_bookings x join public.dpa_ready_people r on r.id = x.person_id where r.lead_id = l.id) mb on true
    left join lateral (select min(s.created_at) first_at, max(s.slot) last_at from public.ft_showings s where s.client_id = f.id and s.status = 'confirmed') sh on true
    cross join lateral (select case when a.submitted_at is not null or h.lead_id is not null then private.prephub_file(l.id) end f) p
  where o.archived_at is null and o.deleted_at is null and o.purging_at is null and (a.submitted_at is not null or h.lead_id is not null or o.preapproval_received)
    and not public.ws_is_test_lead(l.lead_id, l.email, l.assessment) and not private.prephub_report_cohort(l.id);
$$;
-- The date a step was first seen as done. A step the team un-marks goes away.
create function private.home_sync() returns void language plpgsql security definer set search_path to '' as $$
begin
  create temp table if not exists home_now (lead_id uuid, step text, at timestamptz) on commit drop; truncate home_now;
  insert into home_now select s.lead_id, k.step, k.at from private.home_state() s cross join lateral (values ('submitted',s.submitted),('talked',s.talked),('papers',s.papers),('sent',s.sent),('approved',s.approved),('contract',s.contract),('deposit',s.deposit),('insp_in',s.insp_in),('ordered',s.ordered),('good',s.good),('clear',s.clear),('closed',s.closed)) k(step, at) where k.at is not null;
  delete from private.home_marks m where not exists (select 1 from home_now n where n.lead_id = m.lead_id and n.step = m.step);
  insert into private.home_marks (lead_id, step, at) select lead_id, step, case when step in ('submitted','talked','sent','approved') then at else now() end from home_now on conflict do nothing;
end $$;

create function private.home_day(p timestamptz) returns integer language sql stable set search_path to '' as $$ select timezone('America/New_York',now())::date - private.first_day(p) + 1; $$;
create function public.home_claim() returns jsonb language plpgsql security definer set search_path to '' as $$
declare st private.home_settings; et time := timezone('America/New_York',now())::time; today date := timezone('America/New_York',now())::date; morn boolean; eve boolean; mail boolean; day_ boolean; out jsonb;
begin
  perform pg_advisory_xact_lock(hashtext('home_track')); select * into st from private.home_settings where id; perform private.home_sync(); if not st.sending or st.on_since is null then return '[]'; end if;
  morn := et between '11:00' and '16:59'; eve := et between '18:00' and '19:44'; mail := et between '10:00' and '16:59'; day_ := et between '08:00' and '20:30';
  insert into private.home_sends (lead_id, touch, who, channel, data)
  select q.lead_id, q.touch, q.who, case when q.who = 'client' and q.channel = 'sms' and not q.texts then 'email' else q.channel end, q.data from (
    with s as (select x.*, coalesce(m.k,'{}') k, coalesce(to_char((m.k->>'contract')::timestamptz,'YYMMDDHH24MI'),'') deal from private.home_state() x left join lateral (select jsonb_object_agg(z.step, z.at) k from private.home_marks z where z.lead_id = x.lead_id) m on true),
    a as (select s.*, (k->>'submitted')::timestamptz >= st.on_since as fresh, not_yet is null and k->>'sent' is null and k->>'approved' is null and k->>'contract' is null as early, k->>'approved' is not null and k->>'contract' is null and not_yet is null as looking, k->>'contract' is not null and k->>'closed' is null as buying,
      private.home_day((k->>'submitted')::timestamptz) d2, private.home_day((k->>'talked')::timestamptz) d3, private.home_day((k->>'approved')::timestamptz) d5, private.home_day((k->>'contract')::timestamptz) d6, extract(epoch from now() - (k->>'approved')::timestamptz) / 3600 hrs,
      exists (select 1 from private.welcome_calls c where c.lead_id = s.lead_id and (c.status = 'dialing' or c.created_at > now() - interval '12 hours' or not c.callback_done and c.callback_at > now() - interval '2 hours')) called from s)
    -- 2. The call. Nothing here once it is booked or done.
    select lead_id, 'book2' touch, 'client' who, 'sms' channel, texts, '{}'::jsonb data, true ok from a where fresh and early and booked is null and k->>'talked' is null and coalesce(replied < submitted, true) and d2 = 2 and morn
    union all select lead_id, 'book3', 'client', 'call', texts, '{}', not called from a where fresh and early and booked is null and k->>'talked' is null and coalesce(replied < submitted, true) and d2 = 3 and eve
    union all select lead_id, 'book5', 'client', 'email', texts, '{}', true from a where fresh and early and booked is null and k->>'talked' is null and coalesce(replied < submitted, true) and d2 = 5 and mail
    -- 3. The papers.
    union all select lead_id, 'papers1', 'client', 'sms', texts, '{}', true from a where early and k->>'papers' is null and (k->>'talked')::timestamptz > greatest(st.on_since, now() - interval '20 hours') and day_
    union all select lead_id, 'papers2', 'client', 'sms', texts, '{}', true from a where early and k->>'papers' is null and (k->>'talked')::timestamptz > st.on_since and coalesce(replied < (k->>'talked')::timestamptz, true) and d3 = 2 and morn
    union all select lead_id, 'papers4', 'client', 'call', texts, '{}', not called from a where early and k->>'papers' is null and (k->>'talked')::timestamptz > st.on_since and coalesce(replied < (k->>'talked')::timestamptz, true) and d3 = 4 and eve
    union all select lead_id, 'papersin', 'client', 'sms', texts, '{}', true from a where early and k->>'talked' is not null and (k->>'papers')::timestamptz > greatest(st.on_since, now() - interval '20 hours') and day_
    -- 5. The realtor. The letter itself goes out when Send congratulations is pushed.
    union all select lead_id, 'called1', 'realtor', 'sms', texts, '{}', true from a where looking and approved > st.on_since and contacted is null and hrs >= 1 and d5 <= 2 and et between '09:00' and '19:00'
    union all select lead_id, 'calledeod', 'owner', 'sms', texts, '{}', true from a where looking and approved > st.on_since and contacted is null and hrs >= 2 and d5 <= 3 and et between '18:00' and '20:00'
    union all select lead_id, 'meet2', 'client', 'sms', texts, '{}', true from a where looking and approved > st.on_since and contacted is null and coalesce(replied < approved, true) and d5 = 2 and morn
    union all select lead_id, 'meet3', 'client', 'call', texts, '{}', not called from a where looking and approved > st.on_since and contacted is null and coalesce(replied < approved, true) and d5 = 3 and eve
    union all select lead_id, 'meetday:'||today, 'client', 'sms', texts, jsonb_build_object('at',meeting), true from a where looking and timezone('America/New_York',meeting)::date = today and meeting > now() + interval '1 hour' and et between '08:30' and '11:30'
    union all select lead_id, 'homes:'||today, 'client', 'sms', texts, '{}', true from a where looking and timezone('America/New_York',showing)::date = today and showing < now() - interval '1 hour' and et between '18:00' and '20:00'
    union all select lead_id, 'quiet:'||floor(extract(epoch from now() - greatest(approved, showing))/604800), 'client', 'sms', texts, '{}', true from a where looking and approved > st.on_since and contacted is not null and coalesce(showing < now(), true) and coalesce(replied < now() - interval '7 days', true) and extract(epoch from now() - greatest(approved, showing))/604800 between 1 and 5 and morn
    union all select lead_id, 'expires:'||good_until, 'owner', 'sms', texts, jsonb_build_object('day',good_until), true from a where looking and good_until - 30 <= today and good_until >= today and morn
    -- 6 and 7. The contract and the deposit.
    union all select lead_id, 'contract:'||deal, 'client', 'sms', texts, '{}', not signed_here from a where buying and (k->>'contract')::timestamptz > greatest(st.on_since, now() - interval '20 hours') and day_
    union all select lead_id, 'contractcall:'||deal, 'client', 'call', texts, jsonb_build_object('due',deposit_due), not called from a where buying and k->>'deposit' is null and (k->>'contract')::timestamptz between greatest(st.on_since, now() - interval '30 hours') and now() - interval '45 minutes' and et between '09:00' and '19:44'
    union all select lead_id, 'deposit:'||deal, 'client', 'sms', texts, jsonb_build_object('due',deposit_due), true from a where buying and k->>'deposit' is null and (k->>'contract')::timestamptz between greatest(st.on_since, now() - interval '30 hours') and now() - interval '30 minutes' and day_
    union all select lead_id, 'depositcall:'||deal, 'client', 'call', texts, jsonb_build_object('due',deposit_due), not called from a where buying and k->>'deposit' is null and deposit_due - 1 = today and eve
    union all select lead_id, 'depositin:'||deal, 'client', 'sms', texts, '{}', true from a where buying and (k->>'deposit')::timestamptz > greatest(st.on_since, now() - interval '20 hours') and day_
    -- 8. Inspection and insurance.
    union all select lead_id, 'inspect:'||deal, 'client', 'sms', texts, jsonb_build_object('insp',insp_booked,'ins',insured,'due',insp_due), true from a where buying and (k->>'contract')::timestamptz > st.on_since and k->>'insp_in' is null and not (insp_booked and insured) and d6 = 2 and morn
    union all select lead_id, 'inspectcall:'||deal, 'client', 'call', texts, jsonb_build_object('due',insp_due), not called from a where buying and (k->>'contract')::timestamptz > st.on_since and k->>'insp_in' is null and not insp_booked and d6 = 3 and eve
    union all select lead_id, 'report:'||deal, 'client', 'sms', texts, jsonb_build_object('due',insp_due), true from a where buying and (k->>'insp_in')::timestamptz > greatest(st.on_since, now() - interval '20 hours') and day_
    union all select lead_id, 'decide:'||deal, w.who, 'sms', texts, jsonb_build_object('due',insp_due), true from a cross join (values ('owner'),('realtor')) w(who) where buying and not decided and k->>'ordered' is null and insp_due between today and today + 2 and mail and (w.who = 'owner' or realtor_phone ~ '^\d{10}$' and realtor_phone <> st.owner_phone)
    -- 9 and 10. The appraisal and final underwriting.
    union all select lead_id, 'ordered:'||deal, 'client', 'sms', texts, '{}', true from a where buying and k->>'good' is null and not low and (k->>'ordered')::timestamptz > greatest(st.on_since, now() - interval '20 hours') and day_
    union all select lead_id, 'good:'||deal, 'client', 'sms', texts, '{}', true from a where buying and (k->>'good')::timestamptz > greatest(st.on_since, now() - interval '20 hours') and day_
    union all select lead_id, 'need:'||left(md5(needs),10), 'client', 'sms', texts, jsonb_build_object('needs',needs), true from a where needs is not null and k->>'clear' is null and buying and day_
    union all select a.lead_id, 'needcall:'||left(md5(needs),10), 'client', 'call', texts, jsonb_build_object('needs',needs), not called from a where needs is not null and k->>'clear' is null and buying and eve and exists (select 1 from private.home_sends z where z.lead_id = a.lead_id and z.touch = 'need:'||left(md5(needs),10) and z.sent_at < date_trunc('day',now()))
    union all select a.lead_id, 'review:'||deal||':'||floor(extract(epoch from now() - (k->>'good')::timestamptz)/432000), 'client', 'sms', texts, '{}', not exists (select 1 from private.home_sends z where z.lead_id = a.lead_id and z.who = 'client' and z.sent_at > now() - interval '4 days') from a where buying and needs is null and k->>'clear' is null and extract(epoch from now() - (k->>'good')::timestamptz)/432000 between 1 and 4 and (k->>'good')::timestamptz > st.on_since and morn
    -- 11 and 12. Clear to close, and the keys.
    union all select lead_id, 'clear:'||deal, 'client', 'sms', texts, jsonb_build_object('at',closing,'day',closing_day), true from a where buying and (k->>'clear')::timestamptz > greatest(st.on_since, now() - interval '20 hours') and day_
    union all select lead_id, 'disclosure:'||deal, 'client', 'email', texts, jsonb_build_object('at',closing,'day',closing_day), true from a where buying and disclosure and coalesce(closing_day >= today, true) and day_
    union all select lead_id, 'wire:'||deal, 'client', 'sms', texts, jsonb_build_object('at',closing,'day',closing_day), true from a where buying and k->>'clear' is not null and closing_day - today between 1 and 2 and morn
    union all select lead_id, 'lastcall:'||deal, 'client', 'call', texts, jsonb_build_object('at',closing,'day',closing_day), not called from a where buying and k->>'clear' is not null and closing_day - 1 = today and eve
    union all select lead_id, 'closed', 'client', 'sms', texts, '{}', true from a where (k->>'closed')::timestamptz > greatest(st.on_since, now() - interval '20 hours') and day_
    union all select lead_id, 'week1', 'client', 'email', texts, '{}', true from a where (k->>'closed')::timestamptz > st.on_since and timezone('America/New_York',(k->>'closed')::timestamptz)::date + 7 = today and mail
    union all select lead_id, 'month1', 'client', 'sms', texts, '{}', true from a where (k->>'closed')::timestamptz > st.on_since and timezone('America/New_York',(k->>'closed')::timestamptz)::date + 30 = today and morn
    union all select lead_id, 'homestead', 'client', 'email', texts, '{}', true from a where (k->>'closed')::timestamptz > st.on_since and extract(year from (k->>'closed')::timestamptz) = extract(year from today) - 1 and to_char(today,'MMDD') between '0105' and '0131' and mail
  ) q join private.home_state() e on e.lead_id = q.lead_id where q.ok and (q.who <> 'client' or q.channel = 'call' and private.event_call_ok(q.lead_id,'out') or q.channel <> 'call' and (e.texts and q.channel = 'sms' or e.emails))
  on conflict do nothing;
  select coalesce(jsonb_agg(id),'[]') into out from (select v.id from private.home_sends v where v.status = 'claimed' and v.due_at <= now() and v.due_at > now() - interval '20 hours'
    -- One call per person in half a day. The dated one goes first, and the other waits for the morning.
    and (v.channel <> 'call' or et between '09:00' and '19:45' and private.event_call_ok(v.lead_id,'out') and not exists (select 1 from private.home_sends o where o.lead_id = v.lead_id and o.channel = 'call' and (o.sent_at > now() - interval '12 hours'
      or o.status = 'claimed' and o.id <> v.id and o.due_at <= now() and o.due_at > now() - interval '20 hours' and (o.touch !~ '^(deposit|last)call', o.due_at, o.id) < (v.touch !~ '^(deposit|last)call', v.due_at, v.id)))) order by v.due_at limit 6) z;
  return out;
end $$;

create function private.home_brief(p_lead uuid) returns jsonb language sql stable security definer set search_path to '' as $$
  select jsonb_build_object('lead',l.id,'first',l.first_name,'last',l.last_name,'phone',right(regexp_replace(l.phone,'\D','','g'),10),'email',l.email,'city',l.city,'price',l.home_price,'texts',s.texts,'emails',s.emails,'approved',s.approved,'meeting',s.meeting,'contacted',s.contacted,'talked',s.talked,'booked',s.booked,'realtor',s.realtor,
    'realtor_phone',case when s.realtor_phone ~ '^\d{10}$' then s.realtor_phone else st.owner_phone end,'in_house',s.realtor is null or s.realtor_phone = st.owner_phone or s.realtor = (select m.display_name from public.manager_members m where m.role = 'owner' and m.active and m.display_name is not null order by m.created_at limit 1),'owner',st.owner_phone,'client_token',h.client_token,'realtor_token',h.realtor_token,'letter',h.letter_path,'letter_name',h.letter_name,'letter_type',h.letter_type,'insp_due',s.insp_due,
    'papers',(select jsonb_agg(jsonb_build_object('label',i->>'label','done',(i->>'done')::boolean)) from jsonb_array_elements(private.prephub_file(l.id)->'items') i where i->>'step' = '5' and i->>'k' <> 'rep'))
  from public.prephub_leads l join private.home_state() s on s.lead_id = l.id cross join private.home_settings st left join private.home_files h on h.lead_id = l.id where l.id = p_lead;
$$;
-- One send starts once. A step that has moved on, or a permission that changed, cancels it.
create function public.home_job(p_id uuid) returns jsonb language plpgsql security definer set search_path to '' as $$
declare j private.home_sends; b jsonb; c uuid;
begin
  update private.home_sends set status = 'sending' where id = p_id and status = 'claimed' returning * into j; if j.id is null then return null; end if; b := private.home_brief(j.lead_id);
  if b is null or j.who = 'client' and (j.channel = 'sms' and not (b->>'texts')::boolean or j.channel = 'email' and not (b->>'emails')::boolean or j.channel = 'call' and not private.event_call_ok(j.lead_id,'out')) or split_part(j.touch,':',1) in ('called1','calledeod','approvedcall') and b->>'contacted' is not null then
    update private.home_sends set status = 'canceled' where id = p_id; return null; end if;
  insert into private.home_files (lead_id) values (j.lead_id) on conflict do nothing; if j.who = 'client' then update private.home_files set client_until = now() + interval '14 days' where lead_id = j.lead_id; end if; b := private.home_brief(j.lead_id);
  if j.channel = 'call' then
    insert into private.welcome_calls (lead_id, kind, first_name, phone, email, result) values (j.lead_id,'track',b->>'first',b->>'phone',b->>'email',jsonb_build_object('touch',split_part(j.touch,':',1),'data',j.data)) returning id into c;
    update private.home_sends set status = 'sent', sent_at = now(), provider_id = c::text where id = p_id;
    perform net.http_post(url := 'https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/welcome-call', headers := jsonb_build_object('Content-Type','application/json','x-worker-secret',public.prephub_autopilot_secret()), body := jsonb_build_object('action','dial','ids',jsonb_build_array(c)), timeout_milliseconds := 60000); return null;
  end if;
  return b || jsonb_build_object('id',j.id,'touch',split_part(j.touch,':',1),'who',j.who,'channel',j.channel,'data',j.data);
end $$;
create function public.home_result(p_id uuid, p_status text, p_provider text, p_subject text, p_words text) returns void language plpgsql security definer set search_path to '' as $$
declare j private.home_sends;
begin
  update private.home_sends set status = p_status, provider_id = p_provider, words = left(p_words,4000), sent_at = case when p_status = 'sent' then now() end where id = p_id and status = 'sending' returning * into j; if j.id is null or j.who <> 'client' then return; end if;
  insert into public.lead_communications (lead_id,channel,direction,provider,template_key,subject,summary,status,provider_message_id,metadata,occurred_at) values (j.lead_id,j.channel,'outbound',case j.channel when 'sms' then 'twilio' else 'resend' end,'home_'||split_part(j.touch,':',1),p_subject,left(p_words,500),p_status,p_provider,'{}',now());
end $$;
create function private.home_tick() returns void language plpgsql security definer set search_path to '' as $$
declare ids jsonb := public.home_claim();
begin
  if jsonb_array_length(ids) > 0 then perform net.http_post(url := 'https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/home-track', headers := jsonb_build_object('Content-Type','application/json','x-worker-secret',public.prephub_autopilot_secret()), body := jsonb_build_object('action','send','ids',ids), timeout_milliseconds := 60000); end if;
end $$;
-- What Daisy is calling about. A call back she set on one of these calls keeps the same subject.
create function public.home_call(p_id uuid) returns jsonb language sql stable security definer set search_path to '' as $$
  select c.result->'file' || jsonb_build_object('touch',c.result->>'touch','data',c.result->'data') from private.welcome_calls c where c.id = p_id and c.kind = 'track' and c.result ? 'owner_test' and c.result ? 'file'
  union all select private.home_brief(c.lead_id) || jsonb_build_object('touch',t.result->>'touch','data',t.result->'data','back',c.kind = 'callback') from private.welcome_calls c join lateral (select x.* from private.welcome_calls x where x.lead_id = c.lead_id and x.result ? 'touch' and (x.id = c.id or c.kind = 'callback' and x.created_at < c.created_at) order by x.created_at desc limit 1) t on true where c.id = p_id and c.kind in ('track','callback');
$$;
create function public.home_realtor_time(p_id uuid, p_words text) returns boolean language plpgsql security definer set search_path to '' as $$
begin
  insert into private.home_sends (lead_id, touch, who, channel, data) select c.lead_id, 'time:'||c.id, 'realtor', 'sms', jsonb_build_object('said',left(btrim(p_words),160)) from private.welcome_calls c where c.id = p_id and c.kind in ('track','callback') and btrim(coalesce(p_words,'')) <> '' on conflict do nothing; return found;
end $$;

-- The Manager: where every file is, who it is on, and for how many days.
create function public.manager_home_track() returns jsonb language plpgsql stable security definer set search_path to '' as $$
begin
  if not private.is_manager() then raise exception 'Manager access required' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(q.j order by q.since) from (select z.since, jsonb_build_object('id',z.lead_id,'step',z.step,'since',z.since,'days',timezone('America/New_York',now())::date - timezone('America/New_York',z.since)::date + 1,'booked',z.booked,'talked',z.talked,'papers',(select jsonb_agg(jsonb_build_object('label',i->>'label','done',(i->>'done')::boolean)) from jsonb_array_elements(private.prephub_file(z.lead_id)->'items') i where i->>'step' = '5' and i->>'k' <> 'rep'),
      'letter',h.letter_name,'good_until',h.good_until,'approved',z.approved,'pushed',h.approved_at,'not_yet',z.not_yet_area,'contacted',z.contacted,'meeting',z.meeting,'realtor',z.realtor,'deposit',z.deposit is not null,'deposit_due',z.deposit_due,'insp_booked',z.insp_booked,'insured',z.insured,'insp_in',z.insp_in is not null,'insp_due',z.insp_due,'decided',z.decided,'ordered',z.ordered is not null,'good',z.good is not null,'low',z.low,'needs',z.needs,'clear',z.clear is not null,'disclosure',z.disclosure,'closing',z.closing,
      'sent',(select jsonb_agg(jsonb_build_object('t',split_part(e.touch,':',1),'who',e.who,'ch',e.channel,'st',e.status,'at',coalesce(e.sent_at,e.created_at),'w',e.words) order by e.created_at desc) from (select * from private.home_sends e where e.lead_id = z.lead_id order by e.created_at desc limit 12) e)) j
    from (select s.*, k.step, coalesce(k.since, s.submitted, s.approved, now()) since from private.home_state() s cross join lateral (select case when s.closed is not null then 12 when s.clear is not null then 11 when s.good is not null then 10 when s.contract is not null and s.insp_in is not null then 9 when s.contract is not null and s.deposit is not null then 8 when s.contract is not null then 7 when s.not_yet is not null then 0 when s.approved is not null then 5 when s.sent is not null then 4 when s.talked is not null then 3 else 2 end step) n
      cross join lateral (select n.step, (select m.at from private.home_marks m where m.lead_id = s.lead_id and m.step = case n.step when 12 then 'closed' when 11 then 'clear' when 10 then 'good' when 9 then 'insp_in' when 8 then 'deposit' when 7 then 'contract' when 5 then 'approved' when 4 then 'sent' when 3 then 'talked' when 2 then 'submitted' end) since) k) z left join private.home_files h on h.lead_id = z.lead_id
    where z.closed is null or z.closed > now() - interval '60 days') q), '[]');
end $$;
create function public.manager_home_mark(p_lead uuid, p_key text, p_value text default '', p_data jsonb default '{}') returns void language plpgsql security definer set search_path to '' as $$
declare w jsonb := '{}'; undo boolean := p_value = 'undo'; stage text;
begin
  if not private.is_manager() then raise exception 'Manager access required' using errcode = '42501'; end if;
  if not exists (select 1 from public.lead_operations where lead_id = p_lead) then raise exception 'That client could not be found.'; end if;
  insert into private.home_files (lead_id) values (p_lead) on conflict do nothing;
  if p_key = 'talked' then update private.home_files set talked_at = case when undo then null else now() end, updated_at = now() where lead_id = p_lead;
  elsif p_key = 'sent' then update private.home_files set sent_at = case when undo then null else now() end, updated_at = now() where lead_id = p_lead;
  elsif p_key = 'contacted' then update private.home_files set contacted_at = case when undo then null else now() end, updated_at = now() where lead_id = p_lead;
  elsif p_key = 'contract' then
    if not undo and (private.home_date(p_data->>'deposit') is null or private.home_date(p_data->>'inspection') is null) then raise exception 'Add the escrow due date and the inspection deadline from the contract.'; end if;
    w := case when undo then '{"executedContractReceived":"No"}'::jsonb else jsonb_strip_nulls(jsonb_build_object('executedContractReceived','Yes','contractDate',timezone('America/New_York',now())::date,'earnestMoneyDueDate',nullif(p_data->>'deposit',''),'inspectionDeadline',nullif(p_data->>'inspection',''),'closingDateTime',nullif(p_data->>'closing',''))) end; stage := case when undo then 'New Leads' else 'Under Contract' end;
  elsif p_key = 'deposit' then w := jsonb_build_object('earnestMoney',case when undo then 'Not confirmed' else 'Deposited' end);
  elsif p_key = 'insp_booked' then w := jsonb_build_object('callInspector',case when undo then '—' else 'Confirmed' end);
  elsif p_key = 'insured' then w := jsonb_build_object('insuranceBinderReceived',case when undo then 'No' else 'Received' end);
  elsif p_key = 'insp_in' and p_value in ('Passed','Issues found','undo') then w := jsonb_build_object('inspectionResults',case when undo then '—' else p_value end);
  elsif p_key = 'decided' and p_value in ('Yes','No','undo') then w := jsonb_build_object('movingForward',case when undo then '—' else p_value end);
  elsif p_key = 'ordered' then w := jsonb_build_object('appraisalStatus',case when undo then 'Not ordered' else 'Ordered' end);
  elsif p_key = 'appraisal' and p_value in ('Good','Low','undo') then w := case when undo then '{"appraisalStatus":"Ordered","appraisalResult":"—"}'::jsonb else jsonb_build_object('appraisalStatus','Completed','appraisalResult',p_value,'loanStatus','Underwriting') end;
  elsif p_key = 'needs' then w := jsonb_build_object('loanNeeds',coalesce(nullif(left(btrim(p_value),200),''),'—'));
  elsif p_key = 'clear' then w := case when undo then '{"clearToClose":"No"}'::jsonb else jsonb_strip_nulls(jsonb_build_object('clearToClose','Yes','loanStatus','Approved','loanNeeds','—','closingDateTime',nullif(p_data->>'closing',''))) end; stage := case when undo then 'Under Contract' else 'Clear to Close' end;
  elsif p_key = 'disclosure' then w := jsonb_build_object('closingDisclosureReceived',case when undo then 'No' else 'Sent' end);
  elsif p_key = 'closed' then w := jsonb_build_object('fundingStatus',case when undo then 'Pending' else 'Closed' end); stage := case when undo then 'Clear to Close' else 'Closed Date' end;
  else raise exception 'That step isn''t one of ours.'; end if;
  if w <> '{}' then update public.lead_operations set transaction_workflow = coalesce(transaction_workflow,'{}') || w, pipeline_stage = coalesce(stage, pipeline_stage) where lead_id = p_lead; end if;
  perform private.home_sync();
end $$;
-- Called by the home-track function only, after it has checked who pushed the button.
create function public.home_letter(p_lead uuid, p_path text, p_name text, p_type text, p_size integer, p_until date) returns void language sql security definer set search_path to '' as $$
  insert into private.home_files (lead_id, letter_path, letter_name, letter_type, letter_size, good_until) values (p_lead,p_path,p_name,p_type,p_size,p_until) on conflict (lead_id) do update set letter_path = excluded.letter_path, letter_name = excluded.letter_name, letter_type = excluded.letter_type, letter_size = excluded.letter_size, good_until = excluded.good_until, updated_at = now();
$$;
create function public.home_approve(p_lead uuid) returns jsonb language plpgsql security definer set search_path to '' as $$
declare h private.home_files; b jsonb; soon timestamptz := now() + interval '10 minutes';
begin
  select * into h from private.home_files where lead_id = p_lead for update; if h.letter_path is null then return '{"error":"Upload the pre-approval letter first."}'; end if; if h.approved_at is not null then return '{"error":"The congratulations already went out."}'; end if;
  if not exists (select 1 from private.home_state() s where s.lead_id = p_lead) then return '{"error":"This client''s application isn''t in yet."}'; end if;
  insert into public.meet_invites (lead_id) values (p_lead) on conflict do nothing; -- the older pre-approval text never goes out on top of this one
  update private.home_files set approved_at = now(), sent_at = coalesce(sent_at, now()), not_yet_at = null, not_yet_area = null, contacted_at = null, updated_at = now() where lead_id = p_lead;
  update public.lead_operations set preapproval_received = true, transaction_workflow = coalesce(transaction_workflow,'{}') || '{"preapprovalReceived":"Yes"}' where lead_id = p_lead; perform private.home_sync(); b := private.home_brief(p_lead);
  -- Their home purchase page, with the realtor they go to. The letter shows there too.
  insert into public.ft_clients (lead_id, first_name, phone, city, agent_id, kept, brand, code_hash, code_expires_at) select l.id, coalesce(nullif(l.first_name,''),'Client'), right(regexp_replace(l.phone,'\D','','g'),10), l.city, g.id, true, g.company, encode(extensions.gen_random_bytes(32),'hex'), now()
    from public.prephub_leads l cross join lateral (select f.id, f.company from public.ft_agents f left join public.bdm_clients c on c.lead_id = l.id and f.source_id in (c.agent_id, c.picked_id) where not f.sample and f.active and f.role in ('agent','owner') and (c.lead_id is not null or f.role = 'owner') order by (c.lead_id is not null) desc limit 1) g
    where l.id = p_lead and not exists (select 1 from public.ft_clients c where c.lead_id = l.id and not c.sample);
  insert into public.ft_documents (client_id, kind, filename, path, mime, size, added_by, saved_at) select c.id, 'pre_approval', h.letter_name, h.letter_path, h.letter_type, h.letter_size, 'lender', now() from public.ft_clients c where c.lead_id = p_lead and not c.sample order by c.created_at desc limit 1;
  insert into private.home_sends (lead_id, touch, who, channel, due_at) select p_lead, x.t, x.w, x.c, x.d from (values ('approved','client','email',now(),(b->>'emails')::boolean),('approved','client','sms',now(),(b->>'texts')::boolean),('approvedcall','client','call',soon,true),('approved','realtor','sms',now(),not (b->>'in_house')::boolean)) x(t,w,c,d,ok) where x.ok on conflict do nothing;
  return b || jsonb_build_object('ids',(select jsonb_agg(id) from private.home_sends where lead_id = p_lead and touch = 'approved' and status = 'claimed'));
end $$;
create function public.home_not_yet(p_lead uuid, p_area text) returns jsonb language plpgsql security definer set search_path to '' as $$
begin
  if p_area not in ('credit','savings','income') then return '{"error":"Pick Credit, Savings or Income."}'; end if;
  insert into private.home_files (lead_id, not_yet_at, not_yet_area) values (p_lead, now(), p_area) on conflict (lead_id) do update set not_yet_at = now(), not_yet_area = p_area, approved_at = null, updated_at = now();
  update public.lead_operations set preapproval_received = false, transaction_workflow = coalesce(transaction_workflow,'{}') || '{"preapprovalReceived":"No"}' where lead_id = p_lead;
  -- Credit and income open that department again in PREPHUB. Savings stays with the 100% group until its own track is built.
  if p_area <> 'savings' then
    perform set_config('app.home_back','1',true);
    update public.prephub_leads set nurture_track = 'prephub', current_readiness_score = 75, focus_areas = array[case p_area when 'credit' then 'credit' else 'dti' end] where id = p_lead;
    update public.preparation_tasks set completed = false, completed_at = null where lead_id = p_lead and task_key = case p_area when 'credit' then 'credit' else 'dti' end;
    perform set_config('app.home_back','',true);
  end if;
  perform private.home_sync(); return '{"ok":true}';
end $$;
create function public.home_called(p_token text, p_yes boolean) returns jsonb language plpgsql security definer set search_path to '' as $$
declare h private.home_files; l public.prephub_leads;
begin
  if p_token !~ '^[A-Za-z0-9]{12}$' then return null; end if; select * into h from private.home_files where realtor_token = p_token and approved_at is not null; if h.lead_id is null then return null; end if; select * into l from public.prephub_leads where id = h.lead_id;
  if p_yes and h.contacted_at is null then update private.home_files set contacted_at = now(), updated_at = now() where lead_id = h.lead_id returning * into h; end if;
  return jsonb_build_object('first',l.first_name,'last',left(l.last_name,1),'phone',right(regexp_replace(l.phone,'\D','','g'),10),'done',h.contacted_at is not null);
end $$;
create function public.home_letter_path(p_lead uuid) returns text language sql stable security definer set search_path to '' as $$ select letter_path from private.home_files where lead_id = p_lead; $$;
create function public.home_open(p_token text) returns jsonb language sql stable security definer set search_path to '' as $$
  select jsonb_build_object('lead',h.lead_id,'client',(select jsonb_build_object('id',c.id,'turn',coalesce(c.deal->>'turn','0')) from public.ft_clients c where c.lead_id = h.lead_id and not c.sample order by c.created_at desc limit 1)) from private.home_files h where p_token ~ '^[A-Za-z0-9]{12}$' and h.client_token = p_token and h.client_until > now();
$$;
do $$ declare f text; a text; begin
  f := pg_get_functiondef('public.prephub_set_nurture_track()'::regprocedure); a := 'if tg_op=''UPDATE'' and old.nurture_track=''dpa'' then'; if position(a in f) = 0 then raise exception 'prephub_set_nurture_track changed'; end if;
  execute replace(f, a, 'if tg_op=''UPDATE'' and current_setting(''app.home_back'',true)=''1'' then'||E'\n    new.dpa_entered_at:=null; -- a lender said not yet, and the team picked what to work on\n  elsif tg_op=''UPDATE'' and old.nurture_track=''dpa'' then');
  f := pg_get_functiondef('public.manager_daisy_calendar()'::regprocedure); a := 'when ''retry'' then ''No answer the first time'' else'; if position(a in f) = 0 then raise exception 'manager_daisy_calendar changed'; end if;
  execute replace(f, a, 'when ''retry'' then ''No answer the first time'' when ''track'' then ''Lead to closing'' else');
  -- A finished application gets one congratulations text and one letter. The older copies stop.
  f := pg_get_functiondef('public.doug_booking_invite_text_claim()'::regprocedure); a := 'and not exists(select 1 from private.doug_live_bookings b where b.lead_id=l.id)'; if position(a in f) = 0 then raise exception 'doug_booking_invite_text_claim changed'; end if;
  execute replace(f, a, a||E'\n       and not exists(select 1 from private.first_days_people() p where p.lead_id=l.id and p.texts)');
  f := pg_get_functiondef('private.doug_booking_new_invite()'::regprocedure); a := 'if not exists (select 1 from private.doug_live_bookings b where b.lead_id = new.lead_id'; if position(a in f) = 0 then raise exception 'doug_booking_new_invite changed'; end if;
  execute replace(f, a, 'if not private.prephub_dpa_journey_enrolled(new.lead_id) and not exists (select 1 from private.doug_live_bookings b where b.lead_id = new.lead_id');
end $$;
-- A pre-approval marked anywhere else never texts the client. Only the button does.
create function private.home_no_auto_invite() returns trigger language plpgsql security definer set search_path to '' as $$ begin insert into public.meet_invites (lead_id) values (new.lead_id) on conflict do nothing; return null; end $$;
create trigger home_no_auto_invite after insert on public.prephub_workflow_events for each row when (new.event_type = 'manager_lender_preapproval' and new.lead_id is not null) execute function private.home_no_auto_invite();

revoke all on function private.home_date(text), private.home_time(text), private.home_state(), private.home_sync(), private.home_day(timestamptz), private.home_brief(uuid), private.home_tick(), private.home_no_auto_invite(), public.home_claim(), public.home_job(uuid), public.home_result(uuid,text,text,text,text), public.home_call(uuid), public.home_realtor_time(uuid,text), public.home_letter(uuid,text,text,text,integer,date), public.home_approve(uuid), public.home_not_yet(uuid,text), public.home_called(text,boolean), public.home_open(text), public.home_letter_path(uuid), public.manager_home_track(), public.manager_home_mark(uuid,text,text,jsonb) from public, anon, authenticated;
grant execute on function public.home_claim(), public.home_job(uuid), public.home_result(uuid,text,text,text,text), public.home_call(uuid), public.home_realtor_time(uuid,text), public.home_letter(uuid,text,text,text,integer,date), public.home_approve(uuid), public.home_not_yet(uuid,text), public.home_called(text,boolean), public.home_open(text), public.home_letter_path(uuid) to service_role;
grant execute on function public.manager_home_track(), public.manager_home_mark(uuid,text,text,jsonb) to authenticated;
select cron.schedule('home-track', '* * * * *', 'select private.home_tick()');
