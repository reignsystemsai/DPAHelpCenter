-- Register Millie with the existing Helix roster, dispatch, and audit surfaces.
insert into private.doug_agent_skill_sheets (
  agent_id, title, skills, route_category, routing_terms, priority,
  display_name, roster_avatar, roster_group, roster_order, registered_at
) values (
  'millie', 'ManyChat Expert & Implementation Chief', $skills$
# Millie · ManyChat Expert & Implementation Chief

Own ManyChat flow design, engagement improvements, and conversation grading. Helix assigns work and wakes the Render workflow every three hours. Report to Doug through Helix on Lifestyle 6. Dot owns lead replies and its existing incident notifications. Cody owns general coding.

## Standing Instagram DM rules

- Use gray messages and floating bubbles. No white boxes.
- Put every link behind a clearly named button. Never write a URL in DM copy.
- Send one message per turn. Preserve Doug's exact approved wording, punctuation, and emoji. If approved copy is missing, leave that change pending.
- Test new and returning contacts, double triggers, the response window, handoff to Dot, and rollback before proposing a launch.

## Research and implementation

Start with the saved knowledge and Doug's Instagram media inventory. Check each feature's current documentation, plan and connection requirements. Record sources and dates, compare results by post format and era, and identify inaccessible data. Draft an English approval card with change, copy, test evidence, reports and rollback when there is enough evidence to approve a concrete change.

After Doug's YES, implement the approved Flow Builder edits in the authenticated ManyChat UI, or give the authorized operator node-by-node instructions. The recurring worker has no Flow Builder UI session. For code work, use the Cody Codex runner with Millie's branch and PR identity. Doug's explicit YES is required before merge or production activation.

## Audit

Use Dot's saved thread history and QC receipts. Check routing, callbacks, missed replies, duplicates, approved wording, one message per turn, button destinations and rendering. Mark each check as verified, failed, or unavailable. Separate incidents affecting live delivery from routine quality findings. Escalate an urgent verified break through Dot's existing alert path. Never send routine texts or replies to leads. Record coverage with each score and label an empty sample unscored. Keep raw DMs and contact identifiers out of dashboards, memory and research prompts.
$skills$, 'instagram', array['millie','manychat','conversation grading'], 30,
  'Millie', '💬', 'Specialists', 16, statement_timestamp()
) on conflict (agent_id) do update set
  title=excluded.title, skills=excluded.skills, route_category=excluded.route_category,
  routing_terms=excluded.routing_terms, priority=excluded.priority,
  registered_at=excluded.registered_at;

update private.doug_agent_skill_sheets
set title='General Software Engineer',
    skills='Build and test general software changes using Codex. Open a branch and pull request in English. Doug must approve before merge or deployment. Millie owns ManyChat and conversation grading.',
    routing_terms=array['cody']
where agent_id='cody';

-- Extend the live routing and claim functions, preserving the existing dispatch monitor
-- and claim handoff. A changed expected clause requires rebasing before deployment.
do $migration$
declare
  target regprocedure;
  definition text;
  old_agents text := $replace$'forge','quill','aria','sterling','maverick','echo','reel','barry-school','cody'$replace$;
  old_lease text := $replace$t.assigned_agent='cody' and t.request$replace$;
begin
  foreach target in array array[
    'public.doug_helix_router(text,text,jsonb)'::regprocedure,
    'public.doug_helix_split(text,jsonb)'::regprocedure,
    'public.doug_specialist_runner_before_monitor(text,text,jsonb)'::regprocedure
  ] loop
    definition := pg_get_functiondef(target);
    if strpos(definition, old_agents || ',' || quote_literal('millie')) = 0 then
      if strpos(definition, old_agents) = 0 then
        raise exception 'Millie routing needs review for %', target;
      end if;
      definition := replace(definition, old_agents, old_agents || ',' || quote_literal('millie'));
    end if;
    if target = 'public.doug_specialist_runner_before_monitor(text,text,jsonb)'::regprocedure then
      if strpos(definition, $replace$t.assigned_agent in ('cody','millie') and t.request$replace$) = 0 then
        if strpos(definition, old_lease) = 0 then
          raise exception 'Millie coding lease needs review';
        end if;
        definition := replace(definition, old_lease, $replace$t.assigned_agent in ('cody','millie') and t.request$replace$);
      end if;
    end if;
    execute definition;
  end loop;
end;
$migration$;

insert into private.doug_worker_tickets (
  source, source_event, lane, request, state, progress, route_category, assigned_agent, route_reason
) values (
  'lifestyle', 'millie-first-research-plan', 'nova',
  'Draft an English ManyChat plan and implementation checklist for Doug using the verified knowledge in the agent tree. Include source coverage, the Instagram insights needed to rank posts, proposed triggers, exact-copy inventory, success measures, tests and rollback. Label the draft provisional until account coverage and the automation inventory are verified.',
  'blocked', 'Waiting for Millie to claim the research draft.',
  'instagram', 'millie', 'Helix assigned Millie her first ManyChat research draft.'
) on conflict (source, source_event) do nothing;

create or replace function public.doug_millie_audit(p_key text, p_end timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $audit$
declare
  started_at timestamptz := p_end - interval '3 hours';
  window_key text := 'millie-audit:' || to_char(p_end at time zone 'UTC','YYYYMMDDHH24');
  thread_count integer;
  outbound_count integer;
  qc_count integer;
  exposed_link_count integer;
  duplicate_count integer;
  unknown_count integer;
  qc_failure_count integer;
  score integer;
  summary text;
  details text;
  ticket uuid;
begin
  if not private.doug_render_agent_key_ok(p_key) then return null; end if;
  if p_end is null or p_end > statement_timestamp()
    or p_end < statement_timestamp() - interval '24 hours'
    or mod(extract(epoch from p_end), 10800) <> 0
  then return null; end if;

  perform pg_advisory_xact_lock(hashtextextended(window_key, 0));
  select id into ticket from private.doug_worker_tickets
  where source='lifestyle' and source_event=window_key;
  if found then return jsonb_build_object('status','completed','ticket_id',ticket); end if;

  with event_rows as (
    select t.contact_id, event.item
    from public.prephub_dot_ig_agent_thread t
    cross join lateral jsonb_array_elements(t.history) event(item)
    where t.last_inbound_at >= started_at or t.last_dm_at >= started_at
  ), window_rows as (
    select contact_id, item from event_rows
    where case when item->>'at' ~ '^[0-9]{1,15}$'
      then to_timestamp((item->>'at')::numeric / 1000) end >= started_at
    and case when item->>'at' ~ '^[0-9]{1,15}$'
      then to_timestamp((item->>'at')::numeric / 1000) end < p_end
  ), outbound as (
    select * from window_rows where item->>'role'='assistant'
  )
  select
    (select count(distinct contact_id) from window_rows),
    (select count(*) from outbound),
    (select count(*) from outbound where item->>'content' ~* '(https?://|www[.])'),
    (select coalesce(sum(occurrences - 1), 0) from (
      select count(*) occurrences from outbound
      where item->>'delivery'='accepted' and nullif(item->>'key','') is not null
      group by contact_id, item->>'key' having count(*) > 1
    ) duplicates),
    (select count(*) from outbound where item->>'delivery' is distinct from 'accepted')
  into thread_count, outbound_count, exposed_link_count, duplicate_count, unknown_count;

  select count(*), count(*) filter (
    where event_kind='tag' and meta->>'actor'='dot'
      and meta->>'source_event' in ('get_prephub_status', 'late_reply')
      and meta->>'callback_error'='true' and coalesce(meta->>'pilot','false') <> 'true'
  ) into qc_count,qc_failure_count
  from private.dot_qc_events where occurred_at>=started_at and occurred_at<p_end;

  if outbound_count > 0 or qc_failure_count > 0 then
    score := greatest(1,10 - exposed_link_count - 3 * duplicate_count - 2 * unknown_count - 3 * qc_failure_count);
  end if;

  summary := format(
    'Millie, 3 hours. %s. %s saved threads, %s replies, %s Dot QC receipts. %s written URLs, %s duplicate receipts, %s unconfirmed deliveries, %s callback failures.',
    coalesce(score::text || '/10 on recorded checks', 'Unscored'), thread_count, outbound_count,
    qc_count, exposed_link_count, duplicate_count, unknown_count, qc_failure_count
  );
  details := summary || ' Full inbox coverage, exact wording, per-turn matching, named buttons and mobile rendering require an inbox or test-account review.';
  insert into private.doug_worker_tickets (
    source, source_event, lane, request, state, progress, evidence, route_category, assigned_agent, route_reason
  ) values (
    'lifestyle', window_key, 'nova', 'Millie three-hour ManyChat audit',
    'completed', summary, details, 'instagram', 'millie', 'Helix scheduled the ManyChat conversation audit.'
  ) returning id into ticket;
  insert into private.doug_agent_dialogue (ticket_id,message_id,agent_id,sent_at,reply,replied_at)
  values(ticket,gen_random_uuid(),'millie',now(),details,now());
  insert into private.doug_agent_reports (agent_id,status,task,last_report,reported_at)
  values ('millie','idle','Three-hour ManyChat audit',summary,now())
  on conflict (agent_id) do update set last_report=excluded.last_report, reported_at=excluded.reported_at;
  insert into public.doug_business_alerts(event_key,kind,source,summary,next_step,sms_status)
  values (window_key,'completed','Millie',left(summary,240),
    'See Agents for evidence and coverage. Dot handles urgent delivery alarms.', 'logged')
  on conflict (event_key) do nothing;
  perform private.lifestyle_agents_publish();
  return jsonb_build_object('status','completed','ticket_id',ticket,'score',score);
end;
$audit$;

revoke all on function public.doug_millie_audit(text,timestamptz) from public, anon, authenticated;
grant execute on function public.doug_millie_audit(text,timestamptz) to service_role;
notify pgrst, 'reload schema';
