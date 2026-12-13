create table private.doug_agent_skill_sheets (
  agent_id text primary key,
  title text not null,
  skills text not null,
  route_category text,
  worker_lane text,
  routing_terms text[] not null default '{}',
  priority integer not null default 0
);
alter table private.doug_agent_skill_sheets enable row level security;

insert into private.doug_agent_skill_sheets (agent_id,title,skills,route_category,worker_lane,routing_terms,priority)
values
  ('helix','Commander / Work Router','Receives verified owner orders, classifies work, assigns agents, and tracks the handoff.',null,null,'{}',0),
  ('render-agent','DPA Software Engineer','Builds DPA Help Center changes, opens GitHub pull requests, and follows production approval gates.','dpa','gate','{"website","landing page","dpa","prephub"}',0),
  ('dispatcher','Dispatch Coordinator','Reviews unclassified requests and coordinates PREPHUB worker handoffs.','review','gate','{"triage","dispatcher"}',0),
  ('approvals','Approval Workflow Specialist','Presents owner decisions and tracks approval continuations.','approvals','iris','{"approval","approvals","yes no"}',0),
  ('prove','Automation Test Engineer','Checks unattended Render claims, pull requests, and continuations against real receipts.',null,null,'{}',0),
  ('agents-tab','Agent Operations Engineer','Builds the Lifestyle 6 Agents view, status feed, routing display, and diagnostics.','lifestyle','mason','{"agents tab","agent dashboard","agent status"}',10),
  ('mason','Lifestyle 6 Application Engineer','Maintains dashboard navigation, application interfaces, and Lifestyle 6 tooling.','lifestyle','mason','{"lifestyle 6","dashboard","vision board"}',0),
  ('nova','Instagram Release Coordinator','Coordinates Instagram pilot releases and checks that proposed changes are ready for review.',null,null,'{}',0),
  ('cody','ManyChat & Dot Engineer','Builds and tests ManyChat integrations, fixes Dot behavior, and verifies Instagram DM routing with the simulator.','instagram','nova','{"manychat","cody","simulator","debug","fix","build","test","engineer"}',10),
  ('iris','PREPHUB Intake Specialist','Reviews intake records and supports approval and buyer-readiness workflows.',null,null,'{}',0),
  ('dex','Data Operations Specialist','Investigates data, prepares exports, and maintains deal-pipeline records.','data','dex','{"data","database","export","csv","reporting"}',0),
  ('ledger','Billing & Alerts Specialist','Handles operational alerts, billing records, and partner invoicing workflows.',null,null,'{}',0),
  ('gate','Release Assurance Specialist','Checks release prerequisites and records verification evidence.',null,null,'{}',0),
  ('daisy','Personal Assistant','Answers Lifestyle 6 questions, collects call details, and tracks owner call requests.','calls','daisy','{"daisy","call","calls","callback"}',0),
  ('dot','Instagram Conversation Assistant','Handles Instagram direct-message conversations and records lead activity.','instagram','nova','{"dot","dm","dms","instagram","reply","conversation"}',0),
  ('mr-auditor','Quality Auditor','Reviews completed agent work against Doug’s instructions, records audit scores, and identifies rework.','review','gate','{"mr auditor","quality audit","audit completed","audit agent"}',10),
  ('launcher','Scheduled Runtime Operator','Runs the scheduled Supabase launcher and records its invocation outcomes.',null,null,'{}',0),
  ('nudges','Follow-up Automation Specialist','Reviews scheduled Instagram pilot follow-ups.',null,null,'{}',0),
  ('lead-capture','Lead Intake Monitor','Tracks failed lead-capture receipts and intake alerts.',null,null,'{}',0),
  ('auditor','PREPHUB Outreach Auditor','Checks engaged PREPHUB leads for missing outreach records.',null,null,'{}',0),
  ('contacts','Contacts Integration Specialist','Refreshes the private Google Contacts address book and records sync outcomes.','data','dex','{"google contacts","sync contacts"}',10),
  ('autopilot','PREPHUB Workflow Operator','Coordinates scheduled PREPHUB follow-up work.',null,null,'{}',0),
  ('invoices','Partner Billing Coordinator','Builds scheduled weekly partner invoice drafts.',null,null,'{}',0);

alter table private.doug_worker_tickets add column route_reason text;

create or replace function private.doug_helix_assign_ticket()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  baseline record;
  chosen record;
begin
  select * into baseline from private.doug_helix_route(new.request);
  select skill.agent_id, skill.title, skill.worker_lane, matched.term into chosen
  from private.doug_agent_skill_sheets skill
  left join lateral (
    select term
    from unnest(skill.routing_terms) term
    where (' ' || regexp_replace(lower(new.request),'[^[:alnum:]]+',' ','g') || ' ') like '% ' || term || ' %'
    order by length(term) desc
    limit 1
  ) matched on true
  where (
    skill.route_category = baseline.category
    or (baseline.category = 'review' and skill.agent_id = 'cody' and matched.term = 'cody')
  ) and (matched.term is not null or skill.agent_id = baseline.agent)
  order by case when skill.agent_id = baseline.agent and baseline.agent = 'contacts' then 0 else 1 end,
    case when matched.term is null then 1 else 0 end, skill.priority desc, skill.agent_id
  limit 1;

  new.route_category := case when chosen.agent_id = 'cody' then 'instagram' else baseline.category end;
  new.assigned_agent := coalesce(chosen.agent_id, baseline.agent);
  new.lane := coalesce(chosen.worker_lane, baseline.worker_lane);
  new.route_reason := case
    when chosen.term is not null then format('Matched “%s” to the %s skill sheet.', chosen.term, chosen.title)
    when baseline.category = 'review' then 'The request needs a routing review.'
    when chosen.title is not null then format('Matched the %s work category to the %s skill sheet.', baseline.category, chosen.title)
    else format('Matched the %s work category.',baseline.category)
  end;
  return new;
end;
$$;

create function private.lifestyle_agents_skill_roster()
returns jsonb
language sql stable
set search_path = ''
as $$
  select jsonb_agg(a || jsonb_build_object(
      'name', case when a->>'id' = 'nova' then 'Nova' else a->>'name' end,
      'title', coalesce(sheet.title,a->>'role'),
      'skill_sheet', sheet.skills,
      'task', coalesce(a->>'task', ticket.request),
      'active', (a->>'active')::boolean or ticket.request is not null,
      'assigned_to', coalesce(a->>'assigned_to',case when ticket.request is not null then a->>'name' end),
      'route_category', coalesce(a->>'route_category',ticket.route_category),
      'assignment_task', ticket.request,
      'route_reason', ticket.route_reason,
      'reported_at', coalesce(a->>'reported_at',ticket.updated_at::text)
    ) order by ordinality)
  from jsonb_array_elements(public.lifestyle_agents_owner_feed()->'agents') with ordinality as agents(a, ordinality)
  left join private.doug_agent_skill_sheets sheet on sheet.agent_id = a->>'id'
  left join lateral (
    select t.route_reason,t.request,t.route_category,t.updated_at from private.doug_worker_tickets t
    where t.route_reason is not null
      and (
        (t.request = a->>'task' and (t.assigned_agent = a->>'id' or a->>'id' = 'helix'))
        or (t.assigned_agent = a->>'id'
          and t.state in ('queued','running','awaiting_approval','blocked'))
      )
    order by t.updated_at desc limit 1
  ) ticket on true;
$$;

create or replace function private.lifestyle_agents_publish()
returns bigint
language sql
set search_path = ''
as $$
  with reports as (
    select jsonb_agg(a || jsonb_build_object(
      'last_moved_at', coalesce(a->>'reported_at', a->>'started_at'),
      'status_line', case a->>'status'
        when 'waiting_on_doug' then 'I’m waiting on Doug before I can continue.'
        when 'working' then 'I’m working on this now.'
        when 'blocked' then case when (a->>'active')::boolean then 'I’m blocked on this assignment.' else 'I don’t have an active assignment or a current status report.' end
        else case
          when a->>'id' = 'mr-auditor' then 'Nothing to audit right now.'
          when (a->>'active')::boolean then 'I have an assignment and am waiting for a worker to start.'
          else 'I’m available for an assignment.'
        end
      end,
      'audits_today', case when a->>'id' = 'mr-auditor' then (
        select count(*) from private.doug_agent_completion_audits
        where completed_at >= date_trunc('day', now(), 'America/New_York')
      ) end
    ) order by ordinality) as agents
    from jsonb_array_elements(private.lifestyle_agents_skill_roster()) with ordinality as data(a, ordinality)
  )
  select net.http_post(
    url := 'https://lifestylesix.com/api/internal/agents-status',
    headers := jsonb_build_object('Authorization','Bearer ' || key.decrypted_secret,'Content-Type','application/json'),
    body := jsonb_build_object('agents', reports.agents, 'source_time', floor(extract(epoch from clock_timestamp())*1000)::bigint),
    timeout_milliseconds := 15000
  )
  from vault.decrypted_secrets key cross join reports where key.name='lifestyle_agents_status_push';
$$;
