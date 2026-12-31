-- The new Daisy for people who call in. Her own table, tools and script, separate from every outbound call.
-- She answers only the owner's phones until private.inbound_settings.live is true. Everyone else keeps today's line.
create table private.inbound_settings (id boolean primary key default true check (id), live boolean not null default false, live_since timestamptz, test_phones text[] not null default array['6892828783','3055189384'],
  test_who text not null default 'prep' check (test_who in ('prep','ready','new')), test_file jsonb not null default '{}');
insert into private.inbound_settings (id, test_file) values (true, '{"first":"Doug","topics":["credit"],"score":590,"price":400000,"answers":{"credit_issue":"both","pay_down":"later","funds":"dated","price":"400000"},"history":[{"on":"Wednesday, December 16","note":"Working on his credit himself. Tax refund will pay the cards down.","facts":"High card balances and collections. Homes around $400,000. Expected to have the escrow money in January","answers":{"funds":"dated"}}]}');
create table private.inbound_calls (id uuid primary key default gen_random_uuid(), lead_id uuid references public.prephub_leads(id) on delete cascade, kind text not null default 'prep' check (kind = 'prep'), first_name text, phone text not null, email text,
  status text not null default 'live' check (status in ('live','done','failed')), result jsonb not null default '{}', transcript jsonb not null default '[]', sid text, created_at timestamptz not null default now(), ended_at timestamptz);
create unique index inbound_calls_sid on private.inbound_calls (sid) where sid is not null;
create index inbound_calls_at on private.inbound_calls (created_at desc);
alter table private.inbound_settings enable row level security; alter table private.inbound_calls enable row level security;
revoke all on private.inbound_settings, private.inbound_calls from public, anon, authenticated;
-- Her notes sit beside the outbound ones, so she reads both whichever way the next call goes.
alter table private.prep_notes drop constraint prep_notes_call_id_fkey;

-- The same rules as her credit, income and tax calls (30 days, check-ins, booking), copied onto the inbound table so neither can break the other.
do $do$
declare d text; r record;
begin
  d := replace(replace(pg_get_functiondef('private.prep_note_keep(uuid)'::regprocedure), 'private.welcome_calls', 'private.inbound_calls'), 'private.prep_note_keep', 'private.inbound_note_keep');
  execute d;
  d := pg_get_functiondef('public.prep_tool(uuid,text,jsonb)'::regprocedure);
  for r in select * from (values ('private.welcome_calls','private.inbound_calls'), ('private.prep_note_keep','private.inbound_note_keep'), ('public.prep_tool','public.inbound_tool'), ('daisy_prep_call','daisy_inbound'), ('''prep_call''','''inbound_call''')) v(was, now_is) loop
    if position(r.was in d) = 0 then raise exception 'Not found: %', r.was; end if; d := replace(d, r.was, r.now_is);
  end loop;
  -- A new time replaces the call that was already on Daisy's calendar.
  for r in select * from (values ($$      update private.prep_dates set status = 'moved' where lead_id = c.lead_id and status = 'set';
      insert into$$, $$      update private.prep_dates set status = 'moved' where lead_id = c.lead_id and status = 'set';
      with gone as (update public.ws_bookings b set status = 'canceled', canceled_at = now(), canceled_by = 'client', cancel_reason = 'Moved on a call with Daisy' where b.source_ref = c.lead_id::text and b.workspace_id = private.daisy_ws() and b.status in ('booked','confirmed') and b.starts_at > now() returning b.lead_id, b.starts_at)
        update public.ws_callbacks k set canceled_at = now() from gone g where k.workspace_id = private.daisy_ws() and k.lead_id = g.lead_id and k.at = g.starts_at and k.done_at is null and k.canceled_at is null;
      insert into$$)) v(was, now_is) loop
    if (length(d) - length(replace(d, r.was, ''))) / length(r.was) <> 1 then raise exception 'Not found once: %', r.was; end if; d := replace(d, r.was, r.now_is);
  end loop;
  execute d;
end $do$;

create function public.inbound_route(p_from text) returns boolean language sql stable security definer set search_path to '' as $$
  select live or right(regexp_replace(coalesce(p_from,''),'\D','','g'),10) = any(test_phones) from private.inbound_settings where id $$;
-- The team's phone is rung Monday to Saturday, 8 AM to 8 PM Eastern, the same hours as today's line.
create function private.inbound_team_hours(p_at timestamptz default now()) returns boolean language sql stable set search_path to '' as $$
  select extract(dow from timezone('America/New_York',p_at)) <> 0 and timezone('America/New_York',p_at)::time >= time '08:00' and timezone('America/New_York',p_at)::time < time '20:00' $$;

-- Someone is calling: who are they, and what does she need to know before she says hello.
create function public.inbound_open(p_from text, p_sid text) returns uuid language plpgsql security definer set search_path to '' as $$
declare ph text := right(regexp_replace(coalesce(p_from,''),'\D','','g'),10); l public.prephub_leads; s private.inbound_settings; v uuid;
begin
  select * into s from private.inbound_settings where id;
  update private.inbound_calls set status = 'failed', ended_at = now() where status = 'live' and created_at < now() - interval '30 minutes';
  if ph = any(s.test_phones) then
    insert into private.inbound_calls (phone, sid, first_name, email, result) values (ph, p_sid, coalesce(s.test_file->>'first','Doug'), 'drtglobal@gmail.com', jsonb_build_object('owner_test',true,'who',s.test_who,'file',s.test_file)) on conflict (sid) where sid is not null do update set sid = excluded.sid returning id into v;
    return v;
  end if;
  if length(ph) = 10 then
    select p.* into l from public.prephub_leads p join public.lead_operations o on o.lead_id = p.id where right(regexp_replace(p.phone,'\D','','g'),10) = ph and o.deleted_at is null and o.purging_at is null
      order by (o.archived_at is not null), p.created_at desc limit 1;
  end if;
  insert into private.inbound_calls (lead_id, phone, sid, first_name, email, result) values (l.id, coalesce(nullif(ph,''),'unknown'), p_sid, nullif(btrim(l.first_name),''), l.email, jsonb_build_object('who',case when l.id is null then 'new' when l.nurture_track = 'dpa' then 'ready' else 'prep' end))
    on conflict (sid) where sid is not null do update set sid = excluded.sid returning id into v;
  return v;
end $$;
create function public.inbound_context(p_id uuid) returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare c private.inbound_calls; test boolean; file jsonb; at_ timestamptz; daisy timestamptz; to_ text;
begin
  select * into c from private.inbound_calls where id = p_id; if c.id is null then return null; end if; test := c.lead_id is null and c.result ? 'file';
  file := case when test then (c.result->'file') || jsonb_build_object('answers',coalesce(c.result->'file'->'answers','{}') || coalesce(c.result->'answers','{}')) when c.lead_id is not null then private.prep_brief(c.lead_id) else '{}' end;
  if c.lead_id is not null then
    select min(x) into at_ from (select h.slot x from private.doug_calendar_holds h where h.slot > now() and right(regexp_replace(h.phone,'\D','','g'),10) = c.phone union all select b.slot from public.doug_live_bookings b where b.lead_id = c.lead_id and b.slot > now() and b.completed_at is null) q;
    select min(d.at) into daisy from private.prep_due() d where d.lead_id = c.lead_id and d.at > now();
  end if;
  select case when c.phone = right(transfer_to,10) then '+13055189384' else transfer_to end into to_ from private.welcome_call_settings where id;
  return file || jsonb_build_object('id',c.id,'who',c.result->>'who','first',c.first_name,'phone',c.phone,'scene',coalesce(c.result->>'scene',''),'now',to_char(timezone('America/New_York',now()),'FMDay, FMMonth FMDD, YYYY, FMHH12:MI AM'),
    'open',c.status = 'live','transfer_to',case when coalesce(c.result->>'scene','') <> '' then case when c.result->'file'->>'transfer' = 'true' then '+15550000000' end when test or private.inbound_team_hours() then to_ end,'team_hours',test or private.inbound_team_hours(),
    'daisy_ok',test or coalesce((select k.agreed and k.how in ('checkbox','button') from public.dpa_permissions k where k.lead_id = c.lead_id and k.channel = 'ai_call' order by k.agreed_at desc limit 1),false),
    'application',case when c.lead_id is not null then private.application_status(c.lead_id) else coalesce(c.result->'file'->'application','{"state":"new"}') end,
    'specialist_at',to_char(timezone('America/New_York',at_),'FMDay, FMMonth FMDD "at" FMHH12:MI AM'),'next_call',case when test then c.result->'file'->>'next_call' else to_char(timezone('America/New_York',daisy),'FMDay, FMMonth FMDD "at" FMHH12:MI AM') end);
end $$;
-- They asked for the link on this call, so it goes to the phone they are holding, unless they ever told us to stop.
create function public.inbound_reach(p_id uuid) returns jsonb language sql stable security definer set search_path to '' as $$
  select jsonb_build_object('first',c.first_name,'lead',c.lead_id,'practice',coalesce(c.result->>'scene','') <> '',
    'phone',case when c.phone ~ '^\d{10}$' and not public.ws_sms_stopped(c.phone) and not exists (select 1 from public.prephub_phone_suppressions s where s.phone = '+1'||c.phone) then c.phone end,
    'email',case when coalesce(c.email,'') <> '' and not exists (select 1 from public.prephub_email_suppressions s where s.email = lower(btrim(c.email))) then c.email end) from private.inbound_calls c where c.id = p_id $$;

create function public.inbound_act(p_id uuid, p_action text, p jsonb default '{}') returns jsonb language plpgsql security definer set search_path to '' as $$
declare c private.inbound_calls; test boolean; who text; said text; out jsonb;
begin
  select * into c from private.inbound_calls where id = p_id; if c.id is null then return null; end if;
  test := c.result ? 'owner_test'; who := coalesce(c.first_name, c.result->'caller'->>'name', 'Someone');
  if p_action = 'save' then update private.inbound_calls set result = result || p where id = p_id;
  elsif p_action = 'caller' then update private.inbound_calls set result = result || jsonb_build_object('caller',coalesce(result->'caller','{}') || (select coalesce(jsonb_object_agg(k,left(v,200)),'{}') from jsonb_each_text(p) x(k,v) where k in ('name','place','reason','kind') and btrim(coalesce(v,'')) <> '')) where id = p_id;
  elsif p_action = 'message' then
    update private.inbound_calls set result = result || jsonb_build_object('message',left(p->>'note',400)) where id = p_id;
    if not test then perform private.prep_text_owner('inbound-message:'||c.id, left(who||' called and needs a call back: '||coalesce(p->>'note',''),240), left('Call '||who||' at '||c.phone||'.',160)); end if;
  elsif p_action = 'transfer' then
    update private.inbound_calls set result = result || jsonb_build_object('transfer_answered',(p->>'answered')::boolean) where id = p_id;
    if not test and not (p->>'answered')::boolean then perform private.prep_text_owner('inbound-missed-transfer:'||c.id, left(who||' called, asked for a person, and nobody picked up.',240), left('Call '||who||' back at '||c.phone||'.',160)); end if;
  elsif p_action in ('stop','quit') then
    update private.inbound_calls set result = result || jsonb_build_object(case p_action when 'stop' then 'stopped' else 'not_interested' end,true) where id = p_id;
    if not test then
      if p_action = 'stop' and c.phone ~ '^\d{10}$' then insert into public.prephub_phone_suppressions (phone,source) values ('+1'||c.phone,'inbound_call') on conflict do nothing; end if;
      if c.lead_id is not null then insert into public.prephub_contact_preferences (lead_id,call_paused,email_paused,updated_at) values (c.lead_id,true,p_action = 'quit',now())
        on conflict (lead_id) do update set call_paused = true, email_paused = public.prephub_contact_preferences.email_paused or excluded.email_paused, updated_at = now(); end if;
    end if;
  elsif p_action = 'end' then
    if c.status <> 'live' then return '{"ok":true,"again":true}'; end if;
    update private.inbound_calls set status = case when p->>'status' = 'failed' then 'failed' else 'done' end, transcript = coalesce(p->'transcript','[]'), ended_at = now() where id = p_id returning * into c;
    if c.lead_id is not null then
      insert into public.lead_communications (lead_id,channel,direction,provider,template_key,subject,summary,status,provider_message_id,metadata,occurred_at)
        values (c.lead_id,'call','inbound','twilio','daisy_inbound','Called in, Daisy answered',left(coalesce(c.result->>'message',c.result->>'note',c.result->'caller'->>'reason',c.result->>'outcome','Hung up'),500),'answered',c.sid,jsonb_build_object('inbound_call',c.id,'outcome',c.result->>'outcome'),c.created_at);
    elsif not test and (c.result ? 'caller' or c.result ? 'note') then -- a new caller: kept where the owner sees it, without a text
      said := concat_ws('. ', c.result->'caller'->>'place', c.result->'caller'->>'reason', c.result->>'note');
      insert into public.doug_business_alerts (event_key,kind,source,summary,next_step,sms_status) values ('inbound-new:'||c.id,'hot_lead','Daisy',left('New caller: '||who||'. '||said,240),left(case when c.result ? 'started' then 'She texted them the link to start. ' else '' end||'Their number is '||c.phone||'.',160),'logged') on conflict do nothing;
    end if;
  end if;
  return '{"ok":true}';
end $$;
-- Practice calls against an AI caller. No phone rings and nothing is sent.
create function private.inbound_practice(p_who text, p_file jsonb, p_scene text) returns uuid language plpgsql security definer set search_path to '' as $$
declare v uuid;
begin
  insert into private.inbound_calls (first_name,phone,email,result) values (p_file->>'first','6892828783','drtglobal@gmail.com',jsonb_build_object('owner_test',true,'who',p_who,'file',p_file,'scene',left(p_scene,900))) returning id into v;
  perform net.http_post(url := 'https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/inbound-call', headers := jsonb_build_object('Content-Type','application/json','x-worker-secret',public.prephub_autopilot_secret()), body := jsonb_build_object('action','practice','id',v), timeout_milliseconds := 60000);
  return v;
end $$;
-- Daisy rings the owner and answers as if he had called in.
create function private.inbound_call_owner(p_who text default 'prep', p_phone text default '6892828783') returns uuid language plpgsql security definer set search_path to '' as $$
declare v uuid;
begin
  if p_phone not in ('6892828783','3055189384') then raise exception 'Test calls only go to the owner''s phones'; end if;
  insert into private.inbound_calls (first_name,phone,email,result) select coalesce(s.test_file->>'first','Doug'),p_phone,'drtglobal@gmail.com',jsonb_build_object('owner_test',true,'who',p_who,'file',s.test_file) from private.inbound_settings s returning id into v;
  perform net.http_post(url := 'https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/inbound-call', headers := jsonb_build_object('Content-Type','application/json','x-worker-secret',public.prephub_autopilot_secret()), body := jsonb_build_object('action','call_owner','id',v), timeout_milliseconds := 60000);
  return v;
end $$;
do $do$ declare f regprocedure; begin
  foreach f in array array['public.inbound_tool(uuid,text,jsonb)','public.inbound_route(text)','public.inbound_open(text,text)','public.inbound_context(uuid)','public.inbound_reach(uuid)','public.inbound_act(uuid,text,jsonb)','private.inbound_note_keep(uuid)','private.inbound_team_hours(timestamptz)','private.inbound_practice(text,jsonb,text)','private.inbound_call_owner(text,text)']::regprocedure[] loop
    execute format('revoke all on function %s from public, anon, authenticated', f); if f::text not like 'private.%' then execute format('grant execute on function %s to service_role', f); end if;
  end loop; end $do$;

-- The last time we reached out to this person, for "somebody called me from this number".
create function private.inbound_last_touch(p_lead uuid) returns text language sql stable security definer set search_path to '' as $$
  select 'We '||case m.channel when 'call' then 'called' when 'sms' then 'texted' else 'emailed' end||' them '||to_char(timezone('America/New_York',m.occurred_at),'FMDay, FMMonth FMDD "at" FMHH12:MI AM')||case when m.channel = 'call' and coalesce(m.subject,'') <> '' then ' ('||m.subject||')' else '' end
    from public.lead_communications m where m.lead_id = p_lead and m.direction = 'outbound' and m.channel in ('call','sms','email') and m.template_key is distinct from 'prephub_sms_owner_forward' and m.occurred_at > now() - interval '14 days' order by (m.channel = 'call') desc, m.occurred_at desc limit 1 $$;
revoke all on function private.inbound_last_touch(uuid) from public, anon, authenticated;

-- What she knows about programs, read from the same table the Scenario Desk uses, so it is as current as the last check. No rates and no outside phone numbers.
create function public.inbound_programs(p_place text default '', p_words text default '') returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare pl text := lower(btrim(coalesce(p_place,''))); w text := lower(btrim(coalesce(p_words,''))); cty text; ct text; out jsonb;
begin
  pl := btrim(regexp_replace(regexp_replace(pl, '\m(florida|fl|county|city of|in)\M', ' ', 'g'), '[^a-z0-9. -]+', ' ', 'g'));
  pl := btrim(regexp_replace(regexp_replace(pl, '^(ft|fort)\.? ', 'fort '), '^(st|saint)\.? ', 'st. '));
  if pl <> '' then
    select z.county, z.city into cty, ct from public.dpa_tool_zips z where z.state = 'FL' and (z.zip = substring(pl from '\d{5}') or lower(z.city) = pl or lower(z.county) = pl) order by (lower(z.city) = pl) desc limit 1;
    if cty is null then select p.county, p.city into cty, ct from public.dpa_tool_programs p where p.state = 'FL' and (lower(p.county) = pl or lower(p.city) = pl) limit 1; end if;
  end if;
  select coalesce(jsonb_agg(x.j order by x.pri, x.n),'[]') into out from (
    select row_number() over (order by q.hit desc, q.pri, q.near, q.max_amount desc nulls last) n, q.pri, jsonb_strip_nulls(jsonb_build_object('name',q.name,'run_by',q.agency,'where',case q.area_type when 'state' then 'anywhere in Florida' when 'county' then q.county||' County' else q.city end,
      'up_to',case when q.max_amount is not null then to_char(q.max_amount,'FM$999,999,999') end,'how_the_amount_works',q.amount_note,'paid_back',q.repayment,'jobs',q.occupation_rule,'first_time_buyer',q.first_time_required,'usual_credit_score',q.min_credit,
      'money_available',case q.funding_status when 'open' then 'open' when 'limited' then 'running low' when 'paused' then 'on hold right now' when 'closed' then 'closed right now' else 'has to be confirmed' end,'opens',to_char(q.opens_on,'FMMonth FMDD'),'checked',to_char(q.last_checked,'FMMonth FMDD'))) j
    from (select p.*, (w <> '' and (lower(p.name) like '%'||w||'%' or exists (select 1 from public.daisy_program_knowledge k where k.slug = p.slug and exists (select 1 from unnest(string_to_array(k.aliases,'|')) a where a <> '' and w like '%'||a||'%')))) hit,
        case p.funding_status when 'open' then 1 when 'limited' then 1 when 'unknown' then 2 when 'paused' then 3 else 4 end pri, case p.area_type when 'city' then 1 when 'county' then 2 else 3 end near
      from public.dpa_tool_programs p where p.active and p.state = 'FL') q
    where q.hit or w = '' and (q.area_type = 'state' and q.slug in ('fl-hometown','fl-assist','fl-hlp','fl-plus','nhf-fha') or cty is not null and q.county = cty and (q.area_type = 'county' or lower(q.city) = lower(coalesce(ct,''))) and not coalesce(ct,'') = any(coalesce(q.excluded_cities,'{}')))
  ) x where x.n <= 6;
  return jsonb_build_object('place',case when cty is not null then concat_ws(', ', nullif(ct,cty), cty||' County') end,'programs',out);
end $$;
do $do$ declare d text; r record; begin
  execute 'revoke all on function public.inbound_programs(text,text) from public, anon, authenticated'; execute 'grant execute on function public.inbound_programs(text,text) to service_role';
  d := pg_get_functiondef('public.inbound_context(uuid)'::regprocedure);
  for r in select * from (values ($$'open',c.status = 'live',$$, $$'open',c.status = 'live','last_touch',coalesce(case when c.lead_id is not null then private.inbound_last_touch(c.lead_id) end, c.result->'file'->>'last_touch', c.result->>'form'),$$)) v(was, now_is) loop
    if (length(d) - length(replace(d, r.was, ''))) / length(r.was) <> 1 then raise exception 'Not found once: %', r.was; end if; d := replace(d, r.was, r.now_is); end loop; execute d;
  -- Someone who started the form on the website and left: she knows their first name and why they may have heard from us.
  d := pg_get_functiondef('public.inbound_open(text,text)'::regprocedure);
  for r in select * from (values ($$    on conflict (sid) where sid is not null do update set sid = excluded.sid returning id into v;
  return v;$$, $$    on conflict (sid) where sid is not null do update set sid = excluded.sid returning id into v;
  if l.id is null and length(ph) = 10 then
    update private.inbound_calls c set first_name = nullif(btrim(f.first_name),''), result = c.result || jsonb_build_object('form','They started the form on our website and did not finish. We may have called or texted about that.')
      from (select s2.first_name from public.form_started s2 where right(regexp_replace(s2.phone,'\D','','g'),10) = ph limit 1) f where c.id = v;
  end if;
  return v;$$)) v(was, now_is) loop
    if (length(d) - length(replace(d, r.was, ''))) / length(r.was) <> 1 then raise exception 'Not found once: %', r.was; end if; d := replace(d, r.was, r.now_is); end loop; execute d;
end $do$;
