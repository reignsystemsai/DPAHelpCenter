-- Opening the application no longer cancels Daisy's welcome call.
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
        -- Already in the application: give them ten quiet minutes, then call to see if they finished. Only submitting it cancels the call.
        and not exists (select 1 from private.prephub_dpa_journey_state s where s.lead_id = l.id and s.application_opened_at > now() - interval '10 minutes')
        and not exists (select 1 from private.welcome_calls c where c.lead_id = l.id or c.phone = right(regexp_replace(l.phone,'\D','','g'),10) and c.lead_id is not null)
    union all
    -- Nobody answered: one more try the next day.
    select f.lead_id, 'retry', 3, f.created_at from private.welcome_calls f
      where f.kind = 'first' and (f.status = 'no_answer' or f.result->>'outcome' = 'voicemail') and timezone('America/New_York', f.created_at)::date = today - 1
        and timezone('America/New_York', now())::time >= st.retry_at and f.callback_at is null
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

create function public.welcome_call_opened(p_id uuid) returns boolean language sql stable security definer set search_path to '' as $$
  select exists (select 1 from private.welcome_calls c join private.prephub_dpa_journey_state s on s.lead_id = c.lead_id where c.id = p_id and s.application_opened_at is not null and s.submitted_at is null);
$$;
revoke all on function public.welcome_call_opened(uuid), public.welcome_calls_claim() from public, anon, authenticated;
grant execute on function public.welcome_call_opened(uuid), public.welcome_calls_claim() to service_role;
