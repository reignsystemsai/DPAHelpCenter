-- The first 3 days after someone reaches 100%: one clear next step a day, by where their application is.
-- Day 1: welcome email, text and call (already live), plus a text when they miss a call. Day 2, 11 AM: a text (an email if they never agreed to texts), and at 6 PM a second call only if they never picked up.
-- Day 3, 10 AM: an email. Finishing it sends the congratulations text. A reply or a call back time holds the rest.
create table private.first_days_settings (id boolean primary key default true check (id), sending boolean not null default false, on_since timestamptz);
insert into private.first_days_settings (id) values (true);
create table private.first_days_sends (id uuid primary key default gen_random_uuid(), lead_id uuid not null references public.prephub_leads(id) on delete cascade, touch text not null, channel text not null check (channel in ('sms','email')),
  status text not null default 'claimed', words text, provider_id text, created_at timestamptz not null default now(), sent_at timestamptz, unique (lead_id, touch));
alter table private.first_days_settings enable row level security; alter table private.first_days_sends enable row level security;
revoke all on private.first_days_settings, private.first_days_sends from public, anon, authenticated;

-- The page names match the application, all twelve.
create or replace function private.application_page(p_step integer) returns text language sql immutable set search_path to '' as $$
  select (array['','Borrower','Co-borrower','Address history','Employment and income','Assets and liabilities','Real estate owned','Loan and property','Declarations','Military service','Demographic information','Credit permission','Review and submit'])[p_step + 1];
$$;
create or replace function private.application_status(p_lead uuid) returns jsonb language sql stable security definer set search_path to '' as $$
  select case when p_lead is null then '{"state":"new"}'::jsonb else (select jsonb_strip_nulls(jsonb_build_object(
    'state',case when a.submitted_at is not null then 'submitted' when a.lead_id is not null or s.application_opened_at is not null then 'opened' else 'new' end,
    'page',case when a.submitted_at is null then nullif(private.application_page(a.current_step),'') end,
    'step',case when a.submitted_at is null then nullif(a.current_step,0) end,
    'booked',case when s.call_at > now() then to_char(timezone('America/New_York',s.call_at),'FMDay, FMMonth FMDD "at" FMHH12:MI AM')||' Eastern' end))
    from (select p_lead id) l left join public.prephub_applications a on a.lead_id = l.id left join private.prephub_dpa_journey_state s on s.lead_id = l.id) end;
$$;

-- Day 1 is the day we can first reach them. After 8 PM Eastern that is the next morning.
create function private.first_day(p_ready timestamptz) returns date language sql immutable set search_path to '' as $$ select (timezone('America/New_York', p_ready) + interval '4 hours')::date; $$;
create function private.first_days_covers(p_ready timestamptz) returns boolean language sql immutable set search_path to '' as $$ select private.first_day(p_ready) >= date '2026-12-30'; $$;

-- Everyone it may write to right now, checked again at the moment of sending.
create function private.first_days_people() returns table (lead_id uuid, day integer, texts boolean, emails boolean, state text, submitted_at timestamptz, call_at timestamptz, replied boolean, waiting boolean)
language sql stable security definer set search_path to '' as $$
  select s.lead_id, timezone('America/New_York',now())::date - private.first_day(s.ready_at) + 1, coalesce(s.sms_allowed,false), coalesce(s.email_allowed,false), private.application_status(s.lead_id)->>'state', s.submitted_at, s.call_at,
    exists (select 1 from public.lead_communications m where m.lead_id = s.lead_id and m.direction = 'inbound' and m.channel in ('sms','email') and m.occurred_at >= s.ready_at),
    exists (select 1 from private.welcome_calls c where c.lead_id = s.lead_id and (c.status = 'dialing' or not c.callback_done and c.callback_at > now() - interval '2 hours'))
  from private.prephub_dpa_journey_state s join public.prephub_leads l on l.id = s.lead_id
  where not public.ws_is_test_lead(l.lead_id, l.email, l.assessment) and not private.prephub_report_cohort(l.id) and not coalesce(private.savings_hold(l.assessment), false) and not coalesce(private.under_income(l), false)
    and (private.first_days_covers(s.ready_at) or s.submitted_at > now() - interval '1 day');
$$;

create function public.first_days_claim() returns jsonb language plpgsql security definer set search_path to '' as $$
declare st private.first_days_settings; out jsonb; et time := timezone('America/New_York', now())::time;
begin
  perform pg_advisory_xact_lock(hashtext('first_days')); select * into st from private.first_days_settings where id; if not st.sending or st.on_since is null then return '[]'; end if;
  insert into private.first_days_sends (lead_id, touch, channel)
    -- Finished it: congratulations and the next step. Not if Daisy already texted them the link on the phone.
    select p.lead_id, 'done', 'sms' from private.first_days_people() p where p.submitted_at >= st.on_since and p.submitted_at > now() - interval '1 day' and p.texts and et between '08:00' and '19:59' and not exists (select 1 from private.welcome_calls c where c.lead_id = p.lead_id and c.status = 'dialing')
      and not exists (select 1 from public.lead_communications m where m.lead_id = p.lead_id and m.template_key = 'daisy_booking_link')
    union all
    -- Daisy called and they didn't pick up. The second try gets no text: they had one that morning.
    select distinct on (c.id) c.lead_id, case c.kind when 'first' then 'missed' else 'back:'||c.id end, 'sms' from private.welcome_calls c join private.first_days_people() p on p.lead_id = c.lead_id
      where c.kind in ('first','callback') and c.created_at >= st.on_since and (c.status = 'no_answer' or c.status = 'done' and c.result->>'outcome' = 'voicemail') and c.ended_at > now() - interval '1 hour' and p.texts and p.submitted_at is null and not p.replied and et between '08:00' and '20:15'
    union all
    select p.lead_id, 'day2', case when p.texts then 'sms' else 'email' end from private.first_days_people() p where p.day = 2 and p.submitted_at is null and p.call_at is null and not p.replied and not p.waiting and (p.texts or p.emails) and et between '11:00' and '16:59'
    union all
    select p.lead_id, 'day3', 'email' from private.first_days_people() p where p.day = 3 and p.submitted_at is null and p.call_at is null and not p.replied and not p.waiting and p.emails and et between '10:00' and '16:59'
  on conflict (lead_id, touch) do nothing;
  select coalesce(jsonb_agg(id), '[]') into out from (select id from private.first_days_sends where status = 'claimed' and created_at > now() - interval '2 hours' order by created_at limit 5) q;
  return out;
end $$;

-- One send starts once. Anything that changed since it was planned cancels it.
create function public.first_days_job(p_id uuid) returns jsonb language plpgsql security definer set search_path to '' as $$
declare j private.first_days_sends; p record; l public.prephub_leads; s jsonb;
begin
  update private.first_days_sends set status = 'sending' where id = p_id and status = 'claimed' returning * into j; if j.id is null then return null; end if;
  select * into p from private.first_days_people() q where q.lead_id = j.lead_id; select * into l from public.prephub_leads where id = j.lead_id; s := private.application_status(j.lead_id);
  if p.lead_id is null or j.channel = 'sms' and not p.texts or j.channel = 'email' and not p.emails or j.touch <> 'done' and (p.submitted_at is not null or p.replied) then update private.first_days_sends set status = 'canceled' where id = p_id; return null; end if;
  return jsonb_build_object('id',j.id,'touch',split_part(j.touch,':',1),'channel',j.channel,'lead',l.id,'first',l.first_name,'phone',right(regexp_replace(l.phone,'\D','','g'),10),'email',l.email,'status',s);
end $$;
create function public.first_days_result(p_id uuid, p_status text, p_provider text, p_subject text, p_words text) returns void language plpgsql security definer set search_path to '' as $$
declare j private.first_days_sends;
begin
  update private.first_days_sends set status = p_status, provider_id = p_provider, words = left(p_words,4000), sent_at = case when p_status = 'sent' then now() end where id = p_id and status = 'sending' returning * into j; if j.id is null then return; end if;
  insert into public.lead_communications (lead_id,channel,direction,provider,template_key,subject,summary,status,provider_message_id,metadata,occurred_at)
  values (j.lead_id,j.channel,'outbound',case j.channel when 'sms' then 'twilio' else 'resend' end,'first_days_'||split_part(j.touch,':',1),p_subject,left(p_words,500),p_status,p_provider,'{}',now());
end $$;
create function private.first_days_tick() returns void language plpgsql security definer set search_path to '' as $$
declare ids jsonb := public.first_days_claim();
begin
  if jsonb_array_length(ids) > 0 then perform net.http_post(url := 'https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/first-days', headers := jsonb_build_object('Content-Type','application/json','x-worker-secret',public.prephub_autopilot_secret()), body := jsonb_build_object('ids',ids), timeout_milliseconds := 60000); end if;
end $$;
revoke all on function private.first_day(timestamptz), private.first_days_covers(timestamptz), private.first_days_people(), private.first_days_tick(), public.first_days_claim(), public.first_days_job(uuid), public.first_days_result(uuid,text,text,text,text) from public, anon, authenticated;
grant execute on function public.first_days_claim(), public.first_days_job(uuid), public.first_days_result(uuid,text,text,text,text) to service_role;
select cron.schedule('first-days', '* * * * *', 'select private.first_days_tick()');

-- Nothing back after Day 3: they show in Follow-ups so a person can call.
create function public.manager_first_days() returns jsonb language plpgsql stable security definer set search_path to '' as $$
begin
  if not private.is_manager() then raise exception 'Manager access required' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id',p.lead_id,'why',private.welcome_call_why(p.lead_id)) order by p.day) from private.first_days_people() p
    where (p.day between 4 and 17 or p.day = 3 and timezone('America/New_York',now())::time >= '17:00') and p.submitted_at is null and p.call_at is null and not p.replied and not p.waiting), '[]');
end $$;
revoke all on function public.manager_first_days() from public, anon; grant execute on function public.manager_first_days() to authenticated;
