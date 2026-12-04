create function private.prephub_archive_scheduled_cohort()
returns integer
language sql
security invoker
set search_path = ''
as $$
  with eligible as (
    select l.id, l.assessment#>>'{test_cohort,round_key}' as round_key
    from public.prephub_leads l
    join private.prephub_cohort_attempts attempt on attempt.lead_key = l.lead_id
    join public.lead_operations ops on ops.lead_id = l.id
    where starts_with(l.lead_id, 'DPA-COHORT-')
      and attempt.request_id is not null
      and attempt.slot_at < now() - interval '168 hours'
      and l.created_at < now() - interval '168 hours'
      and l.assessment#>'{test_cohort,is_test}' = 'true'::jsonb
      and l.assessment#>>'{test_cohort,source}' = 'scheduled-production-test'
      and l.assessment#>>'{test_cohort,round_key}' = to_char(attempt.slot_at at time zone 'UTC', 'YYYYMMDDHH24MI')
      and ops.archived_at is null
      and ops.deleted_at is null
      and ops.purging_at is null
      and not exists (
        select from public.prephub_workflow_events event
        where event.event_key = 'scheduled-cohort-archived:' || l.id
      )
    for update of l, ops skip locked
  ), archived as (
    update public.lead_operations ops
    set archived_at = now()
    from eligible
    where ops.lead_id = eligible.id
      and ops.archived_at is null
      and ops.deleted_at is null
      and ops.purging_at is null
    returning ops.lead_id, ops.archived_at, eligible.round_key
  ), recorded as (
    insert into public.prephub_workflow_events(lead_id, event_key, event_type, data)
    select a.lead_id, 'scheduled-cohort-archived:' || a.lead_id,
      'test_cohort_archived', jsonb_build_object(
        'source', 'scheduled-production-test',
        'round_key', a.round_key,
        'archived_at', a.archived_at,
        'retention_hours', 168
      )
    from archived a
    on conflict (event_key) do nothing
    returning lead_id
  )
  select count(*)::integer from recorded;
$$;

revoke all on function private.prephub_archive_scheduled_cohort() from public, anon, authenticated, service_role;

select cron.schedule(
  'prephub-test-cohort-archive',
  '0 8 * * 1',
  $schedule$select private.prephub_archive_scheduled_cohort();$schedule$
);
