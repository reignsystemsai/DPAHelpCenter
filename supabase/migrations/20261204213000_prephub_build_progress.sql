create table public.prephub_build_progress (
  key text primary key,
  area text not null,
  item text not null,
  status text not null check(status in ('Done','In progress','Next','Blocked')),
  detail text not null,
  priority integer not null,
  changed_at timestamptz not null default now()
);
alter table public.prephub_build_progress enable row level security;
revoke all on public.prephub_build_progress from public,anon,authenticated;
grant select on public.prephub_build_progress to authenticated;
grant select,insert,update on public.prephub_build_progress to service_role;
create policy prephub_build_progress_manager on public.prephub_build_progress for select to authenticated using (private.is_manager());

insert into public.prephub_build_progress(key,area,item,status,detail,priority) values
('audit-schedule','Self-Audit','7 AM full audit and 30-minute results and safe fixes','In progress','30-minute schedule and report are being checked against live provider receipts.',1),
('audit-stalls','Self-Audit','Per-lead stall reasons, next step, and permission checks','Done','Active-record diagnoses and scheduled next steps appear in Self-Audit.',2),
('audit-consent','Self-Audit','Written call-permission campaign','Done','Consent emails sent with an explicit, phone-bound signature link. Passive clicks do not grant permission.',3),
('audit-ready','Self-Audit','100% alert, application follow-up, and Need Doug','Done','Owner alert accepted; Adrian remains flagged until Doug confirms their conversation.',4),
('audit-health','Self-Audit','Health checks, verified delivery, and safe retries','In progress','Audit reports recorded failures. Uncertain calls stay unretried.',5),
('audit-learning','Self-Audit','Weekly evidence and channel prioritization','In progress','Weekly outcome totals are available. Automated channel reprioritization has not been released.',6),
('eco-dashboard','Engagement','Manager results by hour, day, week, campaign and ad','Done','Dashboard is published. Paid cost fields appear after Meta data is connected.',20),
('eco-meta','Engagement','Meta Ads API spend, reach, and attribution','Blocked','Puller is built. Meta ad account ID, API version, and ads_read token are not configured in production.',21),
('eco-ig','Engagement','Instagram/ManyChat follows, DM actions, keyword and reply times','Blocked','Lead intake logs exist. There is no verified Instagram inbox interaction feed or approved outbound connector.',22),
('eco-worker','Engagement','Five-minute first touch and one channel at a time','In progress','Contact spacing and consent gates are implemented; final release and live timing evidence are pending.',23),
('eco-qc','Engagement','QC for ads, messages, calls, webinars, PREPHUB and Instagram','In progress','Source-backed reports and transcript review are implemented. Live Meta and inbox QC need their integrations.',24),
('eco-audit','Engagement','Auditor priorities, fixes, next-hour checks and experiments','In progress','Evidence-based proposals are built. Automatic remediation and A/B selection are not released.',25),
('eco-system','Engagement','Daily end-to-end test lead and system QC','Next','Add a scheduled isolated test for intake, messaging, call queue, and authenticated PREPHUB access.',26),
('eco-hot','Engagement','Hot-lead alerts with tap-to-call and a suggested opener','Done','Contextual owner alerts, webinar 75% signal and tracked application-link visits deployed.',27),
('eco-reply','Engagement','30-minute brief and Reply 1 / Reply 2 proposals','In progress','Results are wired to the owner outbox. Reply-to-approve is not enabled.',28),
('eco-scorecard','Engagement','Weekly scorecard and paid spend recommendations','In progress','Outcome history is available. Paid comparisons need Meta Insights.',29),
('phase-entry','Phase 1','One-tap PREPHUB sign-in and priority access for leads without a login','In progress','Doug’s one-tap authentication and profile test passed. Prioritized lead delivery is being verified.',40),
('phase-email','Phase 1','Enable score-based email sequences','In progress','Release is being verified with contact spacing and one-tap links.',41),
('phase-sms','Phase 1','Enable personal links for SMS opt-ins','In progress','One-tap SMS and FL/GA fallback are being verified against consent and hours checks.',42),
('phase-scores','Phase 1','Separate intake score from actual PREPHUB progress','Done','Published labels distinguish intake readiness from started work.',43),
('phase-webinar','Phase 1','Route DPA and PREPHUB webinars and track watches','In progress','Both webinars are configured. Future DPA welcome and reminder messages use the DPA webinar slot.',44),
('phase-resend','Phase 1','Resend opens and clicks on timelines and Self-Audit','Blocked','Resend still reports both switches off after API updates. Delivery tracking works.',45),
('phase-fallback','Phase 1','Replace passive stalls with an eligible next action','In progress','One-tap access recovery runs before other nurture touches. Leads without a permitted channel remain held.',46),
('phase-calls','Phase 1','Release real calling safely','Blocked','Real calls are off until the Daisy Test Lab full release thresholds pass.',47),
('daisy-patches','Daisy 2.0','Preserve scripts and add editable situation guidance','Done','Existing scripts are retained. Eighteen editable new guidance patches are published.',60),
('daisy-intake','Daisy 2.0','Use full intake, recent touches, and live PREPHUB status','In progress','Live-record payload and safe routing work are underway.',61),
('daisy-tools','Daisy 2.0','Send links, schedule callbacks, transfer, and record next steps','In progress','Latest happy-path and guardrail evidence are still required before real calls.',62),
('daisy-call-flow','Daisy 2.0','Natural stage openings, coaching, handoffs, voicemail and close','In progress','Structured guidance is saved; call-path integration and Claude’s spot checks are pending.',63),
('lab-scenarios','Daisy Test Lab','340 scenarios in 17 categories','Done','Scenario bank and release score tables exist in production.',80),
('lab-workers','Daisy Test Lab','Simulated caller AI, grader, voice samples, and call QC','In progress','Runner and grading evidence still need end-to-end verification; no full score yet.',81),
('lab-gate','Daisy Test Lab','Guard against real calls until release scores pass','Done','Database release gate is active. Calls are currently off.',82),
('lab-ui','Daisy Test Lab','Manager controls, results trend and failing transcript turns','Next','Build the scenario editor and release scorecard screen.',83),
('lab-nightly','Daisy Test Lab','Nightly and on-change full suite','Next','Schedule full runs when the runner clears its first live practice smoke test.',84),
('phase2-webinar','Phase 2','Webinar analytics, replay reminders, and Q&A','Next','After Phase 1 and Daisy release validation.',100),
('phase2-email','Phase 2','Visual email/text automation, segments, broadcasts, and A/B tests','Next','After Phase 1 and Daisy release validation.',101),
('phase2-crm','Phase 2','Unified lead page, stage board, actions, and Doug tasks','Next','After Phase 1 and Daisy release validation.',102),
('phase2-today','Phase 2','Today home and simplified Manager navigation','Next','After Phase 1 and Daisy release validation.',103)
on conflict(key) do nothing;

create table public.prephub_half_hour_reports (
  slot_at timestamptz primary key,
  metrics jsonb not null,
  need_doug jsonb not null,
  changes jsonb not null,
  next_push text,
  created_at timestamptz not null default now()
);
alter table public.prephub_half_hour_reports enable row level security;
revoke all on public.prephub_half_hour_reports from public,anon,authenticated;
grant select on public.prephub_half_hour_reports to authenticated;
grant select,insert,update on public.prephub_half_hour_reports to service_role;
create policy prephub_half_hour_reports_manager on public.prephub_half_hour_reports for select to authenticated using (private.is_manager());

create function public.prephub_half_hour_report(p_slot timestamptz)
returns jsonb language plpgsql security definer set search_path='' as $$
declare since timestamptz:=p_slot-interval '30 minutes';
  prior timestamptz;
  activity jsonb;
  lead_contacts jsonb;
  changes jsonb;
  next_push text;
  audit jsonb;
  report jsonb;
  email_message text;
  sms_message text;
  lead_summary text;
  failures_text text;
  changed_text text;
begin
  if p_slot>now() or p_slot<now()-interval '2 hours' then raise exception 'Report slot is outside the active reporting window'; end if;
  if not pg_try_advisory_xact_lock(59209435) then return '{"busy":true}'; end if;
  if exists(select from public.prephub_half_hour_reports h where h.slot_at=p_slot) then return '{"duplicate":true}'; end if;

  perform public.prephub_audit_enqueue_steps();
  perform public.prephub_engagement_first_touch();
  audit:=public.prephub_run_audit('light');

  select coalesce(max(slot_at),current_date::timestamptz) into prior from public.prephub_half_hour_reports;
  select coalesce(jsonb_agg(to_jsonb(p) order by p.priority),'[]'::jsonb) into changes
    from public.prephub_build_progress p where p.changed_at>prior;
  select item into next_push from public.prephub_build_progress
    where status in ('In progress','Next') order by priority limit 1;

  select coalesce(jsonb_agg(to_jsonb(lead) order by lead.score desc,lead.name),'[]'::jsonb) into lead_contacts
  from (
    select trim(concat_ws(' ',a.first_name,a.last_name)) name,a.score,a.stall,private.prephub_e164(l.phone) phone
    from public.prephub_audit_leads a join public.prephub_leads l on l.id=a.lead_id
    where a.audited_at=(select max(audited_at) from public.prephub_audit_leads) and a.needs_doug
    order by a.score desc,a.last_name limit 12
  ) lead;
  select coalesce(string_agg((d->>'name')||coalesce(' '||(d->>'phone'),'')||' · '||(d->>'stall'),E'\n'),'None')
    into lead_summary from jsonb_array_elements(lead_contacts) d;

  select jsonb_build_object(
    'email_sent',count(*) filter(where channel='email' and direction='outbound' and provider_message_id is not null),
    'email_delivered',count(*) filter(where channel='email' and direction='outbound' and status in ('delivered','opened','clicked')),
    'opened',count(*) filter(where channel='email' and direction='outbound' and (status='opened' or metadata->>'resend_open_seen'='true')),
    'clicked',count(*) filter(where channel='email' and direction='outbound' and status='clicked'),
    'texts',count(*) filter(where channel='sms' and direction='outbound' and provider_message_id is not null and template_key not like '%owner_forward%'),
    'replies',count(*) filter(where direction='inbound' and channel in ('email','sms') and coalesce(metadata->>'keyword','MESSAGE')='MESSAGE'),
    'failed',count(*) filter(where direction='outbound' and status='failed' and channel in ('email','sms')))
  into activity from public.lead_communications where occurred_at>=since and occurred_at<p_slot and metadata->>'test' is distinct from 'true';
  activity:=activity||jsonb_build_object(
    'logged_in',(select count(distinct lead_id) from public.prephub_page_presence where seen_at>=since and seen_at<p_slot),
    'moved_up',(select count(distinct lead_id) from public.prephub_funnel_milestones where reached_at>=since and reached_at<p_slot),
    'calls',(select count(*) from public.daisy_crm_actions where kind='call' and executed_at>=since and executed_at<p_slot and provider_id is not null),
    'answered',(select count(*) from public.daisy_crm_actions where kind='call' and executed_at>=since and executed_at<p_slot
      and provider_id is not null and result->>'outcome' in ('interested','callback','completed','stop')),
    'ig_sends',0,
    'ig_feed_available',false,
    'manychat_intake',(select count(*) from private.manychat_requests where not is_test and received_at>=since and received_at<p_slot and http_status<400),
    'audit_receipt_failures',(select count(*) from public.prephub_audit_outbox where status='needs_review' and created_at>=since and created_at<p_slot),
    'applied_fixes',(select count(*) from public.prephub_engagement_proposals where status in ('applied','verified') and last_seen_at>=since and last_seen_at<p_slot),
    'leads_checked',audit->'leads_checked');
  report:=activity||jsonb_build_object('audited_at',now(),'slot',p_slot,'open_and_click_scope','Observed on emails sent in the window; late provider events may arrive after this snapshot.');

  insert into public.prephub_half_hour_reports(slot_at,metrics,need_doug,changes,next_push)
  values(p_slot,report,lead_contacts,changes,next_push);

  failures_text:='Delivery failures '||(activity->>'failed')||', missing provider receipts '||(activity->>'audit_receipt_failures')||
     ', automatic fixes recorded '||(activity->>'applied_fixes')||'.';
  sms_message:='PREPHUB '||to_char(p_slot at time zone 'America/New_York','FMHH12:MI AM')||' ET. '||
    'Email '||(activity->>'email_sent')||' sent/'||(activity->>'email_delivered')||' delivered, '||
    (activity->>'opened')||' open/'||(activity->>'clicked')||' click. '||
    (activity->>'replies')||' replies, '||(activity->>'logged_in')||' logins, '||(activity->>'moved_up')||' moved, '||
    (activity->>'calls')||' calls, '||(activity->>'texts')||' texts, '||(activity->>'ig_sends')||' IG.'||E'\n'||
    failures_text||E'\nNeed Doug: '||left(lead_summary,245)||E'\nBuild next: '||coalesce(next_push,'Review Self-Audit');
  select coalesce(string_agg(p.area||' · '||p.item||' · '||p.status||': '||p.detail,E'\n' order by p.priority),'')
    into changed_text from public.prephub_build_progress p;
  email_message:=sms_message||E'\n\nLead activity: '||(activity->>'leads_checked')||' checked. '||
    (activity->>'answered')||' Daisy calls answered. '||(activity->>'manychat_intake')||' ManyChat intake events.'||
    E'\n\nNeed Doug\n'||lead_summary||E'\n\nBuild Progress\n'||changed_text||E'\n\nChanges since the last report: '||
    jsonb_array_length(changes)||'. The complete changes are in Self-Audit.';
  insert into public.prephub_audit_outbox(event_key,channel,purpose,subject,content)
  values('half-hour:'||p_slot,'email','summary','PREPHUB 30-minute results and build progress',email_message),
        ('half-hour:'||p_slot,'sms','summary','PREPHUB 30-minute results',sms_message)
  on conflict(event_key,channel) do nothing;
  return report;
end;
$$;
revoke all on function public.prephub_half_hour_report(timestamptz) from public,anon,authenticated;
grant execute on function public.prephub_half_hour_report(timestamptz) to service_role;
