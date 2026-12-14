-- Extend the existing Render-driven Cody audit with Dot and PrepHub exception reporting.
create table private.dot_prephub_watch_state (
  singleton boolean primary key default true check (singleton),
  window_ending timestamptz not null,
  checked_at timestamptz not null,
  findings jsonb not null
);

create function private.dot_prephub_watch_audit()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  checked_at timestamptz := statement_timestamp();
  prior jsonb;
  findings jsonb;
  stale_sweep integer;
  intake_gaps integer;
  missing_milestones integer;
  outreach_gaps integer;
  issue record;
begin
  select s.findings into prior from private.dot_prephub_watch_state s where singleton;
  -- Use the most recent provider-response heartbeat, even when the inbox is quiet.
  stale_sweep := case when exists (
    select 1 from private.cody_sweep_state s
    where s.singleton and s.last_ok_at >= checked_at - interval '3 minutes'
  ) then 0 else 1 end;

  select count(*) into intake_gaps
  from private.prephub_intake_receipts r
  left join public.prephub_leads l on l.id = r.lead_record
  where r.received_at >= checked_at - interval '24 hours'
    and r.received_at < checked_at - interval '5 minutes'
    and (r.failure_code is not null or r.saved_at is null or l.id is null);

  select count(*) into missing_milestones
  from public.prephub_leads l
  where l.updated_at >= checked_at - interval '24 hours'
    and l.current_readiness_score >= 25
    and not private.dot_prephub_test_lead(l)
    and exists (
      select from unnest(array[25, 50, 75, 100]) as expected(score)
      where expected.score <= l.current_readiness_score
        and not exists (
          select from public.prephub_funnel_milestones m
          where m.lead_id = l.id and m.stage = expected.score::text
        )
    );

  select count(*) into outreach_gaps
  from private.prephub_engaged_outreach_gaps g
  join public.prephub_leads l on l.id = g.lead_id
  where g.resolved_at is null and g.flagged_at >= checked_at - interval '24 hours'
    and not private.dot_prephub_test_lead(l);

  findings := jsonb_build_object(
    'inbox_unverified', stale_sweep,
    'replies_waiting', new.overdue_count,
    'delivery_unverified', new.unknown_delivery_count,
    'reply_quality', coalesce(new.quality_count, 0) + new.duplicate_count,
    'prephub_outreach', outreach_gaps,
    'prephub_intake', intake_gaps,
    'readiness_tracking', missing_milestones
  );

  for issue in
    select f.key, f.value::integer as total, descriptions.description, descriptions.next_step
    from jsonb_each_text(findings) f
    join (values
      ('inbox_unverified', 'ManyChat inbox access has no recent successful sweep.', 'Check Cody’s sweep receipt and the ManyChat connection.'),
      ('replies_waiting', 'Instagram message(s) are overdue for a Dot reply.', 'Review pending replies in the Cody audit.'),
      ('delivery_unverified', 'Instagram reply delivery receipt(s) need reconciliation.', 'Check ManyChat delivery before retrying.'),
      ('reply_quality', 'Instagram reply(s) were flagged for duplicate delivery or funnel, card, or format rules.', 'Compare the flagged replies with Dot’s approved flow.'),
      ('prephub_outreach', 'engaged PrepHub lead(s) are still waiting for outreach.', 'Review unresolved leads in the PrepHub engagement audit.'),
      ('prephub_intake', 'PrepHub submission(s) lack a successful save or linked lead.', 'Check intake receipts and retry or reconcile the affected submission records.'),
      ('readiness_tracking', 'PrepHub lead(s) lack one or more expected readiness milestones.', 'Check readiness milestone writes against the saved lead scores.')
    ) descriptions(key, description, next_step) using (key)
    where f.value::integer > 0 and coalesce((prior->>f.key)::integer, 0) = 0
  loop
    insert into public.doug_business_alerts(event_key,kind,source,summary,next_step,sms_status)
    values (
      'dot-prephub-watch:' || issue.key || ':' || extract(epoch from new.hour_ending)::bigint,
      'failed', 'Dot Watch',
      case when issue.key = 'inbox_unverified' then issue.description
           else format('%s %s', issue.total, issue.description) end,
      issue.next_step, 'logged'
    ) on conflict (event_key) do nothing;
  end loop;

  insert into private.dot_prephub_watch_state(singleton, window_ending, checked_at, findings)
  values(true, new.hour_ending, checked_at, findings)
  on conflict(singleton) do update set
    window_ending = excluded.window_ending,
    checked_at = excluded.checked_at,
    findings = excluded.findings;
  return new;
exception when others then
  -- Keep an exception in monitoring from interrupting the live inbox audit.
  raise warning 'Dot PrepHub monitor failed with SQLSTATE %', sqlstate;
  return new;
end;
$$;

create trigger dot_prephub_watch_after_audit
after insert on private.cody_dot_audit_hours
for each row
when (new.hour_ending >= statement_timestamp() - interval '15 minutes')
execute function private.dot_prephub_watch_audit();

create function private.dot_prephub_watch_heartbeat()
returns void
language plpgsql
set search_path = ''
as $$
declare
  heartbeat timestamptz;
begin
  select checked_at into heartbeat from private.dot_prephub_watch_state where singleton;
  if heartbeat >= statement_timestamp() - interval '25 minutes' then return; end if;

  insert into public.doug_business_alerts(event_key,kind,source,summary,next_step,sms_status)
  values (
    'dot-prephub-watch:missing-heartbeat:' || coalesce(extract(epoch from heartbeat)::bigint::text, 'initial'),
    'failed', 'Dot Watch', 'The Dot and PrepHub monitor has no recent successful check.',
    'Check the Cody job in Render and the monitor state in Supabase.', 'logged'
  ) on conflict (event_key) do nothing;
end;
$$;

revoke all on function private.dot_prephub_watch_audit() from public, anon, authenticated;
revoke all on function private.dot_prephub_watch_heartbeat() from public, anon, authenticated;

select cron.schedule('dot-prephub-watch-heartbeat', '8,18,28,38,48,58 * * * *',
  'select private.dot_prephub_watch_heartbeat()');
