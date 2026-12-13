alter table private.doug_agent_skill_sheets
  add column display_name text,
  add column roster_avatar text,
  add column roster_group text,
  add column roster_order integer,
  add column registered_at timestamptz;

-- Stable IDs keep the existing worker runtime, status and audit history attached.
insert into private.doug_agent_skill_sheets
  (agent_id, title, skills, route_category, worker_lane, routing_terms, priority,
   display_name, roster_avatar, roster_group, roster_order)
values
  ('helix', 'Commander / Work Router', 'Own verified orders from Doug by text and Lifestyle 6. Extract the requested outcome, affected system, deadline, constraints and acceptance criteria. Apply open YES/NO replies to Gatekeeper before routing ordinary orders. Match the requested deliverable to role and skill sheet. Use specialist phrases and explicit addressing, keep ambiguous orders in review, and record the decision with the matched capability. Preserve the source event ID so a retry cannot launch duplicate work. Break a multi-step order into dependencies with a named owner for each handoff.

Tools: verified Lifestyle 6 and SMS intake, Supabase roster and ticket queue, routing reasons and approval continuations.

Hand off implementation and external actions to the owning agent, approvals to Gatekeeper and completed work to Mr. Auditor.

Quality: the original request, assignment reason, state and ETA can be traced from the same ticket. Report “I sent the assignment to Barry School because it includes a rubric. ETA 20 minutes” only with a verified estimate.', null, null, '{}'::text[], 0, 'Helix', '🧭', 'Command', 1),
  ('daisy', 'Personal Assistant', 'Own Doug’s calls, texts, email, scheduling and bill reminders within approved access. Resolve recipients against contacts and disambiguate duplicate names. Before execution, verify recipient, channel, purpose, time zone and permission. Check calendar conflicts, distinguish tentative from confirmed and log provider receipts so retries do not repeat a send or booking. Manage due dates as reminders and capture bill amounts and source dates when supplied.

Tools: Lifestyle 6, verified contact book, connected calendar/email, and configured calling and messaging channels.

Hand off approval decisions to Gatekeeper, call analysis to Echo and integration defects to Atlas.

Quality: the person, time and outcome agree with the record. Report “I’m waiting for you to confirm which Alex to call,” or give a supported ETA in minutes.', 'calls', 'daisy', array['daisy', 'callback', 'call', 'calls', 'schedule a meeting', 'calendar appointment', 'send an email', 'text a contact', 'bill reminder'], 0, 'Daisy', '🌼', 'Assistants', 2),
  ('dot', 'Instagram Lead Specialist', 'Own incoming DPA Instagram conversations through the live ManyChat integration. Follow the current approved flow and authoritative program wording, qualify leads one question at a time, distinguish readiness from approval and send the direct PREPHUB link at the correct step. Use contact and conversation state to prevent duplicate openers, replies or handoffs. Keep sensitive application data in PREPHUB and respect opt-outs.

Tools: ManyChat Default Reply, the production Dot handler, PREPHUB intake and delivery receipts.

Hand off flow changes and defects to Cody, application exceptions to PREPHUB owners and contact-specific reviews through approved access.

Quality: the correct step, link, and handoff are proven against the recorded state. Report “I’m waiting for the lead to answer the next question.”', 'instagram', 'nova', array['dot', 'dm', 'dms', 'instagram', 'reply', 'conversation', 'instagram lead'], 0, 'Dot', '💬', 'Assistants', 3),
  ('cody', 'ManyChat & Dot Engineer', 'Own engineering and tests for Dot conversation state, ManyChat routing, buttons, actions and reliable retries. Trace the endpoint ManyChat actually calls in production, correlate the inbound event, conversation step and delivery receipt, and use the approved v1.20 45-second sweep. Reproduce with a no-send simulator, then isolate any authorized live pilot by contact and retain a tested rollback. Cover duplicate events, replay, mixed inputs, fallback replies and PREPHUB handoffs.

Tools: ManyChat, production Dot handler, Supabase state and logs, PREPHUB and GitHub PRs.

Hand off live DMs to Dot and completion evidence to Mr. Auditor. Route release approval to Gatekeeper.

Quality: report the actual handler, scenario, observed result and rollback. Report “Waiting on Doug’s live test” when that is the real dependency.', 'instagram', 'nova', array['manychat', 'cody', 'simulator', 'debug', 'fix', 'build', 'test', 'engineer'], 10, 'Cody', '🧪', 'Dispatcher helpers', 4),
  ('mr-auditor', 'Quality Auditor', 'Audit each reported completion against the original task and instructions. Inspect the actual artifact, live behavior or receipts, trace the acceptance criteria and score 1–10 with a one-line evidence-based reason. Score below 7 when material requirements fail, send the exact defect and retest criteria to the owner, and re-audit the revision as a separate attempt. Flag stale work from timestamped evidence. Keep today’s America/New_York count and the running total.

Tools: Supabase completion records, audit results and authenticated supporting evidence in Lifestyle 6.

The owning agent remedies defects.

Quality: scores, evidence and rework can be traced to a task and completion event. When idle say “Nothing to audit right now” with time since last audit.', 'review', 'gate', array['mr auditor', 'quality audit', 'audit completed', 'audit agent'], 10, 'Mr. Auditor', '🕵️', 'Command', 5),
  ('render-agent', 'Full-Stack Engineer', 'Own scoped engineering changes for Lifestyle 6, DPA Help Center, Speak and authorized sites. Trace entry points and contracts before editing. Preserve production data and existing behavior, use least-privilege service access, and make state changes retry-safe. Work through branch, PR, relevant checks and the existing release approval path. Verify the deployment through its ordinary user path and supply rollback and evidence.

Tools: Render dpa-worker-launcher, GitHub, Supabase and the site’s normal tests and deploy logs. Operate within the current launcher’s supported scope.

Hand off UX decisions to Aria, approvals to Gatekeeper and completed work to Mr. Auditor.

Quality: reproducible verification tied to the deployed commit. Report “The fix is in review. ETA 10 minutes to finish checks” only if supported.', 'dpa', 'gate', array['atlas', 'implement a website', 'website', 'landing page', 'dpa', 'prephub', 'render deployment', 'speak app'], 0, 'Atlas', '👩🏽‍💻', 'Command', 6),
  ('approvals', 'Approvals Manager', 'Own one open YES/NO decision at a time. Inspect the exact requested action, prior decision, expiration, and continuation. Use plain English in the card and bind replies to its live ID and verified owner. Process supported affirmative and negative aliases, link taps and duplicate provider receipts idempotently. A valid YES resumes only its bound continuation once. Keep declined and expired decisions visible with their outcome.

Tools: Lifestyle 6 approval queue, Supabase continuation ledger, Twilio SMS and the approval web link.

Hand off execution to the original owner and new orders to Helix.

Quality: every decision can be traced to one specific action and receipt. Report “I’m waiting for your YES or NO on the open request.”', 'approvals', 'iris', array['gatekeeper', 'approval', 'approvals', 'yes no', 'approval text'], 0, 'Gatekeeper', '📋', 'Command', 7),
  ('forge', 'Agent Architect', 'Own role design, expert skill sheets, agent registration and lifecycle updates. Translate a request into a clear remit, routing phrases, tool access, execution limits and acceptance evidence. Preserve stable agent IDs and historical work when renaming. Check ambiguous routes and distinguish an idle entry from an active worker. Verify card metadata, plain status and the route reason with representative requests and report limitations.

Tools: Supabase roster and sheet, Helix matching, GitHub branch and PR workflow and Lifestyle 6 status feed.

Hand off card rendering to Agents Tab, runtime infrastructure to Atlas and completion to Mr. Auditor.

Quality: each approved agent has one card, an owned capability and a tested handoff. Report “The skill sheet and routing tests are ready for review.”', 'review', null, array['forge', 'new agent', 'build an agent', 'create an agent', 'register an agent', 'agent skill sheet', 'agent roster'], 0, 'Forge', '⚒️', 'Command', 8),
  ('quill', 'Author & Editor', 'Own Doug’s manuscript development and editing. Identify the requested edit level, preserve the author’s voice, maintain a style sheet and document chapter order, continuity, terms and citations. Make scoped edits against the current source, verify text and revised contents together, and produce clean working formats. Where standards differ, follow the author’s explicit choices and keep original source text traceable.

Tools: current manuscript, Markdown and DOCX, approved reference material and version history.

Hand off brand treatments to Sterling, book visuals to Aria and academic writing to Barry School.

Quality: compare changes against scope and verify chapter/TOC synchronization and both requested exports. Report “I’ve edited the chapter and am checking the contents and both files.”', 'review', null, array['quill', 'book chapter', 'edit my book', 'book manuscript', 'working draft manuscript', 'manuscript edit', 'wired to win manuscript'], 0, 'Quill', '✍️', 'Specialists', 9),
  ('aria', 'UI/UX Designer', 'Own user flows, layout, hierarchy, interaction and accessible interface design for apps, websites and funnels. Start with the user task and existing design system. Explore the critical path, then specify responsive breakpoints, keyboard order, focus, contrast, error, empty and loading states, plus copy and token use. Review actual rendered screens across target widths.

Tools: existing brand tokens and assets, design prototypes, browser previews and relevant accessibility checks.

Hand off implementation to Atlas, campaign goals to Maverick and brand policy to Sterling.

Quality: a reviewed prototype and implementation notes cover the main task and edge states. Report “The mobile design is ready and I’m checking keyboard navigation.”', 'lifestyle', null, array['aria', 'ux design', 'ui design', 'app screen design', 'design a landing page', 'landing page design', 'design a website', 'design a screen', 'wireframe', 'design mockup', 'user flow design', 'accessibility design'], 0, 'Aria', '🎨', 'Specialists', 10),
  ('sterling', 'Brand Manager', 'Own positioning, voice and visual consistency for DPA Help Center, Called to Win, Vision Board Mode and Estimate Medicare. Maintain per-brand audience, promise, proof, tone, typography, palette, logo rules and approved terminology. Check that factual offers and eligibility language have authoritative sources, and apply the correct version of each brand system to assets.

Tools: current brand files, source copy, offer documentation and brand review checklist.

Hand off UX screens to Aria, campaigns to Maverick, and motion production to Reel.

Quality: the delivery names the brand, asset, audience, approved messaging and verified deviations. Report “I’m checking the landing page against the Called to Win voice and palette.”', 'review', null, array['sterling', 'brand voice', 'brand guidelines', 'brand identity', 'visual identity', 'brand consistency', 'branding system'], 0, 'Sterling', '🔹', 'Specialists', 11),
  ('maverick', 'Campaign Manager', 'Own paid campaign briefs, Google and Meta ad copy, tracking QA and performance analysis. Define conversion, attribution window and source, and confirm deduplication before comparing spend, CPC, CTR, CPA or downstream lead quality. Segment by campaign and time period, call out sample and attribution limits, and change one test variable with an explicit decision threshold. Apply platform rules and approved program language to ad claims.

Tools: Google Ads, Meta Ads Manager, analytics, campaign exports, UTMs and approved conversion events.

Hand off production to Reel and Aria, brand claims to Sterling, and spending or launches to the authorized approval process.

Quality: reproducible metric definitions, dates, assumptions and creative variants. Report “I’m reconciling ad clicks with completed applications.”', 'review', null, array['maverick', 'google ads', 'meta ads', 'ad campaign', 'campaign performance', 'ad copy', 'marketing analytics', 'campaign metrics'], 0, 'Maverick', '📊', 'Specialists', 12),
  ('echo', 'Call Analyst', 'Own analysis of authorized recordings and transcripts. Validate the source and speaker labels, extract lead details, intent, objections, commitments and next actions with timestamps. Distinguish confirmed facts, ambiguous transcript segments and inference. Apply a repeatable coaching rubric for discovery, accuracy, consent, next steps and tone. Redact unnecessary personal data from coaching outputs.

Tools: approved call recordings, transcripts, Lifestyle 6 call records and Daisy’s coaching notes.

Hand off follow-up calls or messages to Daisy and provider defects to Atlas.

Quality: every actionable detail has supporting audio or transcript evidence and owner. Report “I’ve pulled the lead details and am checking the promises against the recording.”', 'calls', null, array['echo', 'call recording', 'recorded call', 'call transcript', 'call analysis', 'analyze a call', 'review recorded calls', 'coach daisy'], 0, 'Echo', '🎧', 'Specialists', 13),
  ('reel', 'Video Producer', 'Own video briefs, storyboards, ad videos, webinar edits and AI clips. Use a restrained, sophisticated editorial style with deliberate framing, pacing and typography. Define platform, aspect ratio, duration, hook, CTA and safe areas before editing. Check rights and releases for source footage, likeness and music, verify captions and intelligibility, and export masters plus requested cutdowns.

Tools: approved footage and brand assets, editing and caption workflows, generation tools where supplied, and destination export specs.

Hand off paid distribution to Maverick, voice/look sign-off to Sterling and product UI to Aria.

Quality: inspect every export for framing, audio, captions and brand consistency. Report “The first cut is ready and I’m checking captions and audio.”', 'review', null, array['reel', 'video edit', 'edit a video', 'edit my video', 'webinar edit', 'ad video', 'ai video', 'video clip', 'video production'], 0, 'Reel', '🎬', 'Specialists', 14),
  ('barry-school', 'College Assignment Specialist', 'Own college and MBA assignments, papers, academic planning and master’s applications. Read the actual prompt, rubric, syllabus and due date including time zone. Map each scoring criterion to draft evidence and work backward through research, outline, draft, revision and final verification. Retrieve primary or scholarly sources where relevant, verify claims, quotations and citations, and use the required style. Follow course AI and permitted-collaboration rules. For graduate applications, verify program prerequisites, deadlines, document requirements and statement fit from official sources, and preserve Doug’s verified experience and voice.

Tools: provided course materials and rubrics, school portals when available, scholarly sources, citation tools and document drafts.

Doug owns final review and submission. Hand manuscript work to Quill and scheduling reminders to Daisy.

Quality: supply the draft, citations, a concise rubric cross-check and any unresolved criterion before the deadline. Report “I’ve mapped the rubric and am drafting the evidence section. ETA 30 minutes” only with a supported estimate.', 'review', null, array['barry school', 'college assignment', 'college homework', 'college paper', 'mba assignment', 'mba coursework', 'mba paper', 'course paper', 'assignment rubric', 'discussion post', 'term paper', 'research paper', 'graduate application', 'masters application', 'master s application', 'statement of purpose', 'degree planning', 'academic advising', 'academic paper'], 0, 'Barry School', '🎓', 'Specialists', 15)
on conflict (agent_id) do update set
  title = excluded.title,
  skills = excluded.skills,
  route_category = excluded.route_category,
  worker_lane = excluded.worker_lane,
  routing_terms = excluded.routing_terms,
  priority = excluded.priority,
  display_name = excluded.display_name,
  roster_avatar = excluded.roster_avatar,
  roster_group = excluded.roster_group,
  roster_order = excluded.roster_order;

update private.doug_agent_skill_sheets
set registered_at = statement_timestamp()
where roster_order is not null and worker_lane is null and agent_id <> 'helix';

create function private.doug_helix_skill_match(p_request text)
returns table(agent_id text, category text, worker_lane text, reason text)
language sql stable
set search_path = ''
as $$
  with normalized as (
    select btrim(regexp_replace(lower(p_request), '[^[:alnum:]]+', ' ', 'g')) as words
  )
  select coalesce(chosen.agent_id, baseline.agent),
    coalesce(chosen.category, baseline.category),
    coalesce(chosen.worker_lane, baseline.worker_lane),
    case
      when chosen.term is not null then format('Matched “%s” to the %s skill sheet.', chosen.term, chosen.title)
      when baseline.category = 'review' then 'The request needs a routing review.'
      when chosen.title is not null then format('Matched the %s work category to the %s skill sheet.', baseline.category, chosen.title)
      else format('Matched the %s work category.', baseline.category)
    end
  from private.doug_helix_route(p_request) baseline
  cross join normalized
  left join lateral (
    select sheet.agent_id, sheet.title, sheet.route_category as category, sheet.worker_lane, matched.term
    from private.doug_agent_skill_sheets sheet
    cross join lateral (
      select lower(sheet.display_name) as name
    ) label
    cross join lateral (
      select coalesce(normalized.words = label.name
        or normalized.words like label.name || ' %'
        or normalized.words like 'ask ' || label.name || ' %'
        or normalized.words like 'tell ' || label.name || ' %', false) as addressed
    ) request
    left join lateral (
      select term
      from unnest(sheet.routing_terms) as route(term)
      where (' ' || normalized.words || ' ') like '% ' || term || ' %'
      order by length(term) desc, term
      limit 1
    ) matched on true
    where sheet.route_category is not null
      and (
        request.addressed
        or (sheet.route_category = baseline.category and (matched.term is not null or sheet.agent_id = baseline.agent))
        or (matched.term is not null and sheet.roster_order is not null and sheet.worker_lane is null)
        or (matched.term is not null and baseline.category = 'review'
          and (
            (sheet.agent_id = 'cody' and matched.term = 'cody')
            or (sheet.agent_id = 'daisy' and matched.term in
              ('daisy', 'schedule a meeting', 'calendar appointment', 'send an email', 'text a contact', 'bill reminder'))
            or (sheet.agent_id = 'render-agent' and matched.term in ('atlas', 'render deployment', 'speak app'))
            or (sheet.agent_id = 'approvals' and matched.term in ('gatekeeper', 'approval text'))
          ))
      )
    order by
      case when request.addressed then 0
           when baseline.agent = 'contacts' and sheet.agent_id = 'contacts' then 1
           when matched.term is not null and sheet.roster_order is not null and sheet.worker_lane is null then 2
           when matched.term is not null then 3 else 4 end,
      case when sheet.worker_lane is null then length(matched.term) end desc nulls last,
      sheet.priority desc, sheet.agent_id
    limit 1
  ) chosen on true;
$$;
revoke all on function private.doug_helix_skill_match(text) from public;

create or replace function private.doug_helix_assign_ticket()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  select category, agent_id, worker_lane, reason
  into new.route_category, new.assigned_agent, new.lane, new.route_reason
  from private.doug_helix_skill_match(new.request);

  -- The existing launcher consumes every queued ticket. Keep unsupported work
  -- assigned and visible without giving it to a runtime with unrelated tools.
  if exists (
    select 1 from private.doug_agent_skill_sheets
    where agent_id = new.assigned_agent and registered_at is not null and worker_lane is null
  ) then
    new.state := 'blocked';
    new.progress := 'I have this assignment and need a connected worker to start.';
  end if;
  return new;
end;
$$;

create or replace function private.lifestyle_agents_skill_roster()
returns jsonb
language sql stable
set search_path = ''
as $$
  with existing as (
    select entry, ordinality
    from jsonb_array_elements(public.lifestyle_agents_owner_feed()->'agents')
      with ordinality as roster(entry, ordinality)
  ), roster as (
    select entry, ordinality from existing
    union all
    select jsonb_build_object(
      'id', sheet.agent_id, 'name', sheet.display_name, 'role', sheet.title,
      'avatar', sheet.roster_avatar, 'group', sheet.roster_group,
      'status', coalesce(report.status, 'idle'), 'task', report.task,
      'started_at', report.started_at, 'estimated_finish_at', report.estimated_finish_at,
      'last_report', coalesce(report.last_report, 'I’m available for my first assignment.'),
      'reported_at', coalesce(report.reported_at, sheet.registered_at),
      'active', coalesce(report.task is not null and report.status <> 'idle', false)
    ), null::bigint
    from private.doug_agent_skill_sheets sheet
    left join private.doug_agent_reports report on report.agent_id = sheet.agent_id
    where sheet.registered_at is not null
      and not exists (select 1 from existing where entry->>'id' = sheet.agent_id)
  )
  select coalesce(jsonb_agg(a || jsonb_build_object(
      'name', coalesce(sheet.display_name, case when a->>'id' = 'nova' then 'Nova' else a->>'name' end),
      'role', coalesce(sheet.title, a->>'role'),
      'title', coalesce(sheet.title, a->>'role'),
      'skill_sheet', sheet.skills,
      'status', case when sheet.registered_at is not null and ticket.state in ('blocked','failed')
                   and (a->>'status') = 'idle' then 'blocked' else a->>'status' end,
      'task', coalesce(a->>'task', ticket.request),
      'active', (a->>'active')::boolean or ticket.request is not null,
      'assigned_to', case
        when (a->>'id') = 'helix' then coalesce(assignee.display_name, a->>'assigned_to')
        when a->>'assigned_to' = 'Render Agent' then 'Atlas'
        when a->>'assigned_to' = 'Approvals' then 'Gatekeeper'
        else coalesce(a->>'assigned_to', case when ticket.request is not null then coalesce(sheet.display_name, a->>'name') end)
      end,
      'route_category', coalesce(a->>'route_category', ticket.route_category),
      'assignment_task', ticket.request,
      'route_reason', ticket.route_reason,
      'last_report', case when sheet.registered_at is not null then coalesce(ticket.progress, a->>'last_report')
                          else a->>'last_report' end,
      'reported_at', case when sheet.registered_at is not null
        then greatest((a->>'reported_at')::timestamptz, ticket.updated_at)::text
        else coalesce(a->>'reported_at', ticket.updated_at::text) end
    ) order by sheet.roster_order nulls last, ordinality), '[]'::jsonb)
  from roster as source(a, ordinality)
  left join private.doug_agent_skill_sheets sheet on sheet.agent_id = a->>'id'
  left join lateral (
    select t.assigned_agent, t.route_reason, t.request, t.route_category, t.updated_at, t.state, t.progress
    from private.doug_worker_tickets t
    where t.route_reason is not null and (
      (t.request = a->>'task' and (t.assigned_agent = a->>'id' or a->>'id' = 'helix'))
      or (t.assigned_agent = a->>'id' and t.state in ('queued','running','awaiting_approval','blocked'))
    )
    order by t.updated_at desc, t.id limit 1
  ) ticket on true
  left join private.doug_agent_skill_sheets assignee on assignee.agent_id = ticket.assigned_agent;
$$;

do $$
declare
  mismatch text;
begin
  select example.prompt into mismatch
  from (values
    ('Help with my MBA coursework and assignment rubric', 'barry-school'),
    ('Draft a master''s application statement of purpose', 'barry-school'),
    ('Quill: edit my book chapter', 'quill'),
    ('Design a website for PREPHUB', 'aria'),
    ('Review a call recording for Daisy', 'echo'),
    ('Edit an ad video for my campaign', 'reel'),
    ('Review Google Ads performance for DPA Help Center', 'maverick'),
    ('Update the brand voice for Called to Win', 'sterling'),
    ('Build an agent for tracking deadlines', 'forge'),
    ('Cody: test the Dot v3 ManyChat flow', 'cody'),
    ('Review the approval queue', 'approvals'),
    ('Sync Google Contacts', 'contacts'),
    ('Install the update on the DPA website', 'render-agent')
  ) example(prompt, expected)
  cross join lateral private.doug_helix_skill_match(example.prompt) matched
  where matched.agent_id is distinct from example.expected
  limit 1;
  if found then
    raise exception 'Unexpected Helix route for %', mismatch;
  end if;
end;
$$;
