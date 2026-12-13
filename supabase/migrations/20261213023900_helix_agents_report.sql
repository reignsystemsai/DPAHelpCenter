create function public.doug_helix_agents_report()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  with spend as (
    select agent_id, sum(openai_usd) as usd,
      count(*) filter (where openai_usd is null) as unmetered
    from private.doug_agent_run_events
    where finished_at >= date_trunc('day', now(), 'America/New_York')
    group by agent_id
  ), agents as (
    select position, coalesce(nullif(agent->>'name', ''), agent->>'id') as name,
      case
        when agent->>'last_report' = 'I have this assignment and need a connected worker to start.' then 'idle'
        else agent->>'status'
      end as status,
      agent->>'task' as task, (agent->>'estimated_finish_at')::timestamptz as eta,
      agent->>'last_report' as reason, spend.usd, spend.unmetered
    from jsonb_array_elements(private.lifestyle_agents_skill_roster())
      with ordinality as roster(agent, position)
    left join spend on spend.agent_id = agent->>'id'
  ), active_lines as (
    select position, format(
      '%s | %s | %s | ETA %s%s | OpenAI today: %s',
      name,
      case status when 'working' then 'Working' when 'waiting_on_doug' then 'Waiting on Doug' else 'Blocked' end,
      left(coalesce(nullif(btrim(regexp_replace(task, '[[:space:]]+', ' ', 'g')), ''), 'No active task reported'), 82),
      case
        when eta is null then 'unavailable'
        when eta < now() then 'overdue'
        else greatest(1, ceil(extract(epoch from (eta-now()))/60)::integer)::text || ' min'
      end,
      case when status in ('blocked','waiting_on_doug') then
        ' | Why: ' || left(coalesce(nullif(btrim(regexp_replace(reason, '[[:space:]]+', ' ', 'g')), ''), 'Reason not reported'), 96)
      else '' end,
      case
        when usd is null then 'unavailable'
        when usd > 0 and usd < 0.0001 then '<$0.0001'
        else '$' || to_char(usd, 'FM999999990.0000')
      end || case when usd is not null and unmetered > 0 then ' tracked' else '' end
    ) as line
    from agents
    where status in ('working','blocked','waiting_on_doug')
  )
  select concat_ws(chr(10),
    coalesce((select string_agg(line, chr(10) order by position) from active_lines), 'No working or blocked agents reported.'),
    'Idle agents: ' || (select count(*) from agents where status='idle')::text
  );
$$;
revoke all on function public.doug_helix_agents_report() from public, anon, authenticated;
grant execute on function public.doug_helix_agents_report() to service_role;

update private.doug_agent_skill_sheets
set skills = rtrim(skills) || chr(10) || chr(10) ||
  'Owner command "agents report": In verified SMS or Lifestyle 6 chat, use the shared server report. Reply with one line per working, blocked, or waiting agent with its task, status, ETA, blocker if present, and tracked OpenAI spend today in Eastern time. Count idle agents on one line. State when a detail is unavailable.'
where agent_id = 'helix'
  and strpos(skills, 'Owner command "agents report":') = 0;

notify pgrst, 'reload schema';
