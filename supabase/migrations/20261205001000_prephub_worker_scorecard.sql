-- Save one immutable worker snapshot with the existing report and its owner email.
create function public.prephub_attach_worker_scorecard(p_job uuid, p_snapshot jsonb, p_email_section text)
returns text language plpgsql set search_path='' as $$
declare
  job public.prephub_audit_outbox%rowtype;
  report_slot timestamptz;
  stored_snapshot jsonb;
begin
  select * into strict job from public.prephub_audit_outbox
    where id=p_job and status='sending' and channel='email' and purpose='summary'
      and event_key like 'half-hour:%'
    for update;
  report_slot := substring(job.event_key from length('half-hour:')+1)::timestamptz;
  select metrics->'workers' into strict stored_snapshot from public.prephub_half_hour_reports
    where slot_at=report_slot for update;
  if stored_snapshot is not null then return job.content; end if;

  update public.prephub_half_hour_reports
    set metrics=metrics||jsonb_build_object('workers',p_snapshot) where slot_at=report_slot;
  update public.prephub_audit_outbox set content=job.content||p_email_section
    where id=p_job returning content into job.content;
  return job.content;
end;
$$;

revoke all on function public.prephub_attach_worker_scorecard(uuid,jsonb,text) from public,anon,authenticated;
grant execute on function public.prephub_attach_worker_scorecard(uuid,jsonb,text) to service_role;
