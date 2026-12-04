create or replace function public.prephub_audit_tick()
returns void language plpgsql security definer set search_path='' as $$
declare
  eastern timestamp:=now() at time zone 'America/New_York';
  hour integer:=extract(hour from eastern)::int;
  minute integer:=extract(minute from eastern)::int;
  slot timestamptz:=(date_trunc('hour',eastern)+make_interval(mins=>case when minute>=30 then 30 else 0 end))
    at time zone 'America/New_York';
begin
  if minute=0 and hour=7 then perform public.prephub_run_audit('full'); end if;
  if minute=0 and hour=8 and extract(isodow from eastern)=1 then perform public.prephub_audit_learn(); end if;
  if slot>='2026-12-04 16:30:00 America/New_York'::timestamptz
    and (hour between 8 and 19 or (hour=20 and minute<30)) then
    perform public.prephub_half_hour_report(slot);
  end if;
  perform net.http_post(url:='https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/prephub-self-audit',
    headers:=jsonb_build_object('Content-Type','application/json','x-worker-secret',public.prephub_autopilot_secret()),
    body:='{}'::jsonb,timeout_milliseconds:=55000)
    where exists(select from public.prephub_audit_outbox where status='pending' and available_at<=now());
end;
$$;
