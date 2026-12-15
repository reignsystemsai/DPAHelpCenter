-- Dot's retired delivery endpoint returns 410. Watch the active QC schedule and its saved receipts.
create function private.doug_reign_dot_qc_status()
returns jsonb language sql stable set search_path = '' as $status$
  with schedule as (
    select max(r.end_time) as last_run
    from cron.job j join cron.job_run_details r using (jobid)
    where j.jobname='dot-qc-watch' and j.active and r.status='succeeded'
      and r.end_time >= now()-interval '3 minutes'
  ), coverage as (
    select native_reply_coverage_since, provider_holds_verified from private.dot_qc_settings where singleton
  )
  select jsonb_build_object(
    'scheduler_ok',schedule.last_run is not null,'last_scheduler_run',schedule.last_run,
    'native_reply_coverage_since',coverage.native_reply_coverage_since,
    'provider_holds_verified',coalesce(coverage.provider_holds_verified,false),
    'last_qc_receipt_at',(select max(recorded_at) from private.dot_qc_events)
  ) from schedule left join coverage on true;
$status$;
revoke all on function private.doug_reign_dot_qc_status() from public, anon, authenticated, service_role;

create or replace function public.doug_render_cody_hourly(p_key text)
returns jsonb language plpgsql security definer set search_path = '' as $report$
declare
  window_end timestamptz := date_bin(interval '10 minutes',statement_timestamp(),'2026-01-01 UTC'::timestamptz);
  qc jsonb;
  report text;
  ticket_id uuid;
  audit_score integer;
begin
  if not coalesce(private.doug_render_agent_key_ok(p_key),false) then return null; end if;
  if not exists (select from private.doug_agent_skill_sheets where agent_id='cody') then
    return jsonb_build_object('status','blocked');
  end if;
  qc := private.doug_reign_dot_qc_status();
  report := private.cody_dot_audit_window(window_end);
  select a.score into audit_score from private.cody_dot_audit_hours a where a.hour_ending=window_end;
  select t.id into ticket_id from private.doug_worker_tickets t
  where t.source='lifestyle' and t.source_event='cody-dot-10m-' || to_char(window_end at time zone 'UTC','YYYYMMDDHH24MI')
    and t.assigned_agent='cody';
  if audit_score is null then return jsonb_build_object('status','blocked','dot_qc',qc); end if;
  return jsonb_build_object('status','completed','ticket_id',ticket_id,'window_ending',window_end,
    'score',audit_score,'report',report,'dot_qc',qc,'legacy_sweep','retired');
end;
$report$;

-- Keep the PrepHub monitor's historical finding key while measuring the current QC scheduler.
do $heartbeat$
declare
  definition text := pg_get_functiondef('private.dot_prephub_watch_audit()'::regprocedure);
  old_heartbeat constant text := $old$stale_sweep := case when exists (
    select 1 from private.cody_sweep_state s
    where s.singleton and s.last_ok_at >= checked_at - interval '3 minutes'
  ) then 0 else 1 end;$old$;
  new_heartbeat constant text := $new$stale_sweep := case when (private.doug_reign_dot_qc_status()->>'scheduler_ok')::boolean
    then 0 else 1 end;$new$;
begin
  if strpos(definition,old_heartbeat)=0 then raise exception 'Dot QC heartbeat expression changed'; end if;
  definition := replace(definition,old_heartbeat,new_heartbeat);
  definition := replace(definition,'ManyChat inbox access has no recent successful sweep.', 'The Dot QC schedule has no recent successful run.');
  definition := replace(definition,'Check Reign’s sweep receipt and the ManyChat connection.', 'Check the existing Dot QC job and its receipt coverage.');
  execute definition;
end;
$heartbeat$;

notify pgrst, 'reload schema';
