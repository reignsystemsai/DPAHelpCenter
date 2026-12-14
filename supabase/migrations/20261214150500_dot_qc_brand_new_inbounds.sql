-- Require the ManyChat snapshot captured with a live inbound before opening a Step 1 alarm.
CREATE OR REPLACE FUNCTION public.dot_qc_alarm_poll()
 RETURNS SETOF text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
              and e.meta @> '{"started_flow": false}'::jsonb
              -- Contacts who subscribed before the alarm was enabled predate its receipts.
              and (e.meta->>'subscribed_at')::timestamptz >= s.started_at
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
$function$;
