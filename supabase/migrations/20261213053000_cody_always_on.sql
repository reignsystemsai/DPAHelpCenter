-- Cody always on: every call checks the 45-second Dot sweep; every 10 minutes Cody
-- grades the last 10 minutes of ManyChat conversations (same scoring as his hourly audit).
create or replace function private.cody_dot_audit_window(p_end timestamptz)
returns text language plpgsql set search_path = '' as $fn$
declare
  start_at timestamptz := p_end - interval '10 minutes';
  window_key text := 'cody-dot-10m-' || to_char(p_end at time zone 'UTC','YYYYMMDDHH24MI');
  conversations integer; inbound_count integer; accepted_count integer; overdue_count integer;
  unknown_delivery_count integer; duplicate_count integer; service_alert_count integer; quality_count integer;
  score integer; line text; ticket uuid; improvement text; fixes text;
begin
  if exists (select 1 from private.cody_dot_audit_hours where hour_ending = p_end) then
    return (select report from private.cody_dot_audit_hours where hour_ending = p_end);
  end if;
  with active as (
    select contact_id, history, fields, handoff, last_inbound_at from public.prephub_dot_ig_agent_thread
    where last_inbound_at >= start_at or last_dm_at >= start_at
      or (last_inbound_at > p_end - interval '24 hours' and (fields#>'{v3,claim}' is not null
        or jsonb_array_length(coalesce(fields#>'{v3,pending}', '[]'::jsonb)) > 0))
  ), events as (
    select a.contact_id, e.item, e.ord,
      case when (e.item->>'at') ~ '^[0-9]{1,15}$' then to_timestamp((e.item->>'at')::numeric / 1000) end as at
    from active a cross join lateral jsonb_array_elements(a.history) with ordinality as e(item,ord)
  ), window_events as (select * from events where at >= start_at and at < p_end)
  select
    (select count(distinct contact_id) from window_events),
    (select count(*) from window_events where item->>'role'='user'),
    (select count(*) from window_events where item->>'role'='assistant' and item->>'delivery'='accepted'),
    (select count(*) from active a cross join lateral jsonb_array_elements_text(coalesce(a.fields#>'{v3,pending}','[]'::jsonb)) as pending(key)
      join events e on e.contact_id=a.contact_id and e.item->>'key'=pending.key
      where not a.handoff and e.at >= p_end - interval '24 hours' and e.at < p_end - interval '2 minutes'
        and a.fields#>>'{v3,claim,key}' is null),
    (select count(*) from active where fields#>>'{v3,claim,key}' is not null and case
      when (fields#>>'{v3,claim,at}') ~ '^[0-9]{1,15}$'
        then to_timestamp((fields#>>'{v3,claim,at}')::numeric / 1000) < p_end - interval '2 minutes' else true end),
    (select count(*) from (select contact_id, item->>'key' from window_events
      where item->>'role'='assistant' and item->>'delivery'='accepted' and item->>'key' is not null
      group by contact_id,item->>'key' having count(*)>1) duplicates),
    (select count(*) from window_events where item->>'role'='assistant' and item->>'delivery'='accepted' and item ? 'proposal' and (
      jsonb_array_length(coalesce(item#>'{proposal,bubbles}','[]'::jsonb)) not between 1 and 2
      or item->>'content' ~* '(https?://|www[.]|test message|debug log)'
      or (item#>>'{proposal,step}' = '10' and (item->>'content' like '%?%' or jsonb_array_length(coalesce(item#>'{proposal,cards}','[]'::jsonb)) > 0))
      or (item#>'{proposal,cards}' ? 'assessment' and (item#>>'{proposal,step}' is distinct from '5' or item#>>'{proposal,end}' is distinct from 'task'))
      or (item#>'{proposal,cards}' ? 'live' and (item#>>'{proposal,step}' is distinct from '9' or item->>'content' not ilike '%7 PM ET%'))))
  into conversations,inbound_count,accepted_count,overdue_count,unknown_delivery_count,duplicate_count,quality_count;
  select count(*) into service_alert_count from public.doug_business_alerts
  where source='Dot' and created_at>=start_at and created_at<p_end and kind in ('failed','blocked');
  score := greatest(1,10-least(9, least(overdue_count,4)*2 + least(unknown_delivery_count,2)*3
    + least(duplicate_count,2)*3 + least(quality_count,3) + least(service_alert_count,3)));
  improvement := case
    when unknown_delivery_count>0 then 'Reconcile unknown deliveries in ManyChat before retrying.'
    when duplicate_count>0 then 'Trace duplicate delivery keys and verify the send guard.'
    when overdue_count>0 then 'Verify the 45-second sweep clears overdue replies.'
    when quality_count>0 then 'Review replies flagged for card, funnel, or formatting issues.'
    when service_alert_count>0 then 'Review Dot failure receipts and confirm recovery.'
    when inbound_count=0 then 'No inbound messages in these 10 minutes.'
    else 'Review card and funnel quality in the next sample.' end;
  select string_agg(summary,' / ' order by fixed_at) into fixes from private.cody_dot_release_fixes
  where fixed_at>=start_at and fixed_at<p_end;
  line := format('%s/10 (last 10 min). %s conversations, %s inbound, %s accepted. Issues: %s overdue, %s unknown, %s duplicates, %s quality flags, %s alerts. Fixes: %s.',
    score,conversations,inbound_count,accepted_count,overdue_count,unknown_delivery_count,duplicate_count,
    quality_count,service_alert_count,coalesce(fixes,'none verified'));
  insert into private.cody_dot_audit_hours (hour_ending,conversations,inbound_count,accepted_count,overdue_count,
    unknown_delivery_count,duplicate_count,service_alert_count,score,report,quality_count)
  values (p_end,conversations,inbound_count,accepted_count,overdue_count,unknown_delivery_count,duplicate_count,
    service_alert_count,score,line||' Improve: '||improvement,quality_count)
  on conflict(hour_ending) do nothing;
  if not found then return (select a.report from private.cody_dot_audit_hours a where a.hour_ending=p_end); end if;
  insert into private.doug_worker_tickets(source,source_event,lane,request,state,progress,route_category,assigned_agent)
  values('lifestyle',window_key,'nova','Cody 10-minute ManyChat report','completed',line,'instagram','cody')
  on conflict(source,source_event) do update set progress=excluded.progress returning id into ticket;
  insert into private.doug_agent_dialogue(ticket_id,message_id,agent_id,sent_at,reply,replied_at)
  values(ticket,gen_random_uuid(),'cody',now(),line||' Improve: '||improvement,now())
  on conflict(ticket_id) do update set reply=excluded.reply,replied_at=excluded.replied_at;
  update private.doug_agent_reports set
    status=case when overdue_count+unknown_delivery_count+duplicate_count+quality_count>0 then 'working' else 'idle' end,
    task=case when overdue_count+unknown_delivery_count+duplicate_count+quality_count>0 then improvement else 'Monitoring ManyChat' end,
    estimated_finish_at=null,last_report=line,reported_at=now()
  where agent_id='cody';
  return line;
end;
$fn$;
revoke all on function private.cody_dot_audit_window(timestamptz) from public, anon, authenticated, service_role;

-- Sweep watch: has the 45-second Dot inbox sweep succeeded in the last 3 minutes?
create or replace function private.cody_sweep_health()
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare last_ok timestamptz; last_fail timestamptz; fails integer; stalled boolean; key text;
begin
  select max(d.end_time) filter (where d.status='succeeded'), max(d.end_time) filter (where d.status='failed'),
         count(*) filter (where d.status='failed' and d.start_time > now() - interval '10 minutes')
  into last_ok, last_fail, fails
  from cron.job_run_details d join cron.job j on j.jobid=d.jobid
  where j.jobname='prephub-dot-pilot-inbox-sweep' and d.start_time > now() - interval '1 hour';
  stalled := last_ok is null or last_ok < now() - interval '3 minutes';
  if stalled then
    key := 'cody-sweep-stalled-' || to_char(now() at time zone 'UTC','YYYYMMDDHH24') || lpad((extract(minute from now())::int/10)::text,1,'0');
    insert into public.doug_business_alerts(event_key,kind,source,summary,next_step,sms_status)
    values(key,'failed','Cody','The 45-second ManyChat sweep has not succeeded since '
      || coalesce(to_char(last_ok at time zone 'America/New_York','HH12:MI AM'),'over an hour ago') || '.',
      'Check the dot-release sweep function and cron job.','logged')
    on conflict(event_key) do nothing;
  end if;
  return jsonb_build_object('sweep_ok', not stalled, 'last_success', last_ok, 'failures_10m', fails);
end;
$fn$;
revoke all on function private.cody_sweep_health() from public, anon, authenticated, service_role;

-- Cody's Render entry point (same name, so no edge-function change): sweep check every call,
-- 10-minute audit once per window.
create or replace function public.doug_render_cody_hourly(p_key text)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare
  window_end timestamptz := date_trunc('hour', statement_timestamp())
    + (floor(extract(minute from statement_timestamp()) / 10) * interval '10 minutes');
  sweep jsonb; report text; ticket_id uuid; audit_score integer;
begin
  if not private.doug_render_agent_key_ok(p_key) then return null; end if;
  if not exists (select 1 from private.doug_agent_skill_sheets where agent_id='cody') then
    return jsonb_build_object('status','blocked');
  end if;
  sweep := private.cody_sweep_health();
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

-- Cody on Render owns the audit now; retire the duplicate hourly database job.
select cron.unschedule('cody-dot-hourly-audit') where exists (select 1 from cron.job where jobname='cody-dot-hourly-audit');
notify pgrst, 'reload schema';
