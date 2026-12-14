-- Register Millie in the live specialist dispatch and Lifestyle 6 dashboard filters.
do $migration$
declare
  runner_oid regprocedure := 'public.doug_specialist_runner_before_monitor(text,text,jsonb)'::regprocedure;
  dashboard_oid regprocedure := 'private.doug_agent_dashboard_rows()'::regprocedure;
  runner text := pg_get_functiondef(runner_oid);
  dashboard text := pg_get_functiondef(dashboard_oid);
  dispatcher_filter text := $match$sheet.agent_id in ('forge','quill','aria','sterling','maverick','echo','reel','barry-school')$match$;
  millie_dispatch_filter text := $match$sheet.agent_id in ('forge','quill','aria','sterling','maverick','echo','reel','barry-school','millie')$match$;
  roster_filter text := $match$s.roster_order between 1 and 15$match$;
  millie_roster_filter text := $match$(s.roster_order between 1 and 15 or (s.agent_id = 'millie' and s.registered_at is not null))$match$;
begin
  if strpos(runner, millie_dispatch_filter) = 0 then
    if strpos(runner, dispatcher_filter) = 0 then
      raise exception 'Review the live specialist dispatch filter before registering Millie.';
    end if;
    execute replace(runner, dispatcher_filter, millie_dispatch_filter);
  end if;
  if strpos(dashboard, millie_roster_filter) = 0 then
    if strpos(dashboard, roster_filter) = 0 then
      raise exception 'Review the live dashboard roster filter before registering Millie.';
    end if;
    execute replace(dashboard, roster_filter, millie_roster_filter);
  end if;
end;
$migration$;

update private.doug_worker_tickets
set progress='I have this assignment and need a connected worker to start.', updated_at=statement_timestamp()
where source='lifestyle' and source_event='millie-first-research-plan'
  and assigned_agent='millie' and state='blocked'
  and progress='Waiting for Millie to claim the research draft.';

select private.lifestyle_agents_publish();
