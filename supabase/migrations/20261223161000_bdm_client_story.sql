-- Everything one BDM client has done, in order, read from the records the system already keeps. Read-only.
-- No scores behind the percent, no message words, no document names and no application answers are included.
create or replace function public.bdm_story(p_team uuid, p_agent uuid default null) returns jsonb
language sql stable security definer set search_path to '' as $$
  with mine as materialized (
    select c.*, l.email, l.current_readiness_score as pct from public.bdm_clients c
    join public.prephub_leads l on l.id = c.lead_id left join public.lead_operations o on o.lead_id = c.lead_id
    where c.workspace_id = p_team and o.deleted_at is null and o.purging_at is null
      and (p_agent is null or c.agent_id = p_agent or c.picked_id = p_agent)
  ), cards as materialized ( -- the same person in the calling team's CRM
    select distinct m.lead_id, w.id as card from mine m join public.ws_leads w on lower(w.email) = lower(m.email)
    union select m.lead_id, b.lead_id from mine m join public.ws_bookings b on b.source_ref = m.lead_id::text where b.lead_id is not null
  ), ev as (
    select lead_id, came_at as t, 'in' as k, null::timestamptz as at, null::text as x from mine
    union all select m.lead_id, s.started_at, 'start', null, null from mine m join public.bdm_started s on s.workspace_id = m.workspace_id and s.email = lower(m.email) and s.finished_at is not null
    -- Once a day is enough for things people do over and over.
    union all select a.lead_id, min(a.occurred_at), 'a' || a.action, null, null from public.manager_prephub_activity a join mine m on m.lead_id = a.lead_id
      where a.action in (1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 15, 16) and a.occurred_at <= now() group by a.lead_id, a.action, (a.occurred_at at time zone 'America/New_York')::date
    union all select p.lead_id, min(p.seen_at), 'tab', null, p.tab from public.prephub_page_presence p join mine m on m.lead_id = p.lead_id
      where p.tab in ('credit', 'income', 'employment', 'taxes', 'documents') group by p.lead_id, p.tab, (p.seen_at at time zone 'America/New_York')::date
    union all select p.lead_id, p.completed_at, 'task', null, p.task_key from public.preparation_tasks p join mine m on m.lead_id = p.lead_id where p.completed and p.completed_at is not null
    union all select m.lead_id, b.created_at, 'book', b.starts_at, coalesce(nullif(w.owner_name, ''), w.company, w.name) from mine m join public.ws_bookings b on b.source_ref = m.lead_id::text join public.ws_workspaces w on w.id = b.workspace_id
    union all select m.lead_id, b.canceled_at, 'cancel', b.starts_at, w.owner_name from mine m join public.ws_bookings b on b.source_ref = m.lead_id::text join public.ws_workspaces w on w.id = b.workspace_id where b.status = 'canceled' and b.canceled_at is not null
    union all select c.lead_id, k.started_at, case when k.connected_at is null then 'rang' else 'talked' end, null, coalesce(nullif(w.owner_name, ''), w.company, w.name) from cards c join public.ws_calls k on k.lead_id = c.card join public.ws_workspaces w on w.id = k.workspace_id where k.started_at is not null
    union all select c.lead_id, q.completed_at, 'step', null, s.label from cards c join public.ws_lead_step_progress q on q.lead_id = c.card join public.ws_pipeline_steps s on s.id = q.step_id
      where s.label in ('Picked up', 'Link sent', 'Report collected', 'Report reviewed', 'Payment', 'Signs agreement')
    union all select m.lead_id, d.booked_at, 'book', d.slot, 'Doug' from mine m join private.doug_live_bookings d on d.lead_id = m.lead_id
    union all select m.lead_id, d.completed_at, 'talked', null, 'Doug' from mine m join private.doug_live_bookings d on d.lead_id = m.lead_id where d.completed_at is not null
    union all select m.lead_id, v.t, v.k, null, null from mine m cross join lateral (values (case when m.started_in <> 'ready' then m.ready_at end, 'ready'), (m.app_at, 'app'), (m.approved_at, 'appr'), (m.showing_at, 'show'), (m.contract_at, 'contract'), (m.closed_at, 'closed')) v(t, k) where v.t is not null
  )
  select coalesce(jsonb_object_agg(m.lead_id, jsonb_build_object('pct', m.pct, 'ev', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('t', e.t, 'k', e.k, 'at', e.at, 'x', e.x)) order by e.t) from (
    select * from ev where ev.lead_id = m.lead_id and (ev.t >= m.came_at - interval '10 minutes' or ev.k = 'start') order by ev.t desc limit 60) e), '[]'::jsonb))), '{}'::jsonb) from mine m
$$;
revoke all on function public.bdm_story(uuid, uuid) from public, anon, authenticated;
grant execute on function public.bdm_story(uuid, uuid) to service_role;
