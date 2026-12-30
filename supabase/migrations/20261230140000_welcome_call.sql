-- Daisy's Day 1 call to 100% ready leads: within 5 minutes, one more try the next day if nobody answered, and a call back at the time they chose.
-- Customer calls stay off until calls_on is turned on.
create table if not exists private.welcome_calls (
  id uuid primary key default gen_random_uuid(), lead_id uuid references public.prephub_leads(id) on delete cascade,
  kind text not null check (kind in ('first','retry','callback')), first_name text not null, phone text not null, email text, status text not null default 'dialing',
  result jsonb not null default '{}'::jsonb, transcript jsonb not null default '[]'::jsonb, sid text, callback_at timestamptz, callback_done boolean not null default false,
  created_at timestamptz not null default now(), ended_at timestamptz);
create index if not exists welcome_calls_lead on private.welcome_calls (lead_id, created_at desc);
create table if not exists private.welcome_call_settings (id boolean primary key default true check (id), calls_on boolean not null default false, on_since timestamptz, retry_at time not null default '18:00', transfer_to text);
insert into private.welcome_call_settings (id, transfer_to) values (true, '+16892828783') on conflict do nothing;
alter table private.welcome_calls enable row level security;
alter table private.welcome_call_settings enable row level security;
revoke all on private.welcome_calls, private.welcome_call_settings from public, anon, authenticated;

-- May Daisy call this person right now? Their own checkbox, no STOP, not archived, inside calling hours, still at 100% with no application, and savings in place.
create or replace function private.welcome_call_ok(p_lead uuid) returns boolean language sql stable security definer set search_path to '' as $$
  select private.event_call_ok(p_lead, 'out')
    and exists (select 1 from private.prephub_dpa_journey_state s where s.lead_id = p_lead and s.submitted_at is null and s.call_at is null)
    and exists (select 1 from public.prephub_leads l where l.id = p_lead and not coalesce(private.savings_hold(l.assessment), false) and not public.ws_is_test_lead(l.lead_id, l.email, l.assessment) and not private.prephub_report_cohort(l.id))
$$;

create or replace function public.welcome_calls_claim() returns jsonb language plpgsql security definer set search_path to '' as $$
declare st private.welcome_call_settings; out jsonb; today date := timezone('America/New_York', now())::date;
begin
  perform pg_advisory_xact_lock(hashtext('welcome_calls'));
  update private.welcome_calls set status = 'failed', ended_at = now() where status = 'dialing' and created_at < now() - interval '15 minutes';
  select * into st from private.welcome_call_settings where id;
  if not st.calls_on or st.on_since is null then return '[]'; end if;
  with free as (select greatest(0, 2 - (select count(*) from private.welcome_calls where status = 'dialing')) n),
  due as (
    -- The time they chose. It comes first, and it is kept for two hours.
    select c.lead_id, 'callback' kind, 1 pri, c.callback_at at from private.welcome_calls c
      where c.callback_at between now() - interval '2 hours' and now() and not c.callback_done and c.lead_id is not null
    union all
    -- New at 100%: a minute and a half after signup, so the email is there first. Overnight leads wait for the morning.
    select l.id, 'first', 2, l.created_at from public.prephub_leads l
      where l.nurture_track = 'dpa' and l.created_at >= st.on_since and l.created_at between now() - interval '20 hours' and now() - interval '90 seconds'
        and not exists (select 1 from private.prephub_dpa_journey_state s where s.lead_id = l.id and s.application_opened_at is not null)
        and not exists (select 1 from private.welcome_calls c where c.lead_id = l.id or c.phone = right(regexp_replace(l.phone,'\D','','g'),10) and c.lead_id is not null)
    union all
    -- Nobody answered: one more try the next day.
    select f.lead_id, 'retry', 3, f.created_at from private.welcome_calls f
      where f.kind = 'first' and (f.status = 'no_answer' or f.result->>'outcome' = 'voicemail') and timezone('America/New_York', f.created_at)::date = today - 1
        and timezone('America/New_York', now())::time >= st.retry_at and f.callback_at is null
        and not exists (select 1 from private.prephub_dpa_journey_state s where s.lead_id = f.lead_id and s.application_opened_at is not null)
        and not exists (select 1 from private.welcome_calls c where c.lead_id = f.lead_id and c.id <> f.id)
  ), pick as (
    select distinct on (d.lead_id) d.*, coalesce(nullif(btrim(l.first_name),''),'there') first_name, right(regexp_replace(l.phone,'\D','','g'),10) phone, l.email
    from due d join public.prephub_leads l on l.id = d.lead_id
    where private.welcome_call_ok(d.lead_id)
      and not exists (select 1 from private.welcome_calls c where c.lead_id = d.lead_id and c.status = 'dialing')
      -- Florida allows three calls in 24 hours. We stop at two.
      and (select count(*) from public.lead_communications m where m.lead_id = d.lead_id and m.channel = 'call' and m.direction = 'outbound' and m.occurred_at > now() - interval '24 hours') < 2
    order by d.lead_id, d.pri
  ), put as (insert into private.welcome_calls (lead_id, kind, first_name, phone, email) select lead_id, kind, first_name, phone, email from pick order by pri, at limit (select n from free) returning id, lead_id, kind),
  used as (update private.welcome_calls c set callback_done = true from put p where p.kind = 'callback' and c.lead_id = p.lead_id and c.callback_at <= now() returning c.id)
  select coalesce(jsonb_agg(id), '[]') into out from put;
  return out;
end $$;

create or replace function public.welcome_call(p_id uuid, p_action text, p jsonb default '{}'::jsonb) returns jsonb language plpgsql security definer set search_path to '' as $$
declare c private.welcome_calls; test boolean; loop_ boolean; at timestamptz; et timestamp; n integer; to_ text;
begin
  select * into c from private.welcome_calls where id = p_id; if c.id is null then return null; end if;
  test := c.result ? 'owner_test'; loop_ := test and coalesce(c.result->>'scene','') <> '';
  if p_action = 'context' then
    select transfer_to into to_ from private.welcome_call_settings where id;
    return jsonb_build_object('first',c.first_name,'phone',c.phone,'kind',c.kind,'now',to_char(timezone('America/New_York',now()),'FMDay, FMMonth FMDD, YYYY, FMHH12:MI AM'),'scene',c.result->>'scene','loop',loop_,
      'transfer_to',case when right(to_,10) <> c.phone or loop_ then to_ end,'ok',c.status = 'dialing' and (test or private.welcome_call_ok(c.lead_id)));
  elsif p_action = 'email' then
    n := coalesce((c.result->>'emails')::integer,0) + 1; if n > 2 or coalesce(c.email,'') = '' then return null; end if;
    if c.lead_id is not null and (exists (select 1 from public.prephub_email_suppressions s where s.email = lower(btrim(c.email))) or exists (select 1 from public.prephub_contact_preferences q where q.lead_id = c.lead_id and q.email_paused)) then return null; end if;
    update private.welcome_calls set result = result || jsonb_build_object('emails',n) where id = p_id;
    return jsonb_build_object('email',c.email,'first',c.first_name,'lead_id',c.lead_id,'n',n,'practice',loop_);
  elsif p_action = 'emailed' then
    update private.welcome_calls set result = result || jsonb_build_object('link_sent',(p->>'sent')::boolean) where id = p_id;
    if c.lead_id is not null then
      insert into public.lead_communications (lead_id,channel,direction,provider,template_key,subject,summary,status,provider_message_id,metadata,occurred_at)
      values (c.lead_id,'email','outbound','resend','dpa_welcome_call_link',p->>'subject','Application link, sent by Daisy during the call',case when (p->>'sent')::boolean then 'sent' else 'failed' end,p->>'provider',jsonb_build_object('welcome_call',c.id),now());
    end if;
  elsif p_action = 'callback' then
    begin et := (p->>'when')::timestamp; at := et at time zone 'America/New_York'; exception when others then return '{"saved":false,"say":"I didn''t catch that. What day and time work for you?"}'; end;
    if at is null or at < now() + interval '10 minutes' then return '{"saved":false,"say":"That time has already passed. What other time works for you?"}'; end if;
    if at > now() + interval '21 days' then return '{"saved":false,"say":"I can set a call up to three weeks out. What day works for you?"}'; end if;
    if et::time < time '09:00' or et::time > time '19:45' then return '{"saved":false,"say":"I can call between 9 in the morning and 7:45 at night, Eastern time. What time works for you?"}'; end if;
    update private.welcome_calls set callback_at = at where id = p_id;
    update private.welcome_calls set callback_done = true where lead_id = c.lead_id and id <> p_id and not callback_done;
    return jsonb_build_object('saved',true,'spoken',case when et::date = timezone('America/New_York',now())::date then 'today' when et::date = timezone('America/New_York',now())::date + 1 then 'tomorrow' else to_char(et,'FMDay, FMMonth FMDD') end||' at '||to_char(et,case when extract(minute from et) = 0 then 'FMHH12 AM' else 'FMHH12:MI AM' end)||' Eastern');
  elsif p_action = 'note' then update private.welcome_calls set result = result || jsonb_build_object('notes',coalesce(result->'notes','[]') || jsonb_build_array(left(p->>'note',400))) where id = p_id;
  elsif p_action = 'save' then update private.welcome_calls set result = result || p where id = p_id;
  elsif p_action = 'transfer' then update private.welcome_calls set result = result || jsonb_build_object('transfer_answered',(p->>'answered')::boolean) where id = p_id;
    if not test and not (p->>'answered')::boolean then
      insert into public.doug_business_alerts(event_key,kind,source,summary,next_step,sms_status) values ('welcome-call-missed-transfer:'||c.id,'hot_lead','Daisy',left(c.first_name||' asked Daisy for a person and nobody picked up.',240),left('Call '||c.first_name||' back at '||c.phone||'.',160),'pending') on conflict do nothing;
    end if;
  elsif p_action in ('stop','quit') then
    update private.welcome_calls set result = result || jsonb_build_object(case p_action when 'stop' then 'stopped' else 'not_interested' end,true), callback_at = null where id = p_id;
    if not test then
      if p_action = 'stop' then insert into public.prephub_phone_suppressions (phone,source) values ('+1'||c.phone,'welcome_call') on conflict do nothing; end if;
      insert into public.prephub_contact_preferences (lead_id,call_paused,email_paused,updated_at) values (c.lead_id,true,p_action = 'quit',now())
        on conflict (lead_id) do update set call_paused = true, email_paused = public.prephub_contact_preferences.email_paused or excluded.email_paused, updated_at = now();
    end if;
  elsif p_action = 'end' then
    if c.status <> 'dialing' then return '{"ok":true}'; end if;
    update private.welcome_calls set status = case when p->>'no_answer' = 'true' then 'no_answer' when p->>'status' = 'failed' then 'failed' else 'done' end, transcript = coalesce(p->'transcript','[]'), sid = coalesce(p->>'sid',sid), ended_at = now() where id = p_id returning * into c;
    if not test and c.status <> 'failed' then
      insert into public.lead_communications (lead_id,channel,direction,provider,template_key,subject,summary,status,provider_message_id,metadata,occurred_at)
      values (c.lead_id,'call','outbound','twilio','dpa_welcome_call','Daisy''s welcome call',coalesce(c.result->>'outcome',c.status),case when c.status = 'done' and coalesce(c.result->>'outcome','') <> 'voicemail' then 'answered' else 'completed' end,c.sid,
        jsonb_build_object('outcome',coalesce(c.result->>'outcome',c.status),'kind',c.kind,'callback_at',c.callback_at),c.created_at);
      if jsonb_array_length(coalesce(c.result->'notes','[]')) > 0 and not c.result ? 'stopped' then
        insert into public.doug_business_alerts(event_key,kind,source,summary,next_step,sms_status) values ('welcome-call-note:'||c.id,'hot_lead','Daisy',left(c.first_name||', on Daisy''s welcome call: '||(select string_agg(x,' ') from jsonb_array_elements_text(c.result->'notes') x),240),left('Call '||c.first_name||' at '||c.phone||'.',160),'logged') on conflict do nothing;
      end if;
    end if;
  end if;
  return '{"ok":true}';
end $$;

-- Test calls. With a scene, an AI plays the customer and no phone rings. Without one, it rings one of the owner's own two phones.
create or replace function private.welcome_call_test(p_scene text default '', p_kind text default 'first', p_phone text default '6892828783') returns uuid language plpgsql security definer set search_path to '' as $$
declare v uuid;
begin
  if p_phone not in ('6892828783','3055189384') then raise exception 'Test calls only go to the owner''s phones'; end if;
  insert into private.welcome_calls (kind,first_name,phone,email,result) values (p_kind,'Doug',p_phone,'drtglobal@gmail.com',jsonb_build_object('owner_test',true,'scene',left(p_scene,900))) returning id into v;
  perform net.http_post(url := 'https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/welcome-call', headers := jsonb_build_object('Content-Type','application/json','x-worker-secret',public.prephub_autopilot_secret()), body := jsonb_build_object('action','dial','ids',jsonb_build_array(v)), timeout_milliseconds := 60000);
  return v;
end $$;

create or replace function private.welcome_calls_tick() returns void language plpgsql security definer set search_path to '' as $$
declare ids jsonb := public.welcome_calls_claim();
begin
  if jsonb_array_length(ids) > 0 then
    perform net.http_post(url := 'https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/welcome-call', headers := jsonb_build_object('Content-Type','application/json','x-worker-secret',public.prephub_autopilot_secret()), body := jsonb_build_object('action','dial','ids',ids), timeout_milliseconds := 60000);
  end if;
end $$;
revoke all on function private.welcome_call_ok(uuid), public.welcome_calls_claim(), public.welcome_call(uuid,text,jsonb), private.welcome_call_test(text,text,text), private.welcome_calls_tick() from public, anon, authenticated;
grant execute on function public.welcome_calls_claim(), public.welcome_call(uuid,text,jsonb) to service_role;
select cron.schedule('welcome-calls','* * * * *','select private.welcome_calls_tick()');
