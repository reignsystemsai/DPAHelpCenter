-- Lead-facing copy only. Scheduling and the real-lead review hold stay in place.
update public.prephub_credit_journey_templates t
set body=c.body, subject=coalesce(c.subject,t.subject), preview=coalesce(c.preview,t.preview),
    no_video_body=coalesce(c.no_video_body,t.no_video_body), branches=c.branches
from jsonb_to_recordset($copy$
[
  {
    "id": "all-day-0-email",
    "body": "Open your PREPHUB plan to see your readiness score and your first three credit steps.",
    "no_video_body": null,
    "subject": null,
    "preview": null,
    "branches": []
  },
  {
    "id": "all-day-0-email-2",
    "body": "Open your PREPHUB plan to see your readiness score and your first three credit steps.",
    "no_video_body": null,
    "subject": null,
    "preview": null,
    "branches": []
  },
  {
    "id": "all-day-0-email-3",
    "body": "Open your PREPHUB plan to see your readiness score and your first three credit steps.",
    "no_video_body": null,
    "subject": null,
    "preview": null,
    "branches": []
  },
  {
    "id": "n-day-0-3h-text",
    "body": "Hi {{first_name}}, it's DPA Help Center. Your homebuyer plan is ready — credit is the only piece left. Take a look 👇 Questions? Just reply — we answer fast. Reply STOP to opt out.",
    "no_video_body": null,
    "subject": null,
    "preview": null,
    "branches": []
  },
  {
    "id": "n-day-2-call",
    "body": "Hi {{first_name}}, this is Daisy with DPA Help Center. You signed up for PREPHUB two days ago, and your plan is ready. Want me to text you the link so you can see it?",
    "no_video_body": null,
    "subject": null,
    "preview": null,
    "branches": [
      "Yes — Texts the link → watches for login",
      "Questions — Answers, then texts the link",
      "Voicemail — Short message + text with the link"
    ]
  },
  {
    "id": "n-day-5-email",
    "body": "Open PREPHUB to see your readiness score, down payment assistance, and the four steps to finish your credit work.",
    "no_video_body": "Open PREPHUB to see your readiness score, down payment assistance, and the four steps to finish your credit work.",
    "subject": null,
    "preview": null,
    "branches": []
  },
  {
    "id": "n-day-10-text",
    "body": "{{first_name}}, it's DPA Help Center. One tap gets you into your PREPHUB plan — your first step takes about 5 minutes 👇 Questions? Just reply — we answer fast. Reply STOP to opt out.",
    "no_video_body": null,
    "subject": null,
    "preview": null,
    "branches": []
  },
  {
    "id": "n-day-14-email",
    "body": "{{first_name}}, your PREPHUB plan is saved.\n\n{{state_amount}}\n\nLog in to see your first step.",
    "no_video_body": null,
    "subject": null,
    "preview": null,
    "branches": []
  },
  {
    "id": "n-day-21-call",
    "body": "Hi {{first_name}}, this is Daisy with DPA Help Center. I wanted to make sure you got into PREPHUB okay — any trouble logging in?",
    "no_video_body": null,
    "subject": null,
    "preview": null,
    "branches": [
      "Trouble — Resends the login link by text",
      "Busy — Picks a better day, texts a reminder",
      "Voicemail — Short message + text with the link"
    ]
  },
  {
    "id": "n-day-30-text",
    "body": "{{first_name}}, down payment assistance funds are limited each year. Your plan is saved — log in and let's finish your credit 👇 Questions? Just reply — we answer fast. Reply STOP to opt out.",
    "no_video_body": null,
    "subject": null,
    "preview": null,
    "branches": []
  },
  {
    "id": "n-later-monthly-email",
    "body": "{{first_name}}, your PREPHUB plan is right where you left it. Log in to pick up from your first step.",
    "no_video_body": null,
    "subject": null,
    "preview": null,
    "branches": []
  },
  {
    "id": "d-day-0-3h-text",
    "body": "Good to see you in PREPHUB, {{first_name}} 👏 Step 1 is Gather My Three Credit Reports — about 5 minutes. Start here 👇 Questions? Just reply — we answer fast. Reply STOP to opt out.",
    "no_video_body": null,
    "subject": null,
    "preview": null,
    "branches": []
  },
  {
    "id": "d-day-2-email",
    "body": "{{first_name}}, you’re **{{readiness_score}}% ready.** Credit is the last piece between you and 100%, and there’s no wrong way to finish it.",
    "no_video_body": null,
    "subject": null,
    "preview": null,
    "branches": []
  },
  {
    "id": "d-day-5-text",
    "body": "Quick one, {{first_name}}: how do you want to handle your credit? Our plan, your own plan, or free in PREPHUB — tap to choose 👇 Questions? Just reply — we answer fast. Reply STOP to opt out.",
    "no_video_body": null,
    "subject": null,
    "preview": null,
    "branches": []
  },
  {
    "id": "d-day-7-call",
    "body": "Hi {{first_name}}, this is Daisy with DPA Help Center. Credit is the last piece before your down payment help — want our plan, do you have your own, or would you like to do it free in PREPHUB?",
    "no_video_body": null,
    "subject": null,
    "preview": null,
    "branches": [
      "Our plan — Saved → row A",
      "Own plan — Date saved → row B",
      "Myself — Step 1 link by text → row C",
      "Voicemail — Short message + same question by text"
    ]
  },
  {
    "id": "d-day-10-email",
    "body": "Compare getting help from our team, continuing with your own plan, or working through PREPHUB for free. Choose the path that works for you.",
    "no_video_body": "Compare getting help from our team, continuing with your own plan, or working through PREPHUB for free. Choose the path that works for you.",
    "subject": null,
    "preview": null,
    "branches": []
  },
  {
    "id": "d-day-14-email",
    "body": "{{first_name}}, whenever you’re ready:",
    "no_video_body": null,
    "subject": null,
    "preview": "Pick the one that fits",
    "branches": []
  },
  {
    "id": "d-day-30-text",
    "body": "{{first_name}}, down payment assistance funds are limited each year. Want to finish your credit while they're available? 👇 Questions? Just reply — we answer fast. Reply STOP to opt out.",
    "no_video_body": null,
    "subject": null,
    "preview": null,
    "branches": []
  },
  {
    "id": "d-later-monthly-email",
    "body": "{{first_name}}, your PREPHUB plan is still saved. Choose your credit path when you’re ready.",
    "no_video_body": null,
    "subject": null,
    "preview": null,
    "branches": []
  },
  {
    "id": "a-day-2-email",
    "body": "That’s a big step toward your first home, {{first_name}}. We got your **{{chosen_plan}}** request.",
    "no_video_body": null,
    "subject": "You did it — your plan request is in",
    "preview": "Here’s what happens next",
    "branches": []
  },
  {
    "id": "a-day-3-text",
    "body": "{{first_name}}, our credit partner is reaching out today about your {{chosen_plan}} 📞 Keep an eye out for the call. Questions? Just reply — we answer fast. Reply STOP to opt out.",
    "no_video_body": null,
    "subject": null,
    "preview": null,
    "branches": []
  },
  {
    "id": "a-day-5-email",
    "body": "Your plan is underway. Use Track Your Progress in PREPHUB to keep your updates in one place.",
    "no_video_body": "Your plan is underway. Use Track Your Progress in PREPHUB to keep your updates in one place.",
    "subject": null,
    "preview": null,
    "branches": []
  },
  {
    "id": "a-day-10-email",
    "body": "{{first_name}}, how’s your {{chosen_plan}} going? One tap tells us.",
    "no_video_body": null,
    "subject": null,
    "preview": "Quick check-in",
    "branches": []
  },
  {
    "id": "a-day-21-text",
    "body": "{{first_name}}, your credit is in motion 💪 Anything new on your report? Log it in PREPHUB so we can see your progress. Questions? Just reply — we answer fast. Reply STOP to opt out.",
    "no_video_body": null,
    "subject": null,
    "preview": null,
    "branches": []
  },
  {
    "id": "a-100-email",
    "body": "Your plan did its job. Credit is done, and your readiness score just hit 100%. Next: start your application.",
    "no_video_body": null,
    "subject": null,
    "preview": null,
    "branches": []
  },
  {
    "id": "a2-day-14-text",
    "body": "{{first_name}}, your plan is still saved. Tap to pick up where you left off — or switch paths, no pressure 👇 Questions? Just reply — we answer fast. Reply STOP to opt out.",
    "no_video_body": null,
    "subject": null,
    "preview": null,
    "branches": []
  },
  {
    "id": "a2-day-30-call",
    "body": "Hi {{first_name}}, this is Daisy with DPA Help Center. Calling about your credit plan — want to keep it, switch it, or do it yourself free? Assistance funds are limited each year, so I want you ready.",
    "no_video_body": null,
    "subject": null,
    "preview": null,
    "branches": [
      "Keep it — Back to row A",
      "Switch — Plans or free tools → row A or C",
      "Voicemail — Short message + recap text"
    ]
  },
  {
    "id": "a2-later-monthly-email",
    "body": "{{first_name}}, your plan is still saved. Open it to pick up where you left off.",
    "no_video_body": null,
    "subject": null,
    "preview": null,
    "branches": []
  },
  {
    "id": "b-day-2-text",
    "body": "Got it, {{first_name}} — love that you're already working on it. We'll check back around {{check_back_date}}. Your plan stays saved in PREPHUB. Questions? Just reply — we answer fast. Reply STOP to opt out.",
    "no_video_body": null,
    "subject": null,
    "preview": null,
    "branches": []
  },
  {
    "id": "b-later-monthly-email",
    "body": "You told us your credit plan would be done around {{check_back_date}}.\n\nPull fresh reports and upload them to PREPHUB. Your free analysis shows what changed.",
    "no_video_body": null,
    "subject": null,
    "preview": null,
    "branches": []
  },
  {
    "id": "b-later-monthly-call",
    "body": "Hi {{first_name}}, this is Daisy with DPA Help Center. You told us your credit plan would be done about now — is your credit ready?",
    "no_video_body": null,
    "subject": null,
    "preview": null,
    "branches": [
      "Ready\"I'll text you the link to upload your new reports.\"",
      "Not yet\"When should we check back?\" New date saved",
      "Not yet twice — Offers our plans or free tools",
      "Voicemail — Same question by text"
    ]
  },
  {
    "id": "b-100-email",
    "body": "Credit is done, and your readiness score just hit 100%. Next: start your application.",
    "no_video_body": null,
    "subject": null,
    "preview": null,
    "branches": []
  },
  {
    "id": "c-day-2-email",
    "body": "{{first_name}}, you’re doing it yourself for free. Start by gathering and uploading your three credit reports in PREPHUB.",
    "no_video_body": "{{first_name}}, you’re doing it yourself for free. Start by gathering and uploading your three credit reports in PREPHUB.",
    "subject": null,
    "preview": null,
    "branches": []
  },
  {
    "id": "c-day-3-email",
    "body": "Nice work, {{first_name}}. All three credit reports are in. Open your free analysis to see the next step.",
    "no_video_body": null,
    "subject": null,
    "preview": null,
    "branches": []
  },
  {
    "id": "c-day-5-email",
    "body": "Your analysis shows the top items. PREPHUB drafts the letters with you.",
    "no_video_body": null,
    "subject": "Here’s exactly what to fix first",
    "preview": "Next: start your disputes",
    "branches": []
  },
  {
    "id": "c-day-5-text",
    "body": "2 steps today, {{first_name}} — you're flying 🔥 Next up: your disputes, about 10 minutes 👇 Questions? Just reply — we answer fast. Reply STOP to opt out.",
    "no_video_body": null,
    "subject": null,
    "preview": null,
    "branches": []
  },
  {
    "id": "c-day-7-email",
    "body": "{{first_name}}, your disputes are on their way. Log each reply in PREPHUB so you can track what changed.",
    "no_video_body": null,
    "subject": null,
    "preview": null,
    "branches": []
  },
  {
    "id": "c-day-45-text",
    "body": "{{first_name}}, it's been 30 days since your disputes. Pull fresh reports and see what moved 👇 Questions? Just reply — we answer fast. Reply STOP to opt out.",
    "no_video_body": null,
    "subject": null,
    "preview": null,
    "branches": []
  },
  {
    "id": "c-100-email",
    "body": "Credit is done, and your readiness score just hit 100%. Next: start your application.",
    "no_video_body": null,
    "subject": null,
    "preview": null,
    "branches": []
  },
  {
    "id": "c2-day-3-email",
    "body": "Nice work, {{first_name}}. All three reports are in. Open PREPHUB and review your next credit step.",
    "no_video_body": null,
    "subject": null,
    "preview": null,
    "branches": []
  },
  {
    "id": "c2-day-5-text",
    "body": "{{first_name}}, your free credit analysis is ready and waiting — it shows exactly what to fix first 👇 Questions? Just reply — we answer fast. Reply STOP to opt out.",
    "no_video_body": null,
    "subject": null,
    "preview": null,
    "branches": []
  },
  {
    "id": "c2-day-7-email",
    "body": "You’re one step away. Open your free credit analysis in PREPHUB to see what to fix first.",
    "no_video_body": "You’re one step away. Open your free credit analysis in PREPHUB to see what to fix first.",
    "subject": null,
    "preview": null,
    "branches": []
  },
  {
    "id": "c2-day-10-call",
    "body": "Hi {{first_name}}, this is Daisy with DPA Help Center. I saw you stopped at step 2 — want me to walk you through it right now?",
    "no_video_body": null,
    "subject": null,
    "preview": null,
    "branches": [
      "Yes — Walks them through, texts the link",
      "Later — Picks a time, texts a reminder",
      "Voicemail — Short message + recap text"
    ]
  },
  {
    "id": "c2-day-21-email",
    "body": "{{first_name}}, you’ve already done the hard part. Get help from our team or keep going for free in PREPHUB.",
    "no_video_body": null,
    "subject": null,
    "preview": null,
    "branches": []
  },
  {
    "id": "c2-day-30-text",
    "body": "{{first_name}}, down payment assistance funds are limited each year. Let's finish your credit while they're available 👇 Questions? Just reply — we answer fast. Reply STOP to opt out.",
    "no_video_body": null,
    "subject": null,
    "preview": null,
    "branches": []
  },
  {
    "id": "c2-later-monthly-email",
    "body": "{{first_name}}, your next step is still saved. Open PREPHUB to pick up where you left off.",
    "no_video_body": null,
    "subject": null,
    "preview": null,
    "branches": []
  },
  {
    "id": "q-any-day-text",
    "body": "My Free Homebuyer Credit Analysis is free in PREPHUB and takes about 2 minutes. Here's your link 👇",
    "no_video_body": null,
    "subject": null,
    "preview": null,
    "branches": []
  },
  {
    "id": "q-any-day-email",
    "body": "Great question, {{first_name}}. Our team will email you within one business day. In the meantime, your next PREPHUB step is ready.",
    "no_video_body": null,
    "subject": null,
    "preview": null,
    "branches": []
  },
  {
    "id": "s-any-day-email",
    "body": "Everything you’ve already done is saved. Choose a plan if you’d like help from our team.",
    "no_video_body": null,
    "subject": null,
    "preview": null,
    "branches": []
  },
  {
    "id": "s-any-day-email-2",
    "body": "Use your own plan, ask our team for help, or use PREPHUB’s free tools. Your progress stays saved.",
    "no_video_body": null,
    "subject": null,
    "preview": null,
    "branches": []
  },
  {
    "id": "s-any-day-email-3",
    "body": "Start with your three credit reports, then follow the free steps in PREPHUB.",
    "no_video_body": null,
    "subject": null,
    "preview": null,
    "branches": []
  },
  {
    "id": "s-any-day-email-4",
    "body": "{{first_name}}, you’re **{{readiness_score}}% ready.** Credit is the last piece between you and 100%, and there’s no wrong way to finish it.",
    "no_video_body": null,
    "subject": null,
    "preview": null,
    "branches": []
  },
  {
    "id": "o-any-day-text",
    "body": "You're unsubscribed from DPA Help Center texts. No more texts. Reply START to rejoin.",
    "no_video_body": null,
    "subject": null,
    "preview": null,
    "branches": []
  },
  {
    "id": "o-any-day-text-2",
    "body": "Sorry I missed you, {{first_name}} — it's Daisy with DPA Help Center. Here's what I was calling about 👇 Questions? Just reply — we answer fast. Reply STOP to opt out.",
    "no_video_body": null,
    "subject": null,
    "preview": null,
    "branches": []
  },
  {
    "id": "o-any-day-email",
    "body": "{{first_name}}, is there anything new on your credit reports? Log it in PREPHUB so you can track your progress.",
    "no_video_body": null,
    "subject": null,
    "preview": null,
    "branches": []
  },
  {
    "id": "r-any-day-email",
    "body": "Welcome back, {{first_name}}. Your plan is right where you left it. Open PREPHUB to continue your next step.",
    "no_video_body": null,
    "subject": null,
    "preview": null,
    "branches": []
  },
  {
    "id": "handoff-100-email",
    "body": "Credit is done, and your readiness score just hit 100%. Next: start your application.",
    "no_video_body": null,
    "subject": null,
    "preview": null,
    "branches": []
  },
  {
    "id": "handoff-100-text",
    "body": "Your readiness score just hit 100%. Next: start your application.",
    "no_video_body": null,
    "subject": null,
    "preview": null,
    "branches": []
  },
  {
    "id": "handoff-100-email-2",
    "body": "{{first_name}}, your readiness score reached 100%. Open your application when you’re ready to take the next step.",
    "no_video_body": null,
    "subject": null,
    "preview": null,
    "branches": []
  },
  {
    "id": "handoff-application-submitted-email",
    "body": "Your application is in. Next: pick a time to meet with your loan officer about your down payment assistance. The keys are close.",
    "no_video_body": null,
    "subject": null,
    "preview": "Pick a time that works",
    "branches": []
  }
]
$copy$::jsonb) as c(id text,body text,no_video_body text,subject text,preview text,branches jsonb)
where t.id=c.id;

-- Provider approval is distinct from sending to the real PREPHUB Live audience.
update private.prephub_live_sequence set sms_released=false where sms_released;

create or replace function public.prephub_credit_journey_action(p_lead text,p_action text,p_date date,p_nonce uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  profile public.prephub_leads;
  target uuid;
  previous text;
  kind text:='path';
  choice text;
  paid text;
  title text;
  deadline date;
begin
  select * into profile from public.prephub_leads where user_id=auth.uid() and lead_id=p_lead;
  if profile.id is null then raise exception 'Open your PREPHUB profile first'; end if;
  target:=public.prephub_credit_plan_target(profile.id,auth.uid());
  if target is null then raise exception 'Open your current PREPHUB assessment first'; end if;
  perform 1 from public.prephub_leads where id=target for update;
  if exists(select 1 from private.credit_journey_events where lead_id=target and nonce=p_nonce) then
    return '{"saved":true}'::jsonb;
  end if;
  select e.data->>'path' into previous from private.credit_journey_events e
    where e.lead_id=target and e.kind='path' order by e.occurred_at desc,e.id desc limit 1;

  if p_action in ('paid-self','paid-review','paid-full','paid-sweep') then
    choice:='paid';
    paid:=substring(p_action from 6);
    -- The signed-in workbook action owns the request and team follow-up.
    -- Record only a choice that matches the same saved website request.
    select l.credit_plan_request->>'title' into title
    from public.prephub_leads l where l.id=target
      and l.credit_plan_request->>'plan_key'=paid
      and l.credit_plan_request->>'status'='follow_up_needed'
      and (paid<>'sweep' or l.credit_plan_request->>'price_cents'='69900');
    if not found then raise exception 'Confirm the plan in PREPHUB before saving the journey choice'; end if;
  elsif p_action in ('outside-30','outside-60','outside-90','outside-other') then
    choice:='outside';
    deadline:=case p_action when 'outside-30' then current_date+30 when 'outside-60' then current_date+60
      when 'outside-90' then current_date+90 else p_date end;
    if deadline is null or deadline<=current_date then raise exception 'Choose a future check-back date'; end if;
    if previous='outside' then
      insert into private.credit_journey_events(lead_id,kind) values(target,'outside_delay');
    end if;
  elsif p_action='free' then
    choice:='free';
  elsif p_action in ('going-well','not-started') then
    if previous is distinct from 'paid' and not exists(select 1 from public.prephub_leads l
      where l.id=target and l.credit_plan_request->>'status'='follow_up_needed') then
      raise exception 'There is no active plan to update';
    end if;
    kind:=replace(p_action,'-','_');
  elsif p_action='disputes-sent' then
    kind:='disputes_sent';
  else
    raise exception 'This action is unavailable';
  end if;
  insert into private.credit_journey_events(lead_id,kind,data,nonce)
  values(target,kind,jsonb_strip_nulls(jsonb_build_object('path',choice,'previous',previous,'check_back',deadline,
    'plan',title,'action',p_action)),p_nonce);
  return jsonb_build_object('saved',true,'check_back',deadline);
end;
$$;

update private.credit_journey_release set enabled_at=null where enabled_at is not null;

create function public.prephub_live_sms_send_allowed(p_delivery uuid,p_phone text)
returns boolean language sql stable security definer set search_path='' as $$
  select exists (
    select 1 from private.prephub_live_deliveries d join public.prephub_leads l on l.id=d.lead_id
    left join public.lead_operations o on o.lead_id=l.id
    where d.id=p_delivery and d.channel='sms' and d.status='sending'
      and private.prephub_e164(l.phone)=p_phone
      and o.archived_at is null and o.deleted_at is null and o.purging_at is null
      and not private.prephub_report_cohort(l.id)
      and private.prephub_sms_can_send(l.id,p_phone)
      and exists(select 1 from private.prephub_live_sequence where enabled and sms_released)
      and case when (l.assessment->>'timezone') in (select name from pg_timezone_names)
        then timezone(l.assessment->>'timezone',now())::time >= time '08:00'
          and timezone(l.assessment->>'timezone',now())::time < time '20:00'
        else false end
  )
$$;
revoke all on function public.prephub_live_sms_send_allowed(uuid,text) from public,anon,authenticated;
grant execute on function public.prephub_live_sms_send_allowed(uuid,text) to service_role;
