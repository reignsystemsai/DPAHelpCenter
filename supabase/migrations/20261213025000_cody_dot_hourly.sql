begin;

create table if not exists private.cody_dot_audit_hours (
  hour_ending timestamptz primary key,
  conversations integer not null,
  inbound_count integer not null,
  accepted_count integer not null,
  overdue_count integer not null,
  unknown_delivery_count integer not null,
  duplicate_count integer not null,
  service_alert_count integer not null,
  score integer not null check (score between 1 and 10),
  report text not null,
  recorded_at timestamptz not null default now()
);
alter table private.cody_dot_audit_hours add column if not exists quality_count integer not null default 0;
alter table private.cody_dot_audit_hours enable row level security;
revoke all on private.cody_dot_audit_hours from public, anon, authenticated;
create table if not exists private.cody_dot_release_fixes (
  fix_key text primary key, fixed_at timestamptz not null default now(), summary text not null
);
alter table private.cody_dot_release_fixes enable row level security;
revoke all on private.cody_dot_release_fixes from public, anon, authenticated;

create or replace function private.cody_dot_audit_hour(p_end timestamptz)
returns text
language plpgsql
set search_path = ''
as $audit$
declare
  start_at timestamptz := p_end - interval '1 hour';
  hour_key text := 'cody-dot-hour-' || to_char(p_end at time zone 'UTC','YYYYMMDDHH24');
  conversations integer;
  inbound_count integer;
  accepted_count integer;
  overdue_count integer;
  unknown_delivery_count integer;
  duplicate_count integer;
  service_alert_count integer;
  quality_count integer;
  score integer;
  line text;
  ticket uuid;
  improvement text;
  fixes text;
begin
  with active as (
    select contact_id, history, fields, handoff, last_inbound_at
    from public.prephub_dot_ig_agent_thread
    where last_inbound_at >= start_at or last_dm_at >= start_at
       or (last_inbound_at > p_end - interval '24 hours'
         and (fields#>'{v3,claim}' is not null or jsonb_array_length(coalesce(fields#>'{v3,pending}', '[]'::jsonb)) > 0))
  ), events as (
    select a.contact_id, e.item, e.ord,
      case when (e.item->>'at') ~ '^[0-9]{1,15}$'
        then to_timestamp((e.item->>'at')::numeric / 1000) end as at
    from active a cross join lateral jsonb_array_elements(a.history) with ordinality as e(item,ord)
  ), hour_events as (
    select * from events where at >= start_at and at < p_end
  )
  select (select count(distinct contact_id) from hour_events),
    (select count(*) from hour_events where item->>'role'='user'),
    (select count(*) from hour_events where item->>'role'='assistant' and item->>'delivery'='accepted'),
    (select count(*) from active a
      cross join lateral jsonb_array_elements_text(coalesce(a.fields#>'{v3,pending}','[]'::jsonb)) as pending(key)
      join events e on e.contact_id=a.contact_id and e.item->>'key'=pending.key
      where not a.handoff and e.at >= p_end - interval '24 hours' and e.at < p_end - interval '2 minutes'
        and a.fields#>>'{v3,claim,key}' is null),
    (select count(*) from active where fields#>>'{v3,claim,key}' is not null
      and case when (fields#>>'{v3,claim,at}') ~ '^[0-9]{1,15}$'
        then to_timestamp((fields#>>'{v3,claim,at}')::numeric / 1000) < p_end - interval '2 minutes'
        else true end),
    (select count(*) from (
      select contact_id, item->>'key' from hour_events
      where item->>'role'='assistant' and item->>'delivery'='accepted' and item->>'key' is not null
      group by contact_id,item->>'key' having count(*)>1
    ) duplicates),
    (select count(*) from hour_events
      where item->>'role'='assistant' and item->>'delivery'='accepted' and item ? 'proposal'
        and (jsonb_array_length(coalesce(item#>'{proposal,bubbles}','[]'::jsonb)) not between 1 and 2
          or item->>'content' ~* '(https?://|www[.]|test message|debug log)'
          or (item#>>'{proposal,step}' = '10' and (item->>'content' like '%?%'
             or jsonb_array_length(coalesce(item#>'{proposal,cards}','[]'::jsonb)) > 0))
          or (item#>'{proposal,cards}' ? 'assessment' and
             (item#>>'{proposal,step}' is distinct from '5' or item#>>'{proposal,end}' is distinct from 'task'))
          or (item#>'{proposal,cards}' ? 'live' and
             (item#>>'{proposal,step}' is distinct from '9' or item->>'content' not ilike '%7 PM ET%'))))
  into conversations,inbound_count,accepted_count,overdue_count,unknown_delivery_count,duplicate_count,quality_count;

  select count(*) into service_alert_count
  from public.doug_business_alerts
  where source='Dot' and created_at>=start_at and created_at<p_end and kind in ('failed','blocked');

  score := greatest(1,10-least(9, least(overdue_count,4)*2 + least(unknown_delivery_count,2)*3
    + least(duplicate_count,2)*3 + least(quality_count,3) + least(service_alert_count,3)));
  improvement := case
    when unknown_delivery_count>0 then 'Reconcile unknown deliveries in ManyChat before retrying.'
    when duplicate_count>0 then 'Trace duplicate delivery keys and verify the send guard.'
    when overdue_count>0 then 'Verify the 45-second sweep clears overdue replies.'
    when quality_count>0 then 'Review replies flagged for card, funnel, or formatting issues.'
    when service_alert_count>0 then 'Review Dot failure receipts and confirm recovery.'
    when inbound_count=0 then 'Watch the first live replies. This hour had no inbound traffic to grade.'
    else 'Review card and funnel quality in the next sample.' end;
  select string_agg(summary,' / ' order by fixed_at) into fixes
  from private.cody_dot_release_fixes where fixed_at>=start_at and fixed_at<p_end;
  line := format('%s/10. %s conversations, %s inbound, %s accepted. Issues: %s overdue, %s unknown, %s duplicates, %s quality flags, %s alerts. Fixes: %s.',
    score,conversations,inbound_count,accepted_count,overdue_count,unknown_delivery_count,duplicate_count,quality_count,service_alert_count,coalesce(fixes,'none verified this hour'));

  insert into private.cody_dot_audit_hours
    (hour_ending,conversations,inbound_count,accepted_count,overdue_count,unknown_delivery_count,duplicate_count,service_alert_count,score,report,quality_count)
  values
    (p_end,conversations,inbound_count,accepted_count,overdue_count,unknown_delivery_count,duplicate_count,service_alert_count,score,line||' Improve: '||improvement,quality_count)
  on conflict(hour_ending) do nothing;
  if not found then return (select a.report from private.cody_dot_audit_hours a where a.hour_ending=p_end); end if;

  insert into public.doug_business_alerts(event_key,kind,source,summary,next_step,sms_status)
  values(hour_key,'daily_status','Cody',left(line,240),left('Improve: '||improvement,160),'logged')
  on conflict(event_key) do nothing;

  insert into private.doug_worker_tickets(source,source_event,lane,request,state,progress,route_category,assigned_agent)
  values('lifestyle',hour_key,'nova','Cody hourly ManyChat report','completed',line,'instagram','cody')
  on conflict(source,source_event) do update set progress=excluded.progress
  returning id into ticket;

  insert into private.doug_agent_dialogue(ticket_id,message_id,agent_id,sent_at,reply,replied_at)
  values(ticket,gen_random_uuid(),'cody',now(),line||' Improve: '||improvement,now())
  on conflict(ticket_id) do update set reply=excluded.reply,replied_at=excluded.replied_at;

  update private.doug_agent_reports set status=case when overdue_count+unknown_delivery_count+duplicate_count+quality_count>0 then 'working' else 'idle' end,
    task=case when overdue_count+unknown_delivery_count+duplicate_count+quality_count>0 then improvement else 'Monitoring ManyChat' end,
    estimated_finish_at=null, last_report=line,reported_at=now() where agent_id='cody';
  return line;
end;
$audit$;
revoke all on function private.cody_dot_audit_hour(timestamptz) from public, anon, authenticated;
select cron.schedule('cody-dot-hourly-audit','0 * * * *',
  $cron$select private.cody_dot_audit_hour(date_trunc('hour',statement_timestamp()));$cron$);
commit;
