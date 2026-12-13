-- Cody owns the 45-second Dot inbox sweep: his Render worker fires it and checks each result.
-- The secret never leaves Supabase. The old cron becomes a fallback that only fires if Cody goes quiet.
create table if not exists private.cody_sweep_state (
  singleton boolean primary key default true check (singleton),
  last_request_id bigint,
  last_fired_at timestamptz,
  last_ok_at timestamptz,
  last_status integer
);
insert into private.cody_sweep_state(singleton) values (true) on conflict do nothing;
revoke all on table private.cody_sweep_state from public, anon, authenticated, service_role;

create or replace function private.cody_fire_sweep(p_source text)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare st private.cody_sweep_state; code integer; rid bigint;
begin
  select * into st from private.cody_sweep_state where singleton for update;
  if st.last_request_id is not null then
    select r.status_code into code from net._http_response r where r.id = st.last_request_id;
    if code between 200 and 299 then
      update private.cody_sweep_state set last_ok_at = coalesce(st.last_fired_at, now()), last_status = code where singleton;
    elsif code is not null then
      update private.cody_sweep_state set last_status = code where singleton;
    end if;
  end if;
  if p_source = 'fallback' and st.last_fired_at > now() - interval '90 seconds' then
    return jsonb_build_object('fired', false);
  end if;
  if st.last_fired_at > now() - interval '40 seconds' then
    return jsonb_build_object('fired', false, 'last_status', code);
  end if;
  select net.http_post(
    url := 'https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/dot-release/sweep',
    headers := jsonb_build_object('Content-Type','application/json','x-worker-secret',s.decrypted_secret),
    body := '{"mode":"sweep"}'::jsonb, timeout_milliseconds := 25000)
  into rid from vault.decrypted_secrets s where s.name = 'dot_ig_worker_secret' limit 1;
  update private.cody_sweep_state set last_request_id = rid, last_fired_at = now() where singleton;
  return jsonb_build_object('fired', rid is not null, 'by', p_source, 'previous_status', code);
end;
$fn$;
revoke all on function private.cody_fire_sweep(text) from public, anon, authenticated, service_role;

create or replace function private.cody_sweep_health()
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare st private.cody_sweep_state; stalled boolean; key text;
begin
  select * into st from private.cody_sweep_state where singleton;
  stalled := st.last_ok_at is null or st.last_ok_at < now() - interval '3 minutes';
  if stalled and st.last_fired_at is not null and st.last_fired_at < now() - interval '1 minute' or
     (stalled and st.last_status is not null and st.last_status not between 200 and 299) then
    key := 'cody-sweep-stalled-' || to_char(now() at time zone 'UTC','YYYYMMDDHH24') || (extract(minute from now())::int/10)::text;
    insert into public.doug_business_alerts(event_key,kind,source,summary,next_step,sms_status)
    values(key,'failed','Cody','The 45-second ManyChat sweep has not succeeded since '
      || coalesce(to_char(st.last_ok_at at time zone 'America/New_York','HH12:MI AM'),'it started') || ' (last status '
      || coalesce(st.last_status::text,'none') || ').', 'Check the dot-release sweep function.','logged')
    on conflict(event_key) do nothing;
  end if;
  return jsonb_build_object('sweep_ok', not stalled, 'last_success', st.last_ok_at, 'last_status', st.last_status);
end;
$fn$;
revoke all on function private.cody_sweep_health() from public, anon, authenticated, service_role;

create or replace function public.doug_render_cody_hourly(p_key text)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare
  window_end timestamptz := date_trunc('hour', statement_timestamp())
    + (floor(extract(minute from statement_timestamp()) / 10) * interval '10 minutes');
  fired jsonb; sweep jsonb; report text; ticket_id uuid; audit_score integer;
begin
  if not private.doug_render_agent_key_ok(p_key) then return null; end if;
  if not exists (select 1 from private.doug_agent_skill_sheets where agent_id='cody') then
    return jsonb_build_object('status','blocked');
  end if;
  fired := private.cody_fire_sweep('cody');
  sweep := private.cody_sweep_health() || jsonb_build_object('fired', fired);
  report := private.cody_dot_audit_window(window_end);
  select a.score into audit_score from private.cody_dot_audit_hours a where a.hour_ending=window_end;
  select t.id into ticket_id from private.doug_worker_tickets t
  where t.source='lifestyle' and t.source_event='cody-dot-10m-' || to_char(window_end at time zone 'UTC','YYYYMMDDHH24MI')
    and t.assigned_agent='cody';
  if audit_score is null then return jsonb_build_object('status','blocked','sweep',sweep); end if;
  return jsonb_build_object('status','completed','ticket_id',ticket_id,'window_ending',window_end,
    'score',audit_score,'report',report,'sweep',sweep);
end;
$fn$;
revoke all on function public.doug_render_cody_hourly(text) from public, anon, authenticated;
grant execute on function public.doug_render_cody_hourly(text) to service_role;

-- The Supabase schedule becomes Cody's backup: it only fires when Cody hasn't swept for 90 seconds.
select cron.unschedule('prephub-dot-pilot-inbox-sweep') where exists (select 1 from cron.job where jobname='prephub-dot-pilot-inbox-sweep');
select cron.schedule('cody-sweep-fallback', '45 seconds', $c$select private.cody_fire_sweep('fallback');$c$);
notify pgrst, 'reload schema';
