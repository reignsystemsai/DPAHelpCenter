-- A coding lease can last 45 minutes. Subtracting three minutes from its
-- expiry can put the start after completion and roll back the result.
DO $migration$
DECLARE
  runner_definition text := pg_get_functiondef(
    'public.doug_specialist_runner_before_monitor(text,text,jsonb)'::regprocedure
  );
  old_finish constant text := $old$  perform private.doug_agent_run_record(j.lease,outcome,j.agent_id,j.ticket_id,
    j.lease_until-interval '3 minutes',moment,$old$;
  new_finish constant text := $new$  perform private.doug_agent_run_record(j.lease,outcome,j.agent_id,j.ticket_id,
    coalesce(
      (select e.started_at from private.doug_agent_run_events e
       where e.run_id = j.lease and e.event = 'working'
         and e.ticket_id = j.ticket_id and e.agent_id = j.agent_id),
      least(moment, j.lease_until - interval '3 minutes')
    ),moment,$new$;
BEGIN
  IF strpos(runner_definition, new_finish) > 0 THEN
    RETURN;
  END IF;
  IF (length(runner_definition) - length(replace(runner_definition, old_finish, '')))
      <> length(old_finish) THEN
    RAISE EXCEPTION 'Expected exactly one specialist finish timestamp expression';
  END IF;
  EXECUTE replace(runner_definition, old_finish, new_finish);
END;
$migration$;
