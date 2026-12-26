-- Crash Watch: every five minutes, look for anything that stopped sending, and text Doug.
-- It runs in the database and uses the owner alert line, so it still works when the text or email sender is the thing that crashed.
create table private.crash_alerts (
  problem text primary key check (problem ~ '^[a-z_]{3,40}$'),
  summary text not null, next_step text not null,
  opened_at timestamptz not null default now(), last_seen_at timestamptz not null default now(),
  cleared_at timestamptz, texted_at timestamptz, event_key text
);
create table private.crash_pings (
  target text primary key, url text not null, label text not null, request_id bigint, misses integer not null default 0, checked_at timestamptz
);
insert into private.crash_pings(target,url,label) values
  ('site_down','https://www.dpahelpcenter.com/','The DPA Help Center website'),
  ('prephub_down','https://www.dpahelpcenter.com/prephub/','PREPHUB'),
  ('daisy_calls_down','https://helux-ai-workforce.onrender.com/health','Daisy''s outgoing phone line'),
  ('daisy_answers_down','https://helux-ai-inbound-calls.onrender.com/health','Daisy''s incoming phone line');
alter table private.crash_alerts enable row level security;
alter table private.crash_pings enable row level security;
revoke all on private.crash_alerts, private.crash_pings from public, anon, authenticated;

create function private.crash_watch_found()
returns table(problem text, summary text, next_step text)
language plpgsql stable security definer set search_path to '' as $$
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
  select count(*) into n from cron.job_run_details d where d.status='failed' and d.start_time > now()-interval '15 minutes';
  select string_agg(x.jobname, ', ') into who from (
    select j.jobname from cron.job j cross join lateral (
      select d.status, d.start_time from cron.job_run_details d where d.jobid=j.jobid and d.start_time > now()-interval '26 hours'
      order by d.start_time desc limit 1) l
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
end $$;

create function private.crash_watch_tick() returns void
language plpgsql security definer set search_path to '' as $$
declare p record; a record; code integer; secret text; local_hour integer := extract(hour from now() at time zone 'America/New_York');
begin
  if not pg_try_advisory_xact_lock(59212612) then return; end if;
  for p in select * from private.crash_pings loop
    if p.request_id is not null then
      select r.status_code into code from net._http_response r where r.id=p.request_id;
      update private.crash_pings set misses=case when code between 200 and 499 then 0 else misses+1 end, checked_at=now() where target=p.target;
    end if;
    update private.crash_pings set request_id=net.http_get(url:=p.url, timeout_milliseconds:=20000) where target=p.target;
  end loop;

  insert into private.crash_alerts as c(problem,summary,next_step)
    select f.problem,f.summary,f.next_step from private.crash_watch_found() f
  on conflict (problem) do update set summary=excluded.summary, next_step=excluded.next_step, last_seen_at=now(),
    opened_at=case when c.cleared_at is null then c.opened_at else now() end, cleared_at=null;
  update private.crash_alerts set cleared_at=now() where cleared_at is null and last_seen_at < now()-interval '15 minutes';

  -- One text when it starts, and once a day while it is still broken. Overnight ones wait for 7 AM.
  if local_hour < 7 or local_hour >= 23 then return; end if;
  select decrypted_secret into secret from vault.decrypted_secrets where name='doug_business_alerts_ingest_key';
  for a in select c.* from private.crash_alerts c where c.cleared_at is null
      and (c.texted_at is null or c.texted_at < now()-interval '24 hours' or c.opened_at > c.texted_at and c.texted_at < now()-interval '6 hours'
        or c.event_key is not null and c.texted_at < now()-interval '4 minutes' and not exists(select from public.doug_business_alerts b where b.event_key=c.event_key))
      and (c.problem <> 'job_crashed' or not exists(select from private.crash_alerts o where o.cleared_at is null and o.problem <> 'job_crashed')) loop
    update private.crash_alerts set texted_at=now(), event_key='crash:'||a.problem||':'||to_char(now() at time zone 'America/New_York','YYYYMMDDHH24MI')
      where problem=a.problem returning event_key into a.event_key;
    perform net.http_post(url:='https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/doug-business-alerts',
      headers:=jsonb_build_object('Content-Type','application/json','x-business-alerts-key',secret),
      body:=jsonb_build_object('event_key',a.event_key,'kind','failed','source','Crash Watch','urgency','critical','summary',a.summary,'next_step',a.next_step),
      timeout_milliseconds:=25000);
  end loop;
end $$;
revoke all on function private.crash_watch_found(), private.crash_watch_tick() from public, anon, authenticated;
select cron.schedule('crash-watch','3-59/5 * * * *','select private.crash_watch_tick()');
