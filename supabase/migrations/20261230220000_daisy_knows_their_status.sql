-- Daisy sees where someone's application is, so she never asks. She calls with the next step for not started, started and completed.
alter table public.prephub_applications add column if not exists current_step smallint;

create function private.application_page(p_step integer) returns text language sql immutable set search_path to '' as $$
  select (array['','borrower information','co-borrower','address history','job and income','savings and debts','real estate','loan and property','yes or no questions','military service','demographic','final'])[p_step + 1];
$$;
create function private.application_status(p_lead uuid) returns jsonb language sql stable security definer set search_path to '' as $$
  select case when p_lead is null then '{"state":"new"}'::jsonb else (select jsonb_strip_nulls(jsonb_build_object(
    'state',case when a.submitted_at is not null then 'submitted' when a.lead_id is not null or s.application_opened_at is not null then 'opened' else 'new' end,
    'page',case when a.submitted_at is null then nullif(private.application_page(a.current_step),'') end,
    'booked',case when s.call_at > now() then to_char(timezone('America/New_York',s.call_at),'FMDay, FMMonth FMDD "at" FMHH12:MI AM')||' Eastern' end))
    from (select p_lead id) l left join public.prephub_applications a on a.lead_id = l.id left join private.prephub_dpa_journey_state s on s.lead_id = l.id) end;
$$;
create function public.welcome_call_status(p_id uuid) returns jsonb language sql stable security definer set search_path to '' as $$ select coalesce(case when c.result ? 'owner_test' then c.result->'status' end, private.application_status(c.lead_id)) from private.welcome_calls c where c.id = p_id; $$; -- a practice call can play any status
create function private.welcome_call_why(p_lead uuid) returns text language sql stable security definer set search_path to '' as $$
  select case s->>'state' when 'submitted' then 'Application finished, give the next step' when 'opened' then 'Finish the application'||coalesce(', stopped at '||(s->>'page'),'') else 'Get the application started' end from (select private.application_status(p_lead) s) q;
$$;
-- The number a text may go to during this call, or nothing.
create function public.welcome_text_to(p_id uuid) returns jsonb language sql stable security definer set search_path to '' as $$
  select jsonb_build_object('phone',c.phone,'first',c.first_name,'lead',c.lead_id) from private.welcome_calls c where c.id = p_id and coalesce(c.result->>'scene','') = '' and not public.ws_sms_stopped(c.phone)
    and not exists (select 1 from public.prephub_phone_suppressions s where s.phone = '+1'||c.phone)
    and exists (select 1 from (select p.agreed, p.phone from public.dpa_permissions p where p.lead_id = c.lead_id and p.channel = 'text' order by p.agreed_at desc limit 1) k where k.agreed and k.phone = c.phone);
$$;
revoke all on function private.application_page(integer), private.application_status(uuid), private.welcome_call_why(uuid), public.welcome_call_status(uuid), public.welcome_text_to(uuid) from public, anon, authenticated;
grant execute on function public.welcome_call_status(uuid), public.welcome_text_to(uuid) to service_role;

-- Finishing the application no longer blocks a call: a promised call back is kept, and it carries the next step.
create or replace function private.welcome_call_ok(p_lead uuid) returns boolean language sql stable security definer set search_path to '' as $$
  select private.event_call_ok(p_lead, 'out')
    and exists (select 1 from private.prephub_dpa_journey_state s where s.lead_id = p_lead)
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
        -- Already in the application: give them ten quiet minutes, then call to see if they finished. If they finished, she congratulates them and gives the next step.
        and not exists (select 1 from private.prephub_dpa_journey_state s where s.lead_id = l.id and s.submitted_at is null and s.application_opened_at > now() - interval '10 minutes')
        -- Finished and already booked with a specialist: nothing left to call about.
        and not exists (select 1 from private.prephub_dpa_journey_state s where s.lead_id = l.id and s.call_at is not null)
        and not exists (select 1 from private.welcome_calls c where c.lead_id = l.id or c.phone = right(regexp_replace(l.phone,'\D','','g'),10) and c.lead_id is not null)
    union all
    -- Nobody answered: one more try the next day.
    select f.lead_id, 'retry', 3, f.created_at from private.welcome_calls f
      where f.kind = 'first' and (f.status = 'no_answer' or f.result->>'outcome' = 'voicemail') and timezone('America/New_York', f.created_at)::date = today - 1
        and timezone('America/New_York', now())::time >= st.retry_at and f.callback_at is null
        and not exists (select 1 from private.prephub_dpa_journey_state s where s.lead_id = f.lead_id and s.call_at is not null)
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

create or replace function public.manager_daisy_calendar() returns jsonb language plpgsql stable security definer set search_path to '' as $$
begin
  if not private.is_manager() then raise exception 'Manager access required' using errcode = '42501'; end if;
  return jsonb_build_object(
    'on', (select calls_on from private.welcome_call_settings where id),
    'next', coalesce((select jsonb_agg(q order by q.at) from (
      select c.lead_id id, c.first_name name, c.phone, c.callback_at at, 'callback' kind, c.result ? 'owner_test' test, private.welcome_call_why(c.lead_id) why, (select string_agg(x,' ') from jsonb_array_elements_text(coalesce(c.result->'notes','[]')) x) note, c.result->>'callback_text' text from private.welcome_calls c where c.callback_at > now() - interval '2 hours' and not c.callback_done and coalesce(c.result->>'scene','') = ''
      union all
      select f.lead_id, f.first_name, f.phone, (timezone('America/New_York',f.created_at)::date + 1 + s.retry_at) at time zone 'America/New_York', 'retry', false, 'No answer the first time', null, null from private.welcome_calls f cross join private.welcome_call_settings s
        where s.id and f.lead_id is not null and f.kind = 'first' and (f.status = 'no_answer' or f.result->>'outcome' = 'voicemail') and f.callback_at is null
          and (timezone('America/New_York',f.created_at)::date + 1 + s.retry_at) at time zone 'America/New_York' > now() - interval '2 hours' and not exists (select 1 from private.welcome_calls c where c.lead_id = f.lead_id and c.id <> f.id)) q), '[]'),
    'done', coalesce((select jsonb_agg(jsonb_build_object('id',c.lead_id,'name',c.first_name,'phone',c.phone,'at',c.created_at,'kind',c.kind,'test',c.result ? 'owner_test','how',case when c.status = 'dialing' then 'on the phone now' when c.status = 'no_answer' then 'no answer' when c.status = 'failed' then 'didn’t go through' else coalesce(c.result->>'outcome','talked') end,'back',c.callback_at,'note',(select string_agg(x,' ') from jsonb_array_elements_text(coalesce(c.result->'notes','[]')) x),'why',case c.kind when 'first' then 'New at 100% ready' when 'retry' then 'No answer the first time' else 'The time they picked' end) order by c.created_at desc)
      from private.welcome_calls c where c.created_at > now() - interval '90 days' and coalesce(c.result->>'scene','') = ''), '[]'));
end $$;
