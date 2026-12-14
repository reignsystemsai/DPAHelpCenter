-- Dot's owner alarm is independent of its routine draft and approval queue.
create table private.dot_qc_alarm_settings (
  singleton boolean primary key default true check (singleton),
  started_at timestamptz not null default 'infinity'
);
insert into private.dot_qc_alarm_settings default values;

create table private.dot_qc_alarms (
  contact_id text primary key,
  issue text not null check (issue in ('missed_step1', 'get_prephub_status', 'late_reply')),
  event_id text not null references private.dot_qc_events(event_id),
  first_name text,
  ig_handle text,
  sms_attempt_at timestamptz,
  tag_attempt_at timestamptz,
  tagged_at timestamptz,
  created_at timestamptz not null default now()
);
alter table private.dot_qc_alarm_settings enable row level security;
alter table private.dot_qc_alarms enable row level security;
revoke all on private.dot_qc_alarm_settings, private.dot_qc_alarms from public, anon, authenticated, service_role;

create or replace function public.dot_qc_alarm_message(p_event text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'summary', 'QC alert: ' ||
      coalesce(nullif(left(regexp_replace(a.first_name, '[[:cntrl:]]', '', 'g'), 60), ''), 'Instagram contact') ||
      case when a.ig_handle ~ '^[A-Za-z0-9._]{1,30}$' then ' (@' || a.ig_handle || ')' else '' end ||
      case a.issue when 'missed_step1' then ' didn''t get Step 1'
        when 'get_prephub_status' then ' could not get their PREPHUB score'
        else ' did not receive a Dot reply' end,
    'url', 'https://app.manychat.com/fb3752972/chat/' || a.contact_id
  )
  from private.dot_qc_alarms a
  where a.contact_id = substring(p_event from '^dot-qc-alarm:([0-9]{1,16})$');
$$;

create or replace function public.dot_qc_alarm_poll()
returns setof text language plpgsql security definer set search_path = '' as $$
declare
  ingest text;
  alarm record;
  current_time_at timestamptz := clock_timestamp();
begin
  if not pg_try_advisory_xact_lock(93610415) then return; end if;

  with candidates as (
    select e.*,
      case when e.event_kind = 'inbound' then 'missed_step1' else e.meta->>'source_event' end as issue
    from private.dot_qc_events e
    cross join private.dot_qc_alarm_settings s
    where e.recorded_at >= s.started_at
      and e.contact_id ~ '^[1-9][0-9]{0,15}$'
      and not exists (select 1 from private.dot_qc_alarms a where a.contact_id = e.contact_id)
      and (
        (e.meta->>'alarm_fixture' = 'true'
          and e.contact_id = public.instagram_dm_pilot_contact()::text
          and e.event_kind = 'inbound' and e.occurred_at <= current_time_at - interval '2 minutes')
        or (coalesce(e.meta->>'pilot', 'false') <> 'true'
          and ((e.event_kind = 'tag' and e.meta->>'actor' = 'dot'
              and e.meta->>'source_event' in ('get_prephub_status', 'late_reply')
              and e.meta->>'callback_error' = 'true')
            or (e.event_kind = 'inbound'
              and e.meta->>'source_event' = 'inbound'
              and e.occurred_at <= current_time_at - interval '2 minutes'
              and not exists (
                select 1 from private.dot_qc_events sent
                where sent.contact_id = e.contact_id
                  and sent.event_kind in ('step', 'step_sent') and sent.step = 'step1'
                  and coalesce(sent.meta->>'pilot', 'false') <> 'true'
                  and sent.occurred_at <= e.occurred_at + interval '2 minutes'
              ))))
      )
  )
  insert into private.dot_qc_alarms(contact_id, issue, event_id, first_name, ig_handle)
  select distinct on (e.contact_id) e.contact_id, e.issue, e.event_id,
    coalesce(nullif(e.meta->>'first_name', ''), identity.meta->>'first_name'),
    coalesce(nullif(e.meta->>'ig_handle', ''), identity.meta->>'ig_handle')
  from candidates e
  left join lateral (
    select prior.meta from private.dot_qc_events prior
    where prior.contact_id = e.contact_id and prior.event_kind = 'inbound'
      and (prior.meta->>'first_name' <> '' or prior.meta->>'ig_handle' <> '')
    order by prior.occurred_at desc limit 1
  ) identity on true
  order by e.contact_id, e.occurred_at
  on conflict (contact_id) do nothing;

  select decrypted_secret into ingest from vault.decrypted_secrets where name = 'doug_business_alerts_ingest_key';
  if ingest is not null then
    for alarm in
      select a.contact_id
      from private.dot_qc_alarms a
      where (a.sms_attempt_at is null or a.sms_attempt_at < current_time_at - interval '1 minute')
        and not exists (select 1 from public.doug_business_alerts b where b.event_key = 'dot-qc-alarm:' || a.contact_id)
      order by a.created_at limit 25
    loop
      perform net.http_post(
        url := 'https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/doug-business-alerts',
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-business-alerts-key', ingest),
        body := jsonb_build_object('event_key', 'dot-qc-alarm:' || alarm.contact_id, 'kind', 'failed',
          'source', 'Dot QC Watch', 'summary', 'QC alert', 'next_step', 'Open ManyChat', 'urgency', 'owner_requested'),
        timeout_milliseconds := 25000
      );
      update private.dot_qc_alarms a set sms_attempt_at = current_time_at where a.contact_id = alarm.contact_id;
    end loop;
  end if;

  return query
    with pending as (
      select a.contact_id from private.dot_qc_alarms a where a.tagged_at is null
        and (a.tag_attempt_at is null or a.tag_attempt_at < current_time_at - interval '1 minute')
      order by a.created_at limit 15
    )
    update private.dot_qc_alarms a set tag_attempt_at = current_time_at
    from pending where a.contact_id = pending.contact_id returning a.contact_id;
end;
$$;

create or replace function public.dot_qc_alarm_tagged(p_contact text)
returns void language sql security definer set search_path = '' as $$
  update private.dot_qc_alarms set tagged_at = coalesce(tagged_at, now()) where contact_id = p_contact;
$$;

revoke execute on function public.dot_qc_alarm_message(text), public.dot_qc_alarm_poll(), public.dot_qc_alarm_tagged(text)
  from public, anon, authenticated;
grant execute on function public.dot_qc_alarm_message(text), public.dot_qc_alarm_poll(), public.dot_qc_alarm_tagged(text)
  to service_role;

select cron.schedule('dot-qc-alarm', '15 seconds', $job$
  select net.http_post(
    url := 'https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/dot-qc-watch?task=alarm',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-dot-qc-key', s.decrypted_secret),
    body := '{}'::jsonb, timeout_milliseconds := 30000
  )
  from vault.decrypted_secrets s where s.name = 'dot_qc_worker_secret';
$job$);
