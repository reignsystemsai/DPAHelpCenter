-- Stop re-reading the whole job log (cron.job_run_details). Three jobs scanning it made up 98% of disk reads
-- and ran the project out of its Disk IO budget. The log has no index on jobid or start_time, so every lookup
-- must stay inside a recent runid range. Applied live on Dec 30, 2026; this keeps the repo in step and is safe to rerun.

-- Crash Watch: same checks, recent history only.
CREATE OR REPLACE FUNCTION private.crash_watch_found()
 RETURNS TABLE(problem text, summary text, next_step text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare n integer; t timestamptz; who text; ask text := 'Open Claude and say: fix the crash.';
begin
  -- Texts
  select count(*), min(q.attempted_at) into n, t from private.prephub_sms_queue q
    where q.status='working' and q.attempted_at < now()-interval '10 minutes';
  if n > 0 then return query select 'texts_stuck', n||' client text'||case when n=1 then ' is' else 's are' end||' stuck and did not go out. It started at '||to_char(t at time zone 'America/New_York','FMHH12:MI AM')||'.', ask; end if;
  select count(*) into n from private.prephub_sms_queue q
    where q.status='queued' and q.detail like 'Trying again:%' and q.due_at > now()-interval '1 hour'
      or q.status='uncertain' and coalesce(q.attempted_at,q.due_at) > now()-interval '1 hour';
  if n > 0 then return query select 'texts_failing', n||' client text'||case when n=1 then '' else 's' end||' crashed while sending. The rest are still going out.', ask; end if;
  select count(*) into n from private.prephub_sms_queue q
    where q.status='failed' and q.attempted_at > now()-interval '1 hour';
  if n >= 3 then return query select 'texts_refused', n||' client texts were refused by the phone company in the last hour.', ask; end if;
  select count(*) into n from private.prephub_sms_queue q
    where q.status='queued' and not q.is_test and q.due_at < now()-interval '30 minutes' and q.expires_at > now()
      and not exists(select from private.prephub_sms_threads h where h.lead_id=q.lead_id and h.pending_since is not null)
      and exists(select from private.prephub_sms_release where activated_at is not null);
  if n > 0 then return query select 'texts_not_running', 'Texts have stopped going out. '||n||' '||case when n=1 then 'is' else 'are' end||' waiting.', ask; end if;

  select count(*) into n from private.tax_help_texts x where x.who='partner'
    and (x.status in ('failed','uncertain') and x.updated_at > now()-interval '2 hours' or x.status='queued' and x.created_at < now()-interval '14 hours');
  if n > 0 then return query select 'tax_referral', n||' tax referral'||case when n=1 then '' else 's' end||' did not reach your tax professional.', 'See who in the Manager, Taxes, Asked for help filing.'; end if;

  -- Nurture emails
  if exists(select from public.prephub_autopilot_settings s where s.id and s.enabled and not s.paused and s.last_heartbeat_at < now()-interval '75 minutes') then
    return query select 'emails_not_running', 'Nurture emails have stopped. The sender has not run in over an hour.', ask;
  end if;
  select count(*) into n from public.prephub_autopilot_jobs j
    where j.status='working' and j.updated_at < now()-interval '30 minutes' or j.status='needs_review' and j.updated_at > now()-interval '2 hours';
  if n > 0 then return query select 'emails_stuck', n||' nurture email'||case when n=1 then ' or call is' else 's or calls are' end||' stuck and did not go out.', ask; end if;

  -- PREPHUB Live
  select count(*) into n from private.prephub_live_deliveries d
    where d.status in ('failed','uncertain') and d.created_at > now()-interval '2 hours' or d.status='sending' and d.created_at < now()-interval '15 minutes';
  if n > 0 then return query select 'event_stuck', n||' PREPHUB Live message'||case when n=1 then '' else 's' end||' did not go out.', ask; end if;

  -- Jobs that will not start: many at once, or one that is still down after its next turn.
  select count(*) into n from cron.job_run_details d where d.runid > (select max(r.runid)-5000 from cron.job_run_details r) and d.status='failed' and d.start_time > now()-interval '15 minutes';
  select string_agg(x.jobname, ', ') into who from (
    select j.jobname from cron.job j cross join lateral (
      select d.status, d.start_time from cron.job_run_details d where d.runid > (select max(r.runid)-60000 from cron.job_run_details r) and d.jobid=j.jobid and d.start_time > now()-interval '26 hours'
      order by d.runid desc limit 1) l
    where j.active and l.status='failed' and l.start_time < now()-interval '35 minutes' order by 1 limit 3) x;
  if n >= 6 or who is not null then
    return query select 'jobs_not_starting', left(case when n >= 6 then n||' automatic jobs failed to start in the last 15 minutes.' else 'An automatic job failed and has not run since: '||who||'.' end,240), ask;
  end if;

  -- Anything the database started that answered with a crash.
  select min(r.created) into t from net._http_response r where r.status_code=500 and r.created > now()-interval '10 minutes';
  select count(*) into n from net._http_response r where r.status_code between 501 and 599 and r.created > now()-interval '10 minutes';
  if t is not null or n >= 3 then
    return query select 'job_crashed', 'An automatic job crashed at '||to_char(coalesce(t,now()) at time zone 'America/New_York','FMHH12:MI AM')||'.', ask;
  end if;

  -- Website and phone lines: two misses in a row.
  return query select p.target, p.label||' is not answering.', ask from private.crash_pings p where p.misses >= 2;
end $function$;

-- PREPHUB half-hour report: no longer built. The lead steps and audit it used to run stay on the same schedule.
CREATE OR REPLACE FUNCTION public.prephub_audit_tick()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    perform public.prephub_audit_enqueue_steps();
    perform public.prephub_engagement_first_touch();
    perform public.prephub_run_audit('light');
  end if;
  perform net.http_post(url:='https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/prephub-self-audit',
    headers:=jsonb_build_object('Content-Type','application/json','x-worker-secret',public.prephub_autopilot_secret()),
    body:='{}'::jsonb,timeout_milliseconds:=55000)
    where exists(select from public.prephub_audit_outbox where status='pending' and available_at<=now());
end;
$function$;

-- Agent status screen: recent history only, and it now updates when a job moves instead of every five minutes.
do $do$
declare old text := pg_get_viewdef('private.doug_live_agents'::regclass); new text; opts text;
begin
  if old not like '%max(r.runid)%' then
    new := replace(old, 'WHERE (job_run_details.jobid = c.jobid)',
      'WHERE ((c.jobid IS NOT NULL) AND (job_run_details.jobid = c.jobid) AND (job_run_details.runid > (SELECT (max(r.runid) - 100000) FROM cron.job_run_details r)))');
    if new = old then raise exception 'doug_live_agents no longer matches the expected definition'; end if;
    select array_to_string(reloptions, ', ') into opts from pg_class where oid='private.doug_live_agents'::regclass;
    execute 'create or replace view private.doug_live_agents ' || case when opts is null then '' else 'with ('||opts||') ' end || 'as ' || new;
  end if;
  perform cron.alter_job(job_id := jobid, active := false) from cron.job where jobname='lifestyle-agents-status-snapshot';
end $do$;
