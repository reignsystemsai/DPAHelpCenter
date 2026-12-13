alter table private.doug_worker_tickets
  add column route_category text check (route_category in ('lifestyle','dpa','instagram','calls','approvals','data','review')),
  add column assigned_agent text check (assigned_agent ~ '^[a-z][a-z0-9-]{1,63}$'),
  drop constraint doug_worker_tickets_lane_check,
  add constraint doug_worker_tickets_lane_check
    check (lane in ('mason','nova','iris','dex','ledger','gate','daisy'));

create function private.doug_helix_route(request text)
returns table(category text, agent text, worker_lane text)
language sql immutable
set search_path = ''
as $$
  select route.category,
    case route.category
      when 'lifestyle' then 'mason'
      when 'dpa' then 'render-agent'
      when 'instagram' then 'dot'
      when 'calls' then 'daisy'
      when 'approvals' then 'approvals'
      when 'data' then case when request ~* '\m(google contacts|sync contacts)\M' then 'contacts' else 'dex' end
      else 'dispatcher'
    end,
    case route.category
      when 'lifestyle' then 'mason'
      when 'instagram' then 'nova'
      when 'calls' then 'daisy'
      when 'approvals' then 'iris'
      when 'data' then 'dex'
      else 'gate'
    end
  from (
    select case
      when request ~* '^\s*((please|helix)[ ,:]+)*(review|list|show|check|fix|update|queue|open|send|status of)\s+(doug.s\s+|pending\s+|the\s+)*approvals?\M'
        or request ~* '\m(approval worker|approval texts?|approval queue)\M|#319\M' then 'approvals'
      when request ~* '\m(google contacts|sync contacts|sync data|data export|database|supabase|reporting|csv|audit data)\M' then 'data'
      when request ~* '\m(lifestyle[ -]?(6|six)|agents tab|vision board)\M' then 'lifestyle'
      when request ~* '\m(instagram|manychat|dot(-v[0-9]+)?|instagram dms?)\M' then 'instagram'
      when request ~* '\m(daisy|callback|outbound calls?|inbound calls?|call scripts?|phone calls?)\M' then 'calls'
      when request ~* '\m(dpa([ -]?help[ -]?center)?|prep[ -]?hub|down payment assistance|website|landing page)\M' then 'dpa'
      else 'review'
    end as category
  ) route;
$$;

create function private.doug_helix_assign_ticket()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  select category,agent,worker_lane into new.route_category,new.assigned_agent,new.lane
  from private.doug_helix_route(new.request);
  return new;
end;
$$;

create trigger doug_helix_assign_ticket
before insert on private.doug_worker_tickets
for each row
when (new.lane = 'gate' and (new.source in ('sms','voice') or
  (new.source = 'lifestyle' and new.source_event like 'helix:%')))
execute function private.doug_helix_assign_ticket();

create or replace function private.doug_worker_ticket_intake(
  p_source text, p_event text, p_lane text, p_request text
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare ticket private.doug_worker_tickets;
begin
  insert into private.doug_worker_tickets(source, source_event, lane, request)
    values (p_source, p_event, p_lane, btrim(p_request))
    on conflict (source, source_event) do nothing returning * into ticket;
  if ticket.id is null then
    select * into strict ticket from private.doug_worker_tickets
    where source = p_source and source_event = p_event;
    if ticket.request is distinct from btrim(p_request) or
      (ticket.lane is distinct from p_lane and
        not coalesce(p_lane = 'gate' and ticket.assigned_agent is not null, false)) then
      raise exception 'Source event is bound to a different task' using errcode = '23505';
    end if;
  end if;
  return ticket.id;
end;
$$;

create or replace view private.doug_live_agents as
with roster(id,name,role,avatar,team,cron_name) as (
  values
    ('helix','Helix','Commander · receives and routes owner orders','🧭','Command',null),
    ('render-agent','Render Agent','DPA website builder · dpa-worker-launcher','👩🏽‍💻','Command',null),
    ('dispatcher','Dispatcher','Worker Queue Status · PREPHUB coordination','👨🏾‍💼','Command',null),
    ('approvals','Approvals','Doug YES/NO requests and continuations','📋','Command',null),
    ('prove','Prove Agent Queue Works','Verifies unattended builds and continuations','🔍','Command',null),
    ('agents-tab','Agents Tab','Lifestyle 6 agent dashboard','🖥️','Command',null),
    ('mason','Mason','Lifestyle 6 and DPA interface work','🛠️','Dispatcher helpers',null),
    ('nova','Nova','Instagram and Dot work','✨','Dispatcher helpers',null),
    ('iris','Iris','Intake and approval work','📝','Dispatcher helpers',null),
    ('dex','Dex','Deal pipeline and data work','🗂️','Dispatcher helpers',null),
    ('ledger','Ledger','Business alerts and billing','📒','Dispatcher helpers',null),
    ('gate','Gate','Release checks and owner intake','🔐','Dispatcher helpers',null),
    ('daisy','Daisy','Lifestyle 6 assistant and calls','🌼','Assistants','daisy-callback-daily-reconcile'),
    ('dot','Dot','Instagram DMs','💬','Assistants','prephub-dot-pilot-inbox-sweep'),
    ('launcher','Launcher','Supabase worker launcher schedule','⚙️','Scheduled jobs','doug-worker-launcher-30m'),
    ('nudges','Nudges','Instagram pilot follow-up reviews','🔔','Scheduled jobs','doug-worker-launcher-30m'),
    ('lead-capture','Lead Capture Alert','Lead capture and upload alerts','📨','Scheduled jobs',null),
    ('auditor','Auditor','PREPHUB engaged-lead outreach audit','🔎','Scheduled jobs','prephub-engaged-outreach-audit'),
    ('contacts','Contacts Sync','Google Contacts refresh','📇','Scheduled jobs','lifestyle-google-contacts-sync'),
    ('autopilot','Autopilot','PREPHUB scheduled follow-up coordinator','⏱️','Scheduled jobs','prephub-autopilot'),
    ('invoices','Invoice Drafts','Weekly partner invoice drafts','🧾','Scheduled jobs','prephub-partner-invoice-drafts')
), tickets as (
  select t.id, t.request, t.lane, t.source, t.source_event, t.progress, t.state, t.created_at, t.updated_at, t.route_category, t.assigned_agent,
    case
      when t.state = 'running' and t.lease_until > now() then 'working'
      when t.state = 'running' then 'blocked'
      when t.state = 'awaiting_approval' and a.decision is null and a.expires_at > now() then 'waiting_on_doug'
      when t.state in ('blocked','failed') then 'blocked'
      when t.state = 'awaiting_approval' and a.decision is null then 'blocked'
      else 'idle'
    end as status,
    coalesce(r.ran_at, case when t.state = 'running' then t.updated_at end) as started_at,
    r.id is not null as render_claimed
  from private.doug_worker_tickets t
  left join private.doug_approvals a on a.id = t.approval_id
  left join lateral (
    select id, ran_at from private.doug_worker_runs
    where ticket_id = t.id and mode = 'launcher' order by ran_at desc limit 1
  ) r on true
)
select a.id,a.name,a.role,a.avatar,a.team as "group",
  case
    when a.id = 'approvals' and q.summary is not null then 'waiting_on_doug'
    when a.id = 'daisy' and calls.updated_at is not null then 'waiting_on_doug'
    when report.status in ('working','waiting_on_doug') and report.reported_at < now() - interval '2 hours' then 'blocked'
    when report.status is not null then report.status
    when t.status is not null then t.status
    when a.id = 'render-agent' and runtime.result is not null then
      case when runtime.ran_at < now() - interval '75 minutes' or runtime.result in ('blocked','failed') then 'blocked' else 'idle' end
    when c.active = false or job.status = 'failed' then 'blocked'
    when job.status in ('running','starting','connecting','sending') and job.end_time is null then 'working'
    when c.active and job.end_time is not null then 'idle'
    when a.id = 'lead-capture' and alert.created_at is not null then 'idle'
    when a.id = 'approvals' and notice.resolved_at is not null then 'idle'
    else 'blocked'
  end as status,
  coalesce(
    case when a.id = 'approvals' then q.summary end,
    case when a.id = 'daisy' and calls.updated_at is not null then 'Confirm call details' end,
    report.task,
    case when t.state in ('queued','running','awaiting_approval','blocked','failed') then t.request end,
    case when job.status = 'running' and job.end_time is null then a.role end
  ) as task,
  coalesce(report.started_at, t.started_at, job.start_time) as started_at,
  report.estimated_finish_at,
  case
    when a.id = 'approvals' and q.summary is not null then 'An approval is open.'
    when a.id = 'daisy' and calls.updated_at is not null then 'Daisy is waiting for call details.'
    when report.status in ('working','waiting_on_doug') and report.reported_at < now() - interval '2 hours' then 'Status update overdue. ' || report.last_report
    when report.last_report is not null then report.last_report
    when t.id is not null then coalesce(nullif(t.progress,''), case when t.state = 'queued' then 'Assigned and waiting for a worker claim.' else initcap(replace(t.state,'_',' ')) end)
    when a.id = 'render-agent' and runtime.result is not null then 'Latest launcher run: ' || runtime.result
    when c.active = false then 'Schedule is paused.'
    when a.id = 'dot' and dot.last_dm_at is not null then 'Most recent Instagram DM recorded.'
    when a.id = 'lead-capture' and alert.created_at is not null then 'Latest lead-capture failure receipt recorded.'
    when a.id = 'approvals' and notice.resolved_at is not null then 'Latest notice: ' || coalesce(notice.outcome,'resolved')
    when job.status is not null then 'Latest schedule invocation: ' || job.status
    else 'No live status report connected.'
  end as last_report,
  coalesce(q.created_at,calls.updated_at,report.reported_at,t.updated_at,runtime.ran_at,
    dot.last_dm_at,alert.created_at,notice.resolved_at,job.end_time,job.start_time) as reported_at,
  case when t.state in ('queued','running','awaiting_approval','blocked','failed') then assigned.name end as assigned_to,
  case when t.state in ('queued','running','awaiting_approval','blocked','failed') then t.route_category end as route_category
from roster a
left join private.doug_agent_reports report on report.agent_id = a.id
left join lateral (
  select t.* from tickets t
  where (a.id = 'helix' and (t.source in ('sms','voice') or t.source_event like 'helix:%'))
    or (a.id = 'render-agent' and t.render_claimed)
    or a.id = t.assigned_agent
    or (t.assigned_agent is null and a.id = t.lane and a.id in ('mason','nova','iris','dex','ledger','gate'))
    or (a.id = 'contacts' and t.request ~* '\mgoogle contacts\M')
  order by case
    when t.status = 'working' then 0
    when t.status = 'waiting_on_doug' then 1
    when t.state = 'queued' then 2
    else 3 end, t.updated_at desc
  limit 1
) t on true
left join roster assigned on assigned.id = t.assigned_agent
left join lateral (
  select summary,created_at from private.doug_approvals
  where a.id = 'approvals' and decision is null and expires_at > now()
  order by created_at limit 1
) q on true
left join lateral (
  select resolved_at,outcome from private.doug_approval_notices
  where a.id = 'approvals' and resolved_at is not null order by resolved_at desc limit 1
) notice on true
left join lateral (
  select updated_at from public.daisy_owner_call_requests
  where a.id = 'daisy' and status = 'awaiting_details' and expires_at > now()
  order by updated_at desc limit 1
) calls on true
left join lateral (
  select last_dm_at from public.prephub_dot_ig_agent_thread
  where a.id = 'dot' and last_dm_at is not null order by last_dm_at desc limit 1
) dot on true
left join lateral (
  select received_at as created_at from private.prephub_intake_receipts
  where a.id = 'lead-capture' and failure_code is not null
  order by received_at desc limit 1
) alert on true
left join lateral (
  select result,ran_at from private.doug_worker_runs
  where a.id = 'render-agent' and mode = 'launcher' order by ran_at desc limit 1
) runtime on true
left join cron.job c on c.jobname = a.cron_name
left join lateral (
  select status,start_time,end_time from cron.job_run_details
  where jobid = c.jobid order by runid desc limit 1
) job on true;
