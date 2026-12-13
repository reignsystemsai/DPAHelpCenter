CREATE OR REPLACE FUNCTION private.lifestyle_agents_publish()
 RETURNS bigint
 LANGUAGE sql
 SET search_path TO ''
AS $function$
  with roster as (
    select a, ordinality, sheet.registered_at is not null as specialist
    from jsonb_array_elements(private.lifestyle_agents_skill_roster()) with ordinality as data(a, ordinality)
    left join private.doug_agent_skill_sheets sheet on sheet.agent_id = a->>'id'
  ), reports as (
    select jsonb_agg(a || jsonb_build_object(
      'last_moved_at', coalesce(a->>'reported_at', a->>'started_at'),
      'status', case when specialist and a->>'last_report' = 'I have this assignment and need a connected worker to start.'
                     then 'idle' else a->>'status' end,
      'last_report', case when specialist and a->>'last_report' = 'I have this assignment and need a connected worker to start.'
                          then 'I have your request and am waiting for the next Render run.'
                          else a->>'last_report' end,
      'status_line', case
        when specialist and a->>'last_report' = 'I have this assignment and need a connected worker to start.'
          then 'I have your request and am waiting for the next Render run.'
        when specialist and a->>'last_report' is not null then a->>'last_report'
        else case a->>'status'
        when 'waiting_on_doug' then 'I’m waiting on Doug before I can continue.'
        when 'working' then 'I’m working on this now.'
        when 'blocked' then case when (a->>'active')::boolean then 'I’m blocked on this assignment.' else 'I don’t have an active assignment or a current status report.' end
        else case
          when a->>'id' = 'mr-auditor' then 'Nothing to audit right now.'
          when (a->>'active')::boolean then 'I have an assignment and am waiting for a worker to start.'
          else 'I’m available for an assignment.'
        end
      end end,
      'audits_today', case when a->>'id' = 'mr-auditor' then (
        select count(*) from private.doug_agent_completion_audits
        where completed_at >= date_trunc('day', now(), 'America/New_York')
      ) end
    ) order by ordinality) as agents
    from roster
  )
  select net.http_post(
    url := 'https://lifestylesix.com/api/internal/agents-status',
    headers := jsonb_build_object('Authorization','Bearer ' || key.decrypted_secret,'Content-Type','application/json'),
    body := jsonb_build_object('agents', reports.agents, 'source_time', floor(extract(epoch from clock_timestamp())*1000)::bigint),
    timeout_milliseconds := 15000
  )
  from vault.decrypted_secrets key cross join reports where key.name='lifestyle_agents_status_push';
$function$;
