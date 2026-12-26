-- The PREPHUB Live nurture track: who gets which message, and when. The words live in manager/event-track.mjs; edits made in the Manager are kept here.
create table if not exists private.event_track_edits (step text primary key, subject text, body text not null, edited_by uuid, edited_at timestamptz not null default now());
create table if not exists private.event_calls (
  id uuid primary key default gen_random_uuid(), lead_id uuid references public.prephub_leads(id) on delete cascade, event_date date not null,
  side text not null check (side in ('out','in')), first_name text not null, phone text not null, status text not null default 'dialing',
  result jsonb not null default '{}'::jsonb, transcript jsonb not null default '[]'::jsonb, sid text,
  created_at timestamptz not null default now(), ended_at timestamptz, unique (lead_id, event_date));
create table if not exists private.event_wins (
  id uuid primary key default gen_random_uuid(), lead_id uuid references public.prephub_leads(id) on delete cascade, event_date date not null,
  first_name text not null, win text not null, may_share boolean not null default false, source text not null default 'page',
  created_at timestamptz not null default now(), unique (lead_id, event_date));
create table if not exists private.event_track_settings (id boolean primary key default true check (id), calls_on boolean not null default true, released boolean not null default false); -- nothing goes out until released
insert into private.event_track_settings (id) values (true) on conflict do nothing;
alter table private.event_track_edits enable row level security;
alter table private.event_calls enable row level security;
alter table private.event_wins enable row level security;
alter table private.event_track_settings enable row level security;
revoke all on private.event_track_edits, private.event_calls, private.event_wins, private.event_track_settings from public, anon, authenticated;

-- side: all = everyone, out = not signed up for this event, in = signed up. "after" goes out the day after the last event and points to this one.
drop function if exists private.prephub_live_slots(date);
create function private.prephub_live_slots(p_event date) returns table (piece text, channel text, due_at timestamptz, expires_at timestamptz, side text)
language sql stable set search_path to '' as $$
  select v.piece, v.channel, (v.day + v.at) at time zone 'America/New_York',
    case when v.piece = 'hourSms' then ((v.day + v.at) at time zone 'America/New_York') + interval '40 minutes' else (v.day + 1)::timestamp at time zone 'America/New_York' end, v.side
  from (values
    ('after','email',private.prephub_live_date((p_event - interval '1 month')::date) + 1,time '10:00','all'),
    ('onething','email',p_event - 21,time '10:00','all'),
    ('community','email',p_event - 14,time '10:00','out'), ('win','email',p_event - 14,time '10:00','in'),
    ('question','email',p_event - 7,time '10:00','out'), ('friend','email',p_event - 7,time '10:00','in'),
    ('lateinvite','email',case when p_event = date '2026-12-29' then p_event - 2 end,time '14:00','out'),
    ('tomorrowout','email',p_event - 1,time '10:00','out'), ('tomorrowin','email',p_event - 1,time '10:00','in'), ('tomorrowSms','sms',p_event - 1,time '10:00','in'),
    ('todayout','email',p_event,time '09:00','out'), ('todayin','email',p_event,time '09:00','in'), ('hourSms','sms',p_event,time '18:00','in')) v(piece,channel,day,at,side)
  where v.day is not null
$$;

create or replace function private.event_signed_up(p_lead uuid, p_event date) returns boolean language sql stable security definer set search_path to '' as $$
  select exists (select 1 from public.webinar_registrations r where r.lead_id = p_lead and r.source = 'prephub-live' and r.session_at = ((p_event + time '19:00') at time zone 'America/New_York'))
$$;
-- Emails: anyone who said yes to our emails. Someone who signed up also gets the emails about the night they signed up for, unless they unsubscribed or said STOP.
create or replace function private.event_email_ok(p_lead uuid, p_email text, p_event date, p_piece text) returns boolean language sql stable security definer set search_path to '' as $$
  select private.prephub_live_email_ok(p_lead, p_email) or (
    (p_piece in ('win','tomorrowin','todayin') and private.event_signed_up(p_lead, p_event) or p_piece = 'after' and private.event_signed_up(p_lead, private.prephub_live_date((p_event - interval '1 month')::date)))
    and p_email ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
    and not exists (select 1 from public.prephub_email_suppressions s where s.email = lower(p_email))
    and not exists (select 1 from public.prephub_leads l where l.id = p_lead and (public.ws_sms_stopped(l.phone) or exists (select 1 from public.prephub_phone_suppressions p where p.phone = private.prephub_e164(l.phone)))))
$$;

create or replace function public.prephub_live_due(p_sms boolean default false) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare cfg private.prephub_live_sequence; result jsonb; today date := timezone('America/New_York',now())::date;
begin
  if not pg_try_advisory_xact_lock(59212040) then return '[]'; end if;
  select * into cfg from private.prephub_live_sequence;
  if not cfg.enabled or not (select released from private.event_track_settings) then return '[]'; end if;
  with dates as (select distinct private.prephub_live_date((today + make_interval(months => n))::date) event_date from generate_series(0,1) n),
  people as (
    select l.*, private.prephub_e164(l.phone) e164 from public.prephub_leads l left join public.lead_operations o on o.lead_id = l.id
    where l.nurture_track in ('prephub','dpa') and o.archived_at is null and o.deleted_at is null and o.purging_at is null
      and not private.prephub_report_cohort(l.id) and not public.ws_is_test_lead(l.lead_id, l.email, l.assessment)
  ), candidates as (
    select distinct on (case when t.channel = 'email' then lower(l.email) else l.e164 end, d.event_date, t.piece) l.id, l.email, l.e164 phone, l.first_name, l.nurture_state, l.zip, d.event_date, t.piece, t.channel, t.due_at
    from dates d cross join lateral private.prephub_live_slots(d.event_date) t join people l on true
    where d.event_date >= today and now() >= t.due_at and now() < t.expires_at
      and (t.side = 'all' or (t.side = 'in') = private.event_signed_up(l.id, d.event_date))
      -- Never the same message twice to one person, even if they are in here twice.
      and not exists (select 1 from private.prephub_live_deliveries x join public.prephub_leads p on p.id = x.lead_id where x.event_date = d.event_date and x.piece = t.piece
        and (x.lead_id = l.id or t.channel = 'email' and lower(p.email) = lower(l.email) or t.channel = 'sms' and private.prephub_e164(p.phone) = l.e164))
      and (t.channel = 'sms' or not exists (select 1 from private.prephub_live_deliveries x join public.prephub_leads p on p.id = x.lead_id where lower(p.email) = lower(l.email) and x.channel = 'email'
        and x.status in ('sending','accepted','uncertain') and timezone('America/New_York',x.created_at)::date = today))
      -- Invites give way to a busy week. Messages about a night they signed up for do not.
      and (t.side = 'in' or t.piece in ('after','lateinvite') or private.prephub_live_regular_days(l.id,today) + (select count(distinct timezone('America/New_York',x.due_at)::date) from private.prephub_live_deliveries x
        where x.lead_id = l.id and x.status in ('sending','accepted','uncertain') and timezone('America/New_York',x.due_at)::date between date_trunc('week',today::timestamp)::date and today - 1) < 3)
      and case when t.channel = 'email' then private.event_email_ok(l.id, l.email, d.event_date, t.piece)
        else p_sms and private.prephub_sms_can_send(l.id, l.e164) and private.form_finish_hours('text', l.zip) and not private.prephub_live_spot_tagged(l.assessment) end
    order by case when t.channel = 'email' then lower(l.email) else l.e164 end, d.event_date, t.piece, l.created_at desc, l.id
  ), one as (
    select distinct on (c.id, c.channel) c.* from candidates c order by c.id, c.channel, c.event_date, c.due_at limit 25
  ), put as (
    insert into private.prephub_live_deliveries (lead_id,event_date,piece,channel,due_at) select id,event_date,piece,channel,due_at from one on conflict (lead_id,event_date,piece) do nothing returning *
  )
  select coalesce(jsonb_agg(jsonb_build_object('id',i.id,'event',i.event_date,'piece',i.piece,'channel',i.channel,'email',b.email,'phone',b.phone,'first',b.first_name,
    'state',coalesce(b.nurture_state,case when b.zip ~ '^(30|31|398|399)' then 'GA' else 'FL' end),
    'edit',(select jsonb_build_object('subject',e.subject,'body',e.body) from private.event_track_edits e where e.step = i.piece))),'[]') into result
  from put i join one b on (b.id,b.event_date,b.piece) = (i.lead_id,i.event_date,i.piece);
  return result;
end $$;
-- Checked again right before a text leaves.
create or replace function public.event_text_ok(p_delivery uuid) returns boolean language sql stable security definer set search_path to '' as $$
  select exists (select 1 from private.prephub_live_deliveries d join public.prephub_leads l on l.id = d.lead_id where d.id = p_delivery and d.channel = 'sms' and d.status = 'sending'
    and private.event_signed_up(l.id, d.event_date) and private.prephub_sms_can_send(l.id, private.prephub_e164(l.phone)) and private.form_finish_hours('text', l.zip))
$$;
-- The one-tap sign-up works for buyers who are already 100% ready too.
do $$ declare d text := pg_get_functiondef('public.reserve_monthly_prephub_live(uuid,uuid,timestamptz,text,boolean)'::regprocedure); begin
  if d like '%l.nurture_track=''prephub''%' then execute replace(d, 'l.nurture_track=''prephub''', 'l.nurture_track in (''prephub'',''dpa'')');
  elsif d not like '%''dpa''%' then raise exception 'reserve_monthly_prephub_live changed shape'; end if;
end $$;

create or replace function public.event_win_save(p_delivery uuid, p_win text, p_share boolean) returns boolean language plpgsql security definer set search_path to '' as $$
declare d private.prephub_live_deliveries; w text := left(btrim(regexp_replace(coalesce(p_win,''),'\s+',' ','g')),500);
begin
  select * into d from private.prephub_live_deliveries where id = p_delivery; if d.id is null or length(w) < 3 then return false; end if;
  insert into private.event_wins (lead_id,event_date,first_name,win,may_share) select l.id,d.event_date,coalesce(nullif(btrim(l.first_name),''),'Someone'),w,coalesce(p_share,false) from public.prephub_leads l where l.id = d.lead_id
  on conflict (lead_id,event_date) do update set win = excluded.win, may_share = excluded.may_share, source = 'page', created_at = now();
  return true;
end $$;

-- Daisy's calls. Invites go only to people who checked the box for calls from Daisy; people who signed up need any yes to her calls.
create or replace function private.event_call_ok(p_lead uuid, p_side text) returns boolean language sql stable security definer set search_path to '' as $$
  select exists (select 1 from public.prephub_leads l left join public.lead_operations o on o.lead_id = l.id
    cross join lateral (select p.agreed, p.how, p.phone from public.dpa_permissions p where p.lead_id = l.id and p.channel = 'ai_call' order by p.agreed_at desc limit 1) k
    where l.id = p_lead and o.archived_at is null and o.deleted_at is null and o.purging_at is null and k.agreed and (p_side = 'in' or k.how = 'checkbox')
      and k.phone = right(regexp_replace(l.phone,'\D','','g'),10) and not public.ws_sms_stopped(l.phone)
      and not exists (select 1 from public.prephub_phone_suppressions s where s.phone = private.prephub_e164(l.phone))
      and not coalesce((public.daisy_phone_contact_state(private.prephub_e164(l.phone))->>'blocked')::boolean,true)
      and private.form_finish_hours('call', l.zip))
$$;
create or replace function private.event_call_day(p_event date) returns timestamptz language sql immutable set search_path to '' as $$
  select ((case when p_event = date '2026-12-29' then p_event - 1 else p_event - 5 end) + time '13:00') at time zone 'America/New_York'
$$;
create or replace function public.event_calls_claim() returns jsonb language plpgsql security definer set search_path to '' as $$
declare today date := timezone('America/New_York',now())::date; ev date; out jsonb;
begin
  perform pg_advisory_xact_lock(hashtext('event_calls'));
  update private.event_calls set status = 'failed', ended_at = now() where status = 'dialing' and created_at < now() - interval '15 minutes';
  ev := private.prephub_live_date(today); if ev < today then ev := private.prephub_live_date((today + interval '1 month')::date); end if;
  if not (select calls_on and released from private.event_track_settings) or not (select enabled from private.prephub_live_sequence)
    or now() < private.event_call_day(ev) or now() >= private.event_call_day(ev) + interval '7 hours'
    or exists (select 1 from public.ws_realtors where kind = 'doug' and blocked ? today::text) then return '[]'; end if;
  with free as (select greatest(0, 2 - (select count(*) from private.event_calls where status = 'dialing')) n),
  pick as (
    select distinct on (l.phone) l.id, l.first_name, l.phone, private.event_signed_up(l.id, ev) signed from public.prephub_leads l
    where l.nurture_track in ('prephub','dpa') and not public.ws_is_test_lead(l.lead_id, l.email, l.assessment) and not private.prephub_report_cohort(l.id)
      and private.event_call_ok(l.id, case when private.event_signed_up(l.id, ev) then 'in' else 'out' end)
      and not exists (select 1 from private.event_calls c where c.event_date = ev and (c.lead_id = l.id or right(regexp_replace(c.phone,'\D','','g'),10) = right(regexp_replace(l.phone,'\D','','g'),10)))
      -- Not on a day Daisy already called them.
      and not exists (select 1 from public.lead_communications m where m.lead_id = l.id and m.channel = 'call' and m.direction = 'outbound' and m.occurred_at > now() - interval '20 hours')
    order by l.phone, l.created_at desc
  ), put as (insert into private.event_calls (lead_id,event_date,side,first_name,phone)
    select id, ev, case when signed then 'in' else 'out' end, coalesce(nullif(btrim(first_name),''),'there'), right(regexp_replace(phone,'\D','','g'),10) from pick order by signed desc limit (select n from free) on conflict do nothing returning id)
  select coalesce(jsonb_agg(id),'[]') into out from put;
  return out;
end $$;
create or replace function public.event_call(p_id uuid, p_action text, p jsonb default '{}') returns jsonb language plpgsql security definer set search_path to '' as $$
declare c private.event_calls; test boolean; r jsonb; w text;
begin
  select * into c from private.event_calls where id = p_id; if c.id is null then return null; end if; test := c.result ? 'owner_test';
  if p_action = 'context' then
    return jsonb_build_object('first',c.first_name,'phone',c.phone,'side',c.side,'event',c.event_date,'today',timezone('America/New_York',now())::date,'scene',c.result->>'scene','loop',test,'ok',c.status = 'dialing' and (test or private.event_call_ok(c.lead_id,c.side)));
  elsif p_action = 'spot' then
    if test then return '{"saved":true}'; end if;
    select public.reserve_monthly_prephub_live(a.intro_webinar, c.lead_id, (c.event_date + time '19:00') at time zone 'America/New_York', '', false) into r from public.prephub_autopilot_settings a where a.id;
    update private.event_calls set result = result || '{"spot":true}' where id = p_id; return jsonb_build_object('saved', r ? 'id');
  elsif p_action = 'win' then w := left(btrim(coalesce(p->>'win','')),500); if length(w) < 3 then return '{"saved":false}'; end if;
    update private.event_calls set result = result || jsonb_build_object('win',w,'may_share',coalesce((p->>'may_share')::boolean,false)) where id = p_id;
    if not test then insert into private.event_wins (lead_id,event_date,first_name,win,may_share,source) values (c.lead_id,c.event_date,c.first_name,w,coalesce((p->>'may_share')::boolean,false),'Daisy')
      on conflict (lead_id,event_date) do update set win = excluded.win, may_share = excluded.may_share, source = 'Daisy', created_at = now(); end if; return '{"saved":true}';
  elsif p_action = 'note' then update private.event_calls set result = result || jsonb_build_object('notes',coalesce(result->'notes','[]') || jsonb_build_array(left(p->>'note',400))) where id = p_id;
  elsif p_action = 'save' then update private.event_calls set result = result || p where id = p_id;
  elsif p_action = 'stop' then update private.event_calls set result = result || '{"stopped":true}' where id = p_id;
    if not test then insert into public.prephub_phone_suppressions (phone,source) values ('+1'||c.phone,'event_call') on conflict do nothing; end if;
  elsif p_action = 'end' then
    update private.event_calls set status = case when p->>'no_answer' = 'true' then 'no_answer' when p->>'status' = 'failed' then 'failed' else 'done' end, transcript = coalesce(p->'transcript','[]'), sid = coalesce(p->>'sid',sid), ended_at = now() where id = p_id returning * into c;
    if not test and c.status <> 'failed' then
      insert into public.lead_communications (lead_id,channel,direction,provider,template_key,subject,summary,status,provider_message_id) values (c.lead_id,'call','outbound','twilio','event_daisy_call','PREPHUB Live call',coalesce(c.result->>'outcome',c.status),case when c.status = 'done' then 'answered' else 'no-answer' end,c.sid);
      if jsonb_array_length(coalesce(c.result->'notes','[]')) > 0 and not c.result ? 'stopped' then
        insert into public.doug_business_alerts(event_key,kind,source,summary,next_step,sms_status) values ('event-call-note:'||c.id,'hot_lead','Daisy',left(c.first_name||', on Daisy''s PREPHUB Live call: '||(select string_agg(x,' ') from jsonb_array_elements_text(c.result->'notes') x),240),left('Call '||c.first_name||' at '||c.phone||'.',160),'logged') on conflict do nothing;
      end if;
    end if;
  end if;
  return '{"ok":true}';
end $$;
-- Practice calls: an AI plays the buyer and no phone rings.
create or replace function public.event_call_practice(p_side text, p_scene text) returns uuid language sql security definer set search_path to '' as $$
  insert into private.event_calls (event_date,side,first_name,phone,result) values (private.prephub_live_date(timezone('America/New_York',now())::date),p_side,'Doug','6892828783',jsonb_build_object('owner_test',true,'scene',left(p_scene,600))) returning id
$$;

create or replace function public.manager_event_track() returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare ev date := private.prephub_live_date(timezone('America/New_York',now())::date);
begin
  if not private.is_manager() then raise exception 'Manager access required' using errcode = '42501'; end if;
  if ev < timezone('America/New_York',now())::date then ev := private.prephub_live_date((ev + interval '1 month')::date); end if;
  return jsonb_build_object('event',ev,'on',(select enabled from private.prephub_live_sequence) and (select released from private.event_track_settings),
    'signed',(select coalesce(jsonb_agg(jsonb_build_object('n',btrim(coalesce(l.first_name,r.first_name)||' '||coalesce(l.last_name,'')),'ph',l.phone,'q',r.tracking->>'question','at',r.created_at) order by r.created_at),'[]') from public.webinar_registrations r left join public.prephub_leads l on l.id = r.lead_id
      where r.source = 'prephub-live' and r.session_at = ((ev + time '19:00') at time zone 'America/New_York')),
    'wins',(select coalesce(jsonb_agg(jsonb_build_object('n',w.first_name,'w',w.win,'ok',w.may_share,'by',w.source,'at',w.created_at) order by w.may_share desc,w.created_at),'[]') from private.event_wins w where w.event_date = ev),
    'sent',(select coalesce(jsonb_object_agg(q.piece,q.n),'{}') from (select piece,count(*) n from private.prephub_live_deliveries where status = 'accepted' and created_at > now() - interval '30 days' group by piece
      union all select 'call'||side,count(*) from private.event_calls where not result ? 'owner_test' and created_at > now() - interval '30 days' group by side) q),
    'edits',(select coalesce(jsonb_object_agg(step,jsonb_build_object('subject',subject,'body',body)),'{}') from private.event_track_edits));
end $$;
-- Saving words in the Manager. A text must keep its link and the STOP line. Sending null puts the original words back.
create or replace function public.manager_event_track_edit(p_step text, p_subject text, p_body text) returns void language plpgsql security definer set search_path to '' as $$
begin
  if not exists (select 1 from public.manager_members where user_id = auth.uid() and active and role = 'owner') then raise exception 'Only the owner can change the words' using errcode = '42501'; end if;
  if p_step not in (select piece from private.prephub_live_slots(date '2026-12-29')) then raise exception 'That step can’t be edited here'; end if;
  if p_body is null then delete from private.event_track_edits where step = p_step; return; end if;
  if length(btrim(p_body)) not between 10 and 2500 then raise exception 'Write between 10 and 2,500 characters'; end if;
  if regexp_replace(p_body||coalesce(p_subject,''),'\{(first|date|next|topic|programs|join)\}','','g') ~ '[{}]' then raise exception 'Check the words in { }. You can use {first}, {date}, {next}, {topic} or {join}.'; end if;
  if p_step like '%Sms' then
    if position('{join}' in p_body) = 0 or p_body !~* 'reply stop' then raise exception 'Keep {join} and “Reply STOP to opt out.” in the text'; end if;
    if length(p_body) > 280 then raise exception 'Keep the text under 280 characters'; end if;
  elsif length(btrim(coalesce(p_subject,''))) not between 3 and 150 then raise exception 'Write a subject'; end if;
  insert into private.event_track_edits (step,subject,body,edited_by) values (p_step,nullif(btrim(p_subject),''),btrim(p_body),auth.uid())
  on conflict (step) do update set subject = excluded.subject, body = excluded.body, edited_by = excluded.edited_by, edited_at = now();
end $$;
create or replace function private.event_calls_tick() returns void language plpgsql security definer set search_path to '' as $$
declare ev date := private.prephub_live_date(timezone('America/New_York',now())::date);
begin
  if ev < timezone('America/New_York',now())::date then ev := private.prephub_live_date((ev + interval '1 month')::date); end if;
  if now() between private.event_call_day(ev) and private.event_call_day(ev) + interval '7 hours' then
    perform net.http_post(url := 'https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/event-call', headers := jsonb_build_object('Content-Type','application/json','x-worker-secret',public.prephub_autopilot_secret()), body := '{"action":"work"}'::jsonb, timeout_milliseconds := 60000);
  end if;
end $$;
revoke all on function private.prephub_live_slots(date), private.event_signed_up(uuid,date), private.event_email_ok(uuid,text,date,text), private.event_call_ok(uuid,text), private.event_call_day(date), private.event_calls_tick(),
  public.prephub_live_due(boolean), public.event_text_ok(uuid), public.event_win_save(uuid,text,boolean), public.event_calls_claim(), public.event_call(uuid,text,jsonb), public.event_call_practice(text,text), public.manager_event_track(), public.manager_event_track_edit(text,text,text) from public, anon, authenticated;
grant execute on function public.prephub_live_due(boolean), public.event_text_ok(uuid), public.event_win_save(uuid,text,boolean), public.event_calls_claim(), public.event_call(uuid,text,jsonb), public.event_call_practice(text,text) to service_role;
grant execute on function public.manager_event_track(), public.manager_event_track_edit(text,text,text) to authenticated;
select cron.schedule('event-calls', '*/3 * * * *', 'select private.event_calls_tick()');
