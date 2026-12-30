-- Daisy makes the credit, income and tax calls. Every under-100% booking lands on her calendar instead of Bobby's.
-- What she says lives in supabase/functions/prep-call. This file decides who gets called, when, and what happens to the answers.
-- Client calls start OFF. Until they are on, or when someone has not said yes to AI calls, the owner is told in time to call them himself.

-- The home page form saves again: the line its button shows is read while the lead is being saved.
grant execute on function private.contact_line() to service_role;

alter table private.welcome_calls drop constraint welcome_calls_kind_check, add constraint welcome_calls_kind_check check (kind in ('first','retry','callback','track','prep'));

create table private.prep_settings (id boolean primary key default true check (id), calls_on boolean not null default false, on_since timestamptz);
insert into private.prep_settings (id) values (true);
-- What they told her. One row per person, kept up to date by each call.
create table private.prep_files (lead_id uuid primary key references public.prephub_leads(id) on delete cascade, answers jsonb not null default '{}', updated_at timestamptz not null default now());
-- People who said yes to a credit repair referral. They wait here until there is a partner.
create table private.credit_tank (lead_id uuid primary key references public.prephub_leads(id) on delete cascade, yes_at timestamptz not null default now(), call_id uuid, sent_at timestamptz);
-- Moved to DPA ready by Daisy: the owner calls them.
create table private.prep_ready (lead_id uuid primary key references public.prephub_leads(id) on delete cascade, at timestamptz not null default now(), why text not null, funds_by date, slot timestamptz, call_id uuid, called_at timestamptz);
-- The day she promised to check back.
create table private.prep_dates (id uuid primary key default gen_random_uuid(), lead_id uuid not null references public.prephub_leads(id) on delete cascade, at timestamptz not null, call_id uuid,
  status text not null default 'set' check (status in ('set','called','moved')), created_at timestamptz not null default now());
create unique index prep_dates_one on private.prep_dates (lead_id) where status = 'set';
-- "Yes, Daisy can call me": one link per person, answered with a tap on the page.
create table private.prep_asks (lead_id uuid primary key references public.prephub_leads(id) on delete cascade, token text not null unique default encode(extensions.gen_random_bytes(16),'hex'), sent_at timestamptz, yes_at timestamptz);
alter table private.prep_settings enable row level security; alter table private.prep_files enable row level security; alter table private.credit_tank enable row level security;
alter table private.prep_ready enable row level security; alter table private.prep_dates enable row level security; alter table private.prep_asks enable row level security;
revoke all on private.prep_settings, private.prep_files, private.credit_tank, private.prep_ready, private.prep_dates, private.prep_asks from public, anon, authenticated;

-- Daisy's own calendar. No agents, no phone and no email on it, so nobody else is alerted. Open every day, 9 AM to 7 PM.
create function private.daisy_ws() returns uuid language sql immutable set search_path to '' as $$ select 'da15ca11-0000-4000-8000-000000000001'::uuid $$;
insert into public.ws_workspaces (id, name, company, owner_name, industry, department, state, city, status, billing_status, has_calendar)
  values (private.daisy_ws(), 'Daisy (DPA Help Center)', 'DPA Help Center', 'Daisy', 'daisy', 'Daisy', 'FL', 'All cities', 'active', 'none', true);
insert into public.ws_booking_settings (workspace_id, duration_min, slot_step_min, buffer_after_min, max_days_ahead, max_per_day, setup_done_at) values (private.daisy_ws(), 15, 15, 0, 30, 40, now());
insert into public.ws_availability_rules (workspace_id, weekday, start_time, end_time) select private.daisy_ws(), d, '09:00', '19:00' from generate_series(0,6) d;

-- Calls already booked with Bobby move over at the same times.
with moved as (update public.ws_bookings b set workspace_id = private.daisy_ws() from public.ws_workspaces w
    where w.id = b.workspace_id and w.industry = 'credit repair' and w.city ~* '^all cities$' and b.starts_at > now() and b.status in ('booked','confirmed') and b.source_ref is not null returning b.id, b.lead_id, b.starts_at),
  cards as (update public.ws_callbacks k set workspace_id = private.daisy_ws(), agent_id = null, alert = false, alert_phone = null from moved m
    where k.lead_id = m.lead_id and k.at = m.starts_at and k.created_by = 'Booking page' and k.done_at is null and k.canceled_at is null returning k.id)
update private.call_checks c set who = 'Daisy', taker_phone = null, owner = false from moved m where c.booking_id = m.id and c.slot = m.starts_at;

create function private.prep_topics(p_lead uuid) returns text[] language sql stable security definer set search_path to '' as $$
  select case when cardinality(t) = 0 then array['credit'] else t end from (select array_remove(array[
      case when coalesce(l.credit_score, 0) < 640 or 'credit' = any(l.focus_areas) then 'credit' end,
      case when l.focus_areas && array['dti','income','job'] then 'income' end, case when 'taxes' = any(l.focus_areas) then 'taxes' end], null) t from public.prephub_leads l where l.id = p_lead) q $$;
create function private.prep_call_ok(p_lead uuid) returns boolean language sql stable security definer set search_path to '' as $$
  select private.event_call_ok(p_lead, 'out') and exists (select 1 from public.prephub_leads l where l.id = p_lead and not public.ws_is_test_lead(l.lead_id, l.email, l.assessment) and not private.prephub_report_cohort(l.id)) $$;
-- Everything on her calendar that has not been called yet.
create function private.prep_due() returns table (lead_id uuid, at timestamptz, booking uuid, follow uuid) language sql stable security definer set search_path to '' as $$
  select l.id, b.starts_at, b.id, null::uuid from public.ws_bookings b join public.prephub_leads l on l.id::text = b.source_ref
    where b.workspace_id = private.daisy_ws() and b.status in ('booked','confirmed')
      and not exists (select 1 from private.welcome_calls c where c.lead_id = l.id and c.kind = 'prep' and c.result->>'booking' = b.id::text and (c.result->>'slot')::timestamptz = b.starts_at)
  union all select d.lead_id, d.at, null, d.id from private.prep_dates d where d.status = 'set' $$;

create function private.prep_claim() returns jsonb language plpgsql security definer set search_path to '' as $$
declare out jsonb;
begin
  if not (select calls_on from private.prep_settings where id) then return '[]'; end if;
  perform pg_advisory_xact_lock(hashtext('welcome_calls')); -- her phone is shared with the welcome calls
  with free as (select greatest(0, 2 - (select count(*) from private.welcome_calls where status = 'dialing')) n),
  pick as (select distinct on (d.lead_id) d.*, coalesce(nullif(btrim(l.first_name),''),'there') first_name, right(regexp_replace(l.phone,'\D','','g'),10) phone, l.email
    from private.prep_due() d join public.prephub_leads l on l.id = d.lead_id
    where d.at between now() - case when d.booking is not null then interval '20 minutes' else interval '2 hours' end and now() and private.prep_call_ok(d.lead_id)
      and not exists (select 1 from private.welcome_calls c where c.lead_id = d.lead_id and c.status = 'dialing')
      and (select count(*) from public.lead_communications m where m.lead_id = d.lead_id and m.channel = 'call' and m.direction = 'outbound' and m.occurred_at > now() - interval '24 hours') < 2
    order by d.lead_id, d.booking nulls last, d.at),
  put as (insert into private.welcome_calls (lead_id, kind, first_name, phone, email, result)
    select lead_id, 'prep', first_name, phone, email, jsonb_strip_nulls(jsonb_build_object('booking',booking,'follow',follow,'slot',at)) from pick order by at limit (select n from free) returning id, result),
  used as (update private.prep_dates d set status = 'called' from put p where d.id = (p.result->>'follow')::uuid returning d.id)
  select coalesce(jsonb_agg(id),'[]') into out from put;
  update public.ws_bookings b set first_called_at = now() from private.welcome_calls c where out ? c.id::text and b.id = (c.result->>'booking')::uuid;
  return out;
end $$;
-- A booked call Daisy can't make is never dropped: the owner is texted once, up to 30 minutes ahead.
create function private.prep_tick() returns void language plpgsql security definer set search_path to '' as $$
declare ids jsonb := private.prep_claim(); on_ boolean := (select calls_on from private.prep_settings where id);
begin
  if jsonb_array_length(ids) > 0 then
    perform net.http_post(url := 'https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/welcome-call', headers := jsonb_build_object('Content-Type','application/json','x-worker-secret',public.prephub_autopilot_secret()), body := jsonb_build_object('action','dial','ids',ids), timeout_milliseconds := 60000);
  end if;
  insert into public.doug_business_alerts (event_key,kind,source,summary,next_step,sms_status)
  select 'prep-person:'||coalesce(d.booking,d.follow)||':'||extract(epoch from d.at)::bigint, 'hot_lead', 'Daisy',
    left(l.first_name||' has a call at '||to_char(timezone('America/New_York',d.at),'FMHH12:MI AM')||' and needs a person. '||case when on_ then 'They haven''t said yes to calls from Daisy.' else 'Daisy''s client calls are still off.' end,240),
    left('Call '||l.first_name||' at '||l.phone||'.',160), 'pending'
  from private.prep_due() d join public.prephub_leads l on l.id = d.lead_id join public.lead_operations o on o.lead_id = l.id
  where d.at between now() - interval '5 minutes' and now() + interval '30 minutes' and not (on_ and private.prep_call_ok(d.lead_id)) and o.archived_at is null and o.deleted_at is null
    and not public.ws_is_test_lead(l.lead_id, l.email, l.assessment) and not private.prephub_report_cohort(l.id)
  on conflict do nothing;
end $$;
select cron.schedule('prep-calls', '* * * * *', 'select private.prep_tick()');

-- What Daisy knows when she dials.
create function private.prep_brief(p_lead uuid) returns jsonb language sql stable security definer set search_path to '' as $$
  select jsonb_build_object('first',l.first_name,'topics',to_jsonb(private.prep_topics(l.id)),'score',nullif(l.credit_score,0),'price',nullif(l.home_price,0),'savings',l.assessment->>'savings_range',
    'answers',coalesce((select f.answers from private.prep_files f where f.lead_id = l.id),'{}'),'tank',exists (select 1 from private.credit_tank t where t.lead_id = l.id)) from public.prephub_leads l where l.id = p_lead $$;
create function public.prep_call(p_id uuid) returns jsonb language sql stable security definer set search_path to '' as $$
  select case when c.lead_id is null then c.result->'file' || jsonb_build_object('answers',coalesce(c.result->'answers','{}')) else private.prep_brief(c.lead_id) || jsonb_build_object('back',c.result ? 'follow') end
  from private.welcome_calls c where c.id = p_id and c.kind = 'prep' $$;
-- Where a link may go during the call: a text when they said yes to texts, otherwise an email.
create function public.prep_reach(p_id uuid) returns jsonb language sql stable security definer set search_path to '' as $$
  select jsonb_build_object('first',c.first_name,'lead',c.lead_id,'practice',coalesce(c.result->>'scene','') <> '',
    'phone',case when not public.ws_sms_stopped(c.phone) and not exists (select 1 from public.prephub_phone_suppressions s where s.phone = '+1'||c.phone)
      and (c.lead_id is null or exists (select 1 from (select p.agreed, p.phone from public.dpa_permissions p where p.lead_id = c.lead_id and p.channel = 'text' order by p.agreed_at desc limit 1) k where k.agreed and k.phone = c.phone)) then c.phone end,
    'email',case when coalesce(c.email,'') <> '' and not exists (select 1 from public.prephub_email_suppressions s where s.email = lower(btrim(c.email)))
      and not exists (select 1 from public.prephub_contact_preferences q where q.lead_id = c.lead_id and q.email_paused) then c.email end)
  from private.welcome_calls c where c.id = p_id and c.kind = 'prep' $$;

-- 580 or higher, and the money for the escrow deposit is there, is a gift, or has a date in the next 90 days: DPA ready.
-- On a credit call, having the cash to pay balances down now also counts. Income and taxes have to be on track when that is what the call is about.
create function private.prep_is_ready(p_score integer, p_topics text[], a jsonb) returns boolean language sql stable set search_path to '' as $$
  with f as (select a->>'funds' in ('saved','gift') or a->>'funds' = 'dated' and a->>'funds_by' ~ '^\d{4}-\d{2}-\d{2}$' and (a->>'funds_by')::date <= timezone('America/New_York',now())::date + 90 ok)
  select coalesce('credit' = any(p_topics) and a->>'pay_down' = 'now', false) or coalesce(p_score, 0) >= 580 and coalesce(f.ok, false)
    and ('credit' = any(p_topics) or coalesce(a->>'income' in ('in_range','close'), false) or coalesce(a->>'taxes' in ('filed','plan_on_track'), false)) from f $$;

create function public.prep_tool(p_id uuid, p_action text, p jsonb default '{}') returns jsonb language plpgsql security definer set search_path to '' as $$
declare c private.welcome_calls; l public.prephub_leads; a jsonb; keep jsonb; topics text[]; score integer; why text; et timestamp; at_ timestamptz; card uuid; test boolean;
begin
  select * into c from private.welcome_calls where id = p_id and kind = 'prep'; if c.id is null then return '{"error":"No call."}'; end if;
  test := c.lead_id is null; if not test then select * into l from public.prephub_leads where id = c.lead_id; end if;
  a := case when test then coalesce(c.result->'answers','{}') else coalesce((select f.answers from private.prep_files f where f.lead_id = c.lead_id),'{}') end;
  topics := case when test then array(select jsonb_array_elements_text(c.result->'file'->'topics')) else private.prep_topics(c.lead_id) end;
  score := coalesce(nullif(regexp_replace(coalesce(a->>'score',''),'\D','','g'),'')::integer, case when test then (c.result->'file'->>'score')::integer else l.credit_score::integer end);
  if p_action = 'answers' then
    select coalesce(jsonb_object_agg(k, v),'{}') into keep from jsonb_each_text(p) x(k,v) where k in ('score','credit_issue','pay_down','pay_by','price','funds','funds_by','income','monthly_income','monthly_debts','taxes') and btrim(v) not in ('','null','unknown') and length(v) <= 60;
    a := a || keep;
    if test then update private.welcome_calls set result = result || jsonb_build_object('answers',a) where id = p_id;
    else insert into private.prep_files (lead_id, answers) values (c.lead_id, a) on conflict (lead_id) do update set answers = excluded.answers, updated_at = now(); end if;
    score := coalesce(nullif(regexp_replace(coalesce(a->>'score',''),'\D','','g'),'')::integer, score);
    return jsonb_build_object('saved',true,'dpa_ready',private.prep_is_ready(score, topics, a));
  elsif p_action = 'tank' then
    if not test then insert into private.credit_tank (lead_id, call_id) values (c.lead_id, c.id) on conflict (lead_id) do nothing; end if;
    update private.welcome_calls set result = result || '{"tank":true}' where id = p_id; return '{"saved":true}';
  elsif p_action = 'tax_help' then
    if not test and not exists (select 1 from private.tax_help_requests r where r.lead_id = c.lead_id and r.requested_at > now() - interval '30 days') then
      insert into private.tax_help_requests as r (lead_id) values (c.lead_id) on conflict (lead_id) do update set requested_at = now();
      insert into private.tax_help_texts (lead_id, who) values (c.lead_id,'client'), (c.lead_id,'partner'); perform private.tax_help_tick();
    end if;
    update private.welcome_calls set result = result || '{"tax_help":true}' where id = p_id; return '{"saved":true}';
  elsif p_action = 'ready' then
    if not private.prep_is_ready(score, topics, a) then return '{"moved":false,"next":"They are not there yet. Keep going with the rest of the call."}'; end if;
    why := concat_ws(', ', 'credit '||score, case a->>'funds' when 'saved' then 'has the escrow money saved' when 'gift' then 'getting a gift for the escrow deposit' when 'dated' then 'has the escrow money by '||to_char((a->>'funds_by')::date,'FMMonth FMDD') end,
      case when a->>'pay_down' = 'now' then 'can pay card balances down now' end, case a->>'income' when 'in_range' then 'DTI in range' when 'close' then 'DTI close' when 'low' then 'income still low' when 'debts_high' then 'debts still high' end,
      case a->>'taxes' when 'filed' then 'taxes filed' when 'plan_on_track' then 'tax payment plan on track' when 'owes' then 'owes back taxes' when 'filing' then 'still filing taxes' when 'help' then 'getting tax help' end);
    if not test then insert into private.prep_ready as r (lead_id, why, funds_by, call_id) values (c.lead_id, why, case when a->>'funds' = 'dated' then (a->>'funds_by')::date end, c.id)
      on conflict (lead_id) do update set at = now(), why = excluded.why, funds_by = excluded.funds_by, call_id = excluded.call_id, called_at = null; end if;
    update private.welcome_calls set result = result || jsonb_build_object('ready',why) where id = p_id;
    return jsonb_build_object('moved',true) || public.prep_tool(p_id,'times');
  elsif p_action = 'times' then
    return jsonb_build_object('times',coalesce((select jsonb_agg(jsonb_build_object('slot',to_char(q.t,'YYYY-MM-DD"T"HH24:MI'),'say',to_char(q.t,'FMDay, FMMonth FMDD')||' at '||to_char(q.t,case when extract(minute from q.t) = 0 then 'FMHH12 AM' else 'FMHH12:MI AM' end)) order by q.t)
      from (select t, row_number() over (partition by t::date order by t) n, dense_rank() over (order by t::date) d from (select s at time zone 'America/New_York' t from private.doug_open_times() s) z) q where q.d <= 3 and q.n in (1,3)),'[]'));
  elsif p_action = 'book' then
    if not c.result ? 'ready' then return '{"booked":false,"next":"Only someone who is DPA ready gets a specialist call."}'; end if;
    begin et := (p->>'slot')::timestamp; at_ := et at time zone 'America/New_York'; exception when others then at_ := null; end;
    if at_ is null or not exists (select 1 from private.doug_open_times() s where s = at_) then return '{"booked":false}'::jsonb || public.prep_tool(p_id,'times'); end if;
    if not test then
      select coalesce((select b.lead_id from public.ws_bookings b where b.source_ref = c.lead_id::text and b.lead_id is not null order by b.created_at desc limit 1),(select h.assigned_lead from public.ws_hub_pool h where h.source_ref = c.lead_id::text and h.assigned_lead is not null order by h.assigned_at desc limit 1)) into card;
      begin insert into private.doug_calendar_holds (kind, slot, client_name, phone, lead_id, booked_by, booker_workspace) values ('call', at_, btrim(concat_ws(' ',l.first_name,l.last_name)), l.phone, card, 'Daisy', private.daisy_ws());
      exception when unique_violation then return '{"booked":false}'::jsonb || public.prep_tool(p_id,'times'); end;
      update private.prep_ready set slot = at_ where lead_id = c.lead_id;
    end if;
    update private.welcome_calls set result = result || jsonb_build_object('specialist',at_) where id = p_id;
    return jsonb_build_object('booked',true,'spoken',to_char(et,'FMDay, FMMonth FMDD')||' at '||to_char(et,case when extract(minute from et) = 0 then 'FMHH12 AM' else 'FMHH12:MI AM' end)||' Eastern');
  elsif p_action = 'follow' then
    begin et := (p->>'when')::timestamp; at_ := et at time zone 'America/New_York'; exception when others then at_ := null; end;
    if at_ is null then return '{"saved":false,"say":"I didn''t catch that. What day and time work for you?"}'; end if;
    if at_ < now() + interval '10 minutes' then return '{"saved":false,"say":"That time has already passed. What other time works for you?"}'; end if;
    if at_ > now() + interval '120 days' then return '{"saved":false,"say":"I can set a check-in up to four months out. What day works for you?"}'; end if;
    if et::time < time '09:00' or et::time > time '19:45' then return '{"saved":false,"say":"I can call between 9 in the morning and 7:45 at night, Eastern time. What time works for you?"}'; end if;
    if not test then
      update private.prep_dates set status = 'moved' where lead_id = c.lead_id and status = 'set';
      insert into private.prep_dates (lead_id, at, call_id) values (c.lead_id, at_, c.id);
    end if;
    update private.welcome_calls set result = result || jsonb_build_object('follow_at',at_) where id = p_id;
    return jsonb_build_object('saved',true,'spoken',to_char(et,'FMDay, FMMonth FMDD')||' at '||to_char(et,case when extract(minute from et) = 0 then 'FMHH12 AM' else 'FMHH12:MI AM' end)||' Eastern');
  elsif p_action = 'sent' then
    if not test then insert into public.lead_communications (lead_id,channel,direction,provider,template_key,subject,summary,status,provider_message_id,metadata,occurred_at)
      values (c.lead_id,p->>'channel','outbound',case p->>'channel' when 'sms' then 'twilio' else 'resend' end,'daisy_prep_'||(p->>'key'),p->>'subject',left(p->>'body',500),p->>'status',p->>'provider',jsonb_build_object('prep_call',c.id),now()); end if;
    return '{"ok":true}';
  elsif p_action = 'end' then
    if test then return jsonb_build_object('follow_at',c.result->'follow_at','practice',coalesce(c.result->>'scene','') <> ''); end if;
    if c.result ? 'booking' then
      if c.status = 'done' and coalesce(c.result->>'outcome','') not in ('voicemail','wrong_person') then
        update public.ws_bookings set first_connected_at = c.created_at, status = 'completed' where id = (c.result->>'booking')::uuid;
        update public.ws_callbacks set done_at = now() where workspace_id = private.daisy_ws() and at = (c.result->>'slot')::timestamptz and right(regexp_replace(client_phone,'\D','','g'),10) = c.phone and done_at is null;
      else -- nobody answered: the missed-call notice offers them a new time
        update private.call_checks set talked = false, talked_at = now() - interval '3 minutes' where booking_id = (c.result->>'booking')::uuid and slot = (c.result->>'slot')::timestamptz and talked is null;
      end if;
    end if;
    -- A booked specialist call already texts the owner. This is for someone who is ready and did not pick a time.
    if c.result ? 'ready' and not c.result ? 'specialist' then
      insert into public.doug_business_alerts (event_key,kind,source,summary,next_step,sms_status) values ('prep-ready:'||c.id,'hot_lead','Daisy',left('DPA ready: '||btrim(concat_ws(' ',l.first_name,l.last_name))||', '||(c.result->>'ready')||'.',240),left('Call '||l.first_name||' at '||l.phone||'.',160),'pending') on conflict do nothing;
    end if;
    return jsonb_build_object('follow_at',c.result->'follow_at');
  end if;
  return '{"error":"Unknown."}';
end $$;

-- "Yes, Daisy can call me."
create function private.prep_yes_words(p_phone text) returns text language sql immutable set search_path to '' as $$
  select 'By tapping “Yes, Daisy can call me,” you agree to get automated calls about buying a home from Daisy, the virtual assistant with DPA Help Center, at ('||left(p_phone,3)||') '||substr(p_phone,4,3)||'-'||right(p_phone,4)||', even if your number is on a do-not-call list. You can ask us to stop at any time. Your consent is not required to buy.' $$;
create function public.prep_ask(p_token text, p_yes boolean default false) returns jsonb language plpgsql security definer set search_path to '' as $$
declare k private.prep_asks; l public.prephub_leads; ph text;
begin
  select * into k from private.prep_asks where token = p_token; if k.lead_id is null then return null; end if;
  select * into l from public.prephub_leads where id = k.lead_id; ph := right(regexp_replace(l.phone,'\D','','g'),10);
  if p_yes and k.yes_at is null then
    insert into public.dpa_permissions (lead_id,first_name,last_name,phone,email,channel,agreed,how,wording,terms_version,page,agreed_at)
      values (l.id,l.first_name,l.last_name,ph,l.email,'ai_call',true,'button',private.prep_yes_words(ph),'2026-12-30','/ok/',now());
    update private.prep_asks set yes_at = now() where lead_id = k.lead_id returning * into k;
  end if;
  return jsonb_build_object('first',l.first_name,'words',private.prep_yes_words(ph),'yes',k.yes_at is not null,
    'at',(select min(b.starts_at) from public.ws_bookings b where b.source_ref = l.id::text and b.workspace_id = private.daisy_ws() and b.status in ('booked','confirmed') and b.starts_at > now()));
end $$;
-- Only people with a call coming up on Daisy's calendar who have not said yes, once each, and only by email.
create function public.prep_asks_claim() returns jsonb language plpgsql security definer set search_path to '' as $$
declare out jsonb;
begin
  insert into private.prep_asks (lead_id) select distinct d.lead_id from private.prep_due() d where d.booking is not null and d.at > now() + interval '20 minutes'
    and not coalesce((select p.agreed and p.how in ('checkbox','button') from public.dpa_permissions p where p.lead_id = d.lead_id and p.channel = 'ai_call' order by p.agreed_at desc limit 1),false) on conflict do nothing;
  with take as (update private.prep_asks k set sent_at = now() from public.prephub_leads l join public.lead_operations o on o.lead_id = l.id where l.id = k.lead_id and k.sent_at is null and k.yes_at is null and o.archived_at is null and o.deleted_at is null
      and not public.ws_is_test_lead(l.lead_id,l.email,l.assessment) and not exists (select 1 from public.prephub_email_suppressions s where s.email = lower(btrim(l.email)))
      and not exists (select 1 from public.prephub_contact_preferences q where q.lead_id = l.id and (q.email_paused or q.call_paused)) returning k.lead_id, k.token, l.first_name, l.email)
  select coalesce(jsonb_agg(jsonb_build_object('lead',t.lead_id,'token',t.token,'first',t.first_name,'email',t.email,'at',(select min(d.at) from private.prep_due() d where d.lead_id = t.lead_id and d.at > now()))),'[]') into out from take t;
  return out;
end $$;

-- The Manager: Daisy's switch, the referral tank, and who is DPA ready.
create function public.manager_prep_calls() returns jsonb language plpgsql stable security definer set search_path to '' as $$
begin
  if not private.is_manager() then raise exception 'Manager access required' using errcode = '42501'; end if;
  return jsonb_build_object('on',(select calls_on from private.prep_settings where id),
    'tank',coalesce((select jsonb_agg(jsonb_build_object('id',l.id,'name',btrim(concat_ws(' ',l.first_name,l.last_name)),'phone',l.phone,'score',coalesce(f.answers->>'score',l.credit_score::text),'issue',f.answers->>'credit_issue','at',t.yes_at) order by t.yes_at desc)
      from private.credit_tank t join public.prephub_leads l on l.id = t.lead_id left join private.prep_files f on f.lead_id = l.id where t.sent_at is null),'[]'),
    'ready',coalesce((select jsonb_agg(jsonb_build_object('id',l.id,'name',btrim(concat_ws(' ',l.first_name,l.last_name)),'phone',l.phone,'why',r.why,'by',r.funds_by,'slot',r.slot,'at',r.at) order by r.slot nulls first, r.at desc)
      from private.prep_ready r join public.prephub_leads l on l.id = r.lead_id where r.called_at is null),'[]'));
end $$;
create function public.manager_prep_called(p_lead uuid) returns void language plpgsql security definer set search_path to '' as $$
begin
  if not private.is_manager() then raise exception 'Manager access required' using errcode = '42501'; end if;
  update private.prep_ready set called_at = now() where lead_id = p_lead;
end $$;

-- The shared phone rail and calendar learn the new kind. A rule that no longer matches stops the release.
do $do$
declare r record; d text;
begin
  for r in select * from (values
    ('public.welcome_call(uuid,text,jsonb)', $$(test or private.welcome_call_ok(c.lead_id))$$, $$(test or case when c.kind = 'prep' then private.prep_call_ok(c.lead_id) else private.welcome_call_ok(c.lead_id) end)$$),
    ('public.welcome_call(uuid,text,jsonb)', $$'dpa_welcome_call','Daisy''s welcome call'$$, $$case c.kind when 'prep' then 'daisy_prep_call' else 'dpa_welcome_call' end,case c.kind when 'prep' then 'Daisy''s PREPHUB call' else 'Daisy''s welcome call' end$$),
    ('public.welcome_call(uuid,text,jsonb)', $$', on Daisy''s welcome call: '$$, $$', on Daisy''s '||case c.kind when 'prep' then 'PREPHUB' else 'welcome' end||' call: '$$),
    ('public.manager_daisy_calendar()', $$and not exists (select 1 from private.welcome_calls c where c.lead_id = f.lead_id and c.id <> f.id)) q)$$,
      $$and not exists (select 1 from private.welcome_calls c where c.lead_id = f.lead_id and c.id <> f.id)
      union all
      select l.id, l.first_name, l.phone, p.at, 'prep', false, initcap(array_to_string(private.prep_topics(l.id),' and '))||case when p.follow is not null then ', checking back' else '' end,
        case when not coalesce((select k.agreed and k.how in ('checkbox','button') from public.dpa_permissions k where k.lead_id = l.id and k.channel = 'ai_call' order by k.agreed_at desc limit 1),false) then 'Needs a person, no yes to Daisy yet' end, null
        from private.prep_due() p join public.prephub_leads l on l.id = p.lead_id where p.at > now() - interval '2 hours' and not public.ws_is_test_lead(l.lead_id,l.email,l.assessment)) q)$$),
    ('public.manager_daisy_calendar()', $$when 'track' then 'Lead to closing'$$, $$when 'track' then 'Lead to closing' when 'prep' then coalesce('DPA ready: '||(c.result->>'ready'), case when c.result ? 'tank' then 'Wants a credit referral' end, 'PREPHUB')$$)
  ) v(f, was, now_is) loop
    d := pg_get_functiondef(r.f::regprocedure);
    if (length(d) - length(replace(d, r.was, ''))) / length(r.was) <> 1 then raise exception 'Not found once in %: %', r.f, r.was; end if;
    execute replace(d, r.was, r.now_is);
  end loop;
end $do$;

-- Practice and test calls, with a made-up file. Only the owner's phones can ring.
create function private.prep_call_test(p_file jsonb, p_scene text default '', p_phone text default '6892828783') returns uuid language plpgsql security definer set search_path to '' as $$
declare v uuid;
begin
  if p_phone not in ('6892828783','3055189384') then raise exception 'Test calls only go to the owner''s phones'; end if;
  insert into private.welcome_calls (kind,first_name,phone,email,result) values ('prep',coalesce(p_file->>'first','Doug'),p_phone,'drtglobal@gmail.com',jsonb_build_object('owner_test',true,'scene',left(p_scene,900),'file',p_file)) returning id into v;
  perform net.http_post(url := 'https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/welcome-call', headers := jsonb_build_object('Content-Type','application/json','x-worker-secret',public.prephub_autopilot_secret()), body := jsonb_build_object('action','dial','ids',jsonb_build_array(v)), timeout_milliseconds := 60000);
  return v;
end $$;

revoke all on function private.daisy_ws(), private.prep_topics(uuid), private.prep_call_ok(uuid), private.prep_due(), private.prep_claim(), private.prep_tick(), private.prep_brief(uuid), private.prep_is_ready(integer,text[],jsonb), private.prep_yes_words(text), private.prep_call_test(jsonb,text,text) from public, anon, authenticated;
revoke all on function public.prep_call(uuid), public.prep_reach(uuid), public.prep_tool(uuid,text,jsonb), public.prep_ask(text,boolean), public.prep_asks_claim() from public, anon, authenticated;
grant execute on function public.prep_call(uuid), public.prep_reach(uuid), public.prep_tool(uuid,text,jsonb), public.prep_ask(text,boolean), public.prep_asks_claim() to service_role;
revoke all on function public.manager_prep_calls(), public.manager_prep_called(uuid) from public, anon;
grant execute on function public.manager_prep_calls(), public.manager_prep_called(uuid) to authenticated;
