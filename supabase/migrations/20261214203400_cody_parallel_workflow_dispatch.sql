-- Keep Cody's capacity checks in the existing dispatcher and claim transaction.
DO $migration$
DECLARE
  runner_definition text := pg_get_functiondef(
    'public.doug_specialist_runner_before_monitor(text,text,jsonb)'::regprocedure
  );
  patch record;
BEGIN
  FOR patch IN SELECT * FROM (VALUES
    ($old0$    ), pending as (
      select * from candidates union all select * from audit union all select * from atlas$old0$, $new0$    ), cody as (
      select ticket.assigned_agent as agent_id, ticket.id as ticket_id,
        coalesce(job.attempts,0) as attempts, ticket.created_at as enqueued_at
      from private.doug_worker_tickets ticket
      join private.doug_agent_skill_sheets sheet on sheet.agent_id=ticket.assigned_agent
      left join private.doug_specialist_jobs job on job.ticket_id=ticket.id
      where p_data->'include_cody' = 'true'::jsonb
        and ticket.assigned_agent='cody' and sheet.registered_at is not null
        and ticket.state='blocked' and ticket.route_reason is not null
        and ((job.ticket_id is null and ticket.progress='I have this assignment and need a connected worker to start.')
          or (job.status='running' and job.lease_until <= moment and job.attempts < 2))
      order by ticket.created_at,ticket.id
      limit greatest(0,100-(select count(*) from private.doug_specialist_jobs active
        where active.agent_id='cody' and active.status='running' and active.lease_until > moment))
    ), pending as (
      select * from candidates union all select * from audit union all select * from atlas union all select * from cody$new0$),
    ($old1$    -- A specialist ticket remains reserved so the legacy launcher cannot claim it.$old1$, $new1$    if named_agent is null or named_agent='cody' then
      -- Serialize capacity checks and claims, not the jobs themselves.
      perform pg_advisory_xact_lock(hashtextextended('doug_specialist_jobs:cody',0));
    end if;
    -- A specialist ticket remains reserved so the legacy launcher cannot claim it.$new1$),
    ($old2$      and not exists (
        select 1 from private.doug_specialist_jobs active
        where active.agent_id=sheet.agent_id and active.status='running'
          and active.lease_until > moment
      )
    order by ticket.created_at,ticket.id limit 1 for update of ticket;$old2$, $new2$      and (select count(*) from private.doug_specialist_jobs active
        where active.agent_id=sheet.agent_id and active.status='running'
          and active.lease_until > moment)
        < case when sheet.agent_id='cody' then 100 else 1 end
    order by ticket.created_at,ticket.id limit 1 for update of ticket;$new2$),
    ($old3$        when exists (select 1 from private.doug_specialist_jobs active
          join private.doug_worker_tickets ticket on ticket.assigned_agent=active.agent_id
          where ticket.id=requested_id and active.status='running' and active.lease_until > moment)
          then 'This agent is still working on another ticket.'$old3$, $new3$        when (select count(*) from private.doug_specialist_jobs active
          join private.doug_worker_tickets ticket on ticket.assigned_agent=active.agent_id
          where ticket.id=requested_id and active.status='running' and active.lease_until > moment)
          >= case when (select assigned_agent from private.doug_worker_tickets where id=requested_id)='cody'
                    then 100 else 1 end
          then 'This agent has reached its concurrent job limit.'$new3$),
    ($old4$      'dispatch_key',agent_id || '-' || ticket_id::text || '-' || attempts || '-' ||
        floor(extract(epoch from moment)/180)::bigint$old4$, $new4$      'dispatch_key',agent_id || '-' || ticket_id::text || '-' || attempts ||
        case when agent_id='cody' then '' else '-' || floor(extract(epoch from moment)/180)::bigint end$new4$)
  ) AS patches(before_text, after_text)
  LOOP
    IF strpos(runner_definition, patch.after_text) > 0 THEN
      CONTINUE;
    END IF;
    IF length(runner_definition) - length(replace(runner_definition, patch.before_text, ''))
        <> length(patch.before_text) THEN
      RAISE EXCEPTION 'Expected exactly one matching Cody dispatch or claim expression';
    END IF;
    runner_definition := replace(runner_definition, patch.before_text, patch.after_text);
  END LOOP;
  EXECUTE runner_definition;
END;
$migration$;
