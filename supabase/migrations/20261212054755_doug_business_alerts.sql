create table public.doug_business_alerts (
  event_key text primary key check (char_length(event_key) between 1 and 160),
  kind text not null check (kind in ('completed', 'blocked', 'failed', 'approval_needed', 'hot_lead', 'phil_reply', 'daily_status')),
  source text not null check (char_length(source) between 1 and 60),
  summary text not null check (char_length(summary) between 1 and 240),
  next_step text not null check (char_length(next_step) between 1 and 160),
  sms_status text not null default 'sending'
    check (sms_status in ('pending', 'sending', 'sent', 'blocked', 'failed', 'uncertain', 'logged')),
  sms_provider_id text,
  created_at timestamptz not null default now()
);
alter table public.doug_business_alerts enable row level security;
revoke all on public.doug_business_alerts from public, anon, authenticated;
grant select, insert, update on public.doug_business_alerts to service_role;

create function private.log_doug_hot_lead_alert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.channel = 'sms' and new.purpose = 'ready' and new.lead_id is not null then
    insert into public.doug_business_alerts
      (event_key, kind, source, summary, next_step, sms_status, sms_provider_id, created_at)
    values ('audit:' || new.id, 'hot_lead', 'PREPHUB', left(new.subject, 240), 'Review the lead in Manager.',
      case when new.status = 'needs_review' then 'uncertain'
        when new.status = 'blocked' and new.detail = 'Logged for the daily Business Alerts status' then 'logged'
        else new.status end, new.provider_id, new.created_at)
    on conflict (event_key) do update
      set sms_status = excluded.sms_status, sms_provider_id = excluded.sms_provider_id;
  end if;
  return new;
end;
$$;
revoke all on function private.log_doug_hot_lead_alert() from public, anon, authenticated;
create trigger doug_business_alert_hot_lead
after insert or update of status, provider_id on public.prephub_audit_outbox
for each row execute function private.log_doug_hot_lead_alert();

create function private.log_doug_worker_changes()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  prior_rows jsonb;
begin
  if jsonb_typeof(new.metrics#>'{workers,rows}') is distinct from 'array' then return new; end if;
  select r.metrics#>'{workers,rows}' into prior_rows
    from public.prephub_half_hour_reports r
    where r.slot_at < new.slot_at and jsonb_typeof(r.metrics#>'{workers,rows}') = 'array'
    order by r.slot_at desc limit 1;
  if prior_rows is null then return new; end if;

  insert into public.doug_business_alerts(event_key,kind,source,summary,next_step,sms_status,created_at)
  with current_cards as (
    select worker->>'name' as worker_name, card
    from jsonb_array_elements(new.metrics#>'{workers,rows}') worker
    cross join lateral jsonb_array_elements(
      case when jsonb_typeof(worker->'cards')='array' then worker->'cards' else '[]'::jsonb end
    ) card
  ), prior_cards as (
    select worker->>'name' as worker_name, card
    from jsonb_array_elements(prior_rows) worker
    cross join lateral jsonb_array_elements(
      case when jsonb_typeof(worker->'cards')='array' then worker->'cards' else '[]'::jsonb end
    ) card
  ), observed as (
    select c.worker_name,c.card->>'number' as issue_number,c.card->>'state' as state,
      case when c.card->>'state'='Verified' then 'completed'
        when c.card->>'state'='Failed' then 'failed'
        else 'blocked' end as kind
    from current_cards c
    left join prior_cards p on p.worker_name=c.worker_name and p.card->>'number'=c.card->>'number'
    where c.worker_name in ('Mason','Nova','Iris','Dex','Ledger','Gate','Doug')
      and c.card->>'number' ~ '^[0-9]{1,10}$'
      and (c.card->>'state' in ('Verified','Failed','Blocked')
           and c.card->>'state' is distinct from p.card->>'state'
        or c.card->>'stuck'='true' and p.card->>'stuck' is distinct from 'true')
  )
  select 'worker:'||lower(worker_name)||':'||issue_number||':'||kind||':'||extract(epoch from new.slot_at)::bigint,
    kind,worker_name,
    'Worker ticket #'||issue_number||case kind when 'completed' then ' verified.' when 'failed' then ' failed.' else ' needs review.' end,
    'Review the worker ticket in Business Alerts.', 'logged',new.slot_at
  from observed on conflict (event_key) do nothing;
  return new;
end;
$$;
revoke all on function private.log_doug_worker_changes() from public, anon, authenticated;
create trigger doug_business_alert_worker_changes after update of metrics on public.prephub_half_hour_reports
for each row when (old.metrics is distinct from new.metrics) execute function private.log_doug_worker_changes();

create function public.prephub_doug_daily_status()
returns jsonb language sql stable security definer set search_path = '' as $$
  with clock as (
    select now() at time zone 'America/New_York' as local_now
  ), digest_window as (
    select local_now::date as local_date,
      ((local_now::date - 1)+time '18:00') at time zone 'America/New_York' as start_at,
      (local_now::date+time '18:00') at time zone 'America/New_York' as end_at
    from clock where local_now::time >= '18:00'::time and local_now::time < '19:00'::time
  )
  select jsonb_build_object('day',digest_window.local_date,
    'completed',count(*) filter (where a.kind='completed'),
    'blocked',count(*) filter (where a.kind in ('blocked','failed')),
    'decisions',count(*) filter (where a.kind='approval_needed' and a.event_key not like 'approval:reminder:%'),
    'leads',count(*) filter (where a.kind='hot_lead'),
    'partner',count(*) filter (where a.kind='phil_reply'))
  from digest_window left join public.doug_business_alerts a on a.created_at >= digest_window.start_at and a.created_at < digest_window.end_at
  group by digest_window.local_date;
$$;
revoke all on function public.prephub_doug_daily_status() from public, anon, authenticated;
grant execute on function public.prephub_doug_daily_status() to service_role;

-- The Edge Function rechecks Eastern time, delivery configuration, and owner SMS preference.
select cron.schedule('doug-business-alerts-daily','*/5 * * * *',$job$
  select net.http_post(
    url:=(select decrypted_secret from vault.decrypted_secrets where name='doug_business_alerts_url' limit 1),
    headers:=jsonb_build_object('Content-Type','application/json','x-business-alerts-key',s.decrypted_secret),
    body:='{"action":"daily_status"}'::jsonb,
    timeout_milliseconds:=20000
  )
  from vault.decrypted_secrets s
  where s.name='doug_business_alerts_ingest_key'
    and exists(select 1 from vault.decrypted_secrets where name='doug_business_alerts_url')
    and extract(hour from now() at time zone 'America/New_York')=18;
$job$);
