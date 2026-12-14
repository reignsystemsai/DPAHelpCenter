create table public.prephub_credit_journey_templates (
  id text primary key,
  position integer unique not null,
  row_code text not null,
  day_label text not null,
  channel text not null check (channel in ('email', 'text', 'call', 'note')),
  state_variant text,
  label text not null,
  subject text not null,
  preview text not null,
  body text not null,
  buttons jsonb not null check (jsonb_typeof(buttons) = 'array'),
  branches jsonb not null check (jsonb_typeof(branches) = 'array'),
  counted boolean not null,
  revision integer not null default 1
);

alter table public.prephub_credit_journey_templates enable row level security;
revoke all on public.prephub_credit_journey_templates from public, anon, authenticated;
grant select on public.prephub_credit_journey_templates to authenticated, service_role;
grant update (label, subject, preview, body, buttons, branches, counted, revision)
  on public.prephub_credit_journey_templates to authenticated;

create policy credit_journey_manager_read on public.prephub_credit_journey_templates
  for select to authenticated using ((select private.is_manager()));
create policy credit_journey_owner_edit on public.prephub_credit_journey_templates
  for update to authenticated
  using (exists (select 1 from public.manager_members
    where user_id = (select auth.uid()) and active and role = 'owner'))
  with check (exists (select 1 from public.manager_members
    where user_id = (select auth.uid()) and active and role = 'owner'));

create function private.credit_journey_advance_revision()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.revision := old.revision + 1;
  return new;
end;
$$;
revoke all on function private.credit_journey_advance_revision() from public, anon, authenticated;
create trigger credit_journey_revision before update on public.prephub_credit_journey_templates
  for each row execute function private.credit_journey_advance_revision();

insert into public.prephub_credit_journey_templates
  (id, position, row_code, day_label, channel, state_variant, label, subject, preview, body, buttons, branches, counted)
select item->>'id', position, item->>'row_code', item->>'day_label', item->>'channel',
  nullif(item->>'state_variant',''), item->>'label', item->>'subject', item->>'preview',
  item->>'body', item->'buttons', item->'branches', (item->>'counted')::boolean
from jsonb_array_elements($credit_journey$
[
  {
    "id": "all-day-0-email",
    "row_code": "All",
    "day_label": "Day 0",
    "channel": "email",
    "label": "Welcome · Unknown",
    "subject": "{{first_name}}, welcome to PREPHUB",
    "preview": "Your readiness score: {{readiness_score}}%",
    "body": "WELCOME TO PREPHUB\n\nby DPA Help Center\n{{first_name}}, you're not denied. You're just a little unprepared. {{readiness_score}}% Your homebuyer readiness score.You're closer than you think.\nOpen your plan\n→ \n{{state_amount}}\nTell us your state in PREPHUB to see what you could qualify for. YOUR FIRST 3 STEPS\n1Gather My Three Credit Reports\n\n2My Free Homebuyer Credit Analysis\n\n3Start My Disputes\n\nStart step 1\nFree · takes a few minutesEvery step gets you closer to the keys to your first home. DPA Help Center Your readiness score is based on your responses and is not a loan approval. Program availability and qualification requirements vary.",
    "buttons": [
      {
        "label": "Open your plan",
        "url": "{{plan_url}}"
      },
      {
        "label": "Start step 1",
        "url": "{{credit_url}}"
      }
    ],
    "branches": [],
    "counted": false,
    "state_variant": "unknown"
  },
  {
    "id": "all-day-0-email-2",
    "row_code": "All",
    "day_label": "Day 0",
    "channel": "email",
    "label": "Welcome · Georgia",
    "subject": "{{first_name}}, welcome to PREPHUB",
    "preview": "Your readiness score: {{readiness_score}}%",
    "body": "WELCOME TO PREPHUB\n\nby DPA Help Center\n{{first_name}}, you're not denied. You're just a little unprepared. {{readiness_score}}% Your homebuyer readiness score.You're closer than you think.\nOpen your plan\n→ \n{{state_amount}}\n YOUR FIRST 3 STEPS\n1Gather My Three Credit Reports\n\n2My Free Homebuyer Credit Analysis\n\n3Start My Disputes\n\nStart step 1\nFree · takes a few minutesEvery step gets you closer to the keys to your first home. DPA Help Center Your readiness score is based on your responses and is not a loan approval. Program availability and qualification requirements vary.",
    "buttons": [
      {
        "label": "Open your plan",
        "url": "{{plan_url}}"
      },
      {
        "label": "Start step 1",
        "url": "{{credit_url}}"
      }
    ],
    "branches": [],
    "counted": false,
    "state_variant": "GA"
  },
  {
    "id": "all-day-0-email-3",
    "row_code": "All",
    "day_label": "Day 0",
    "channel": "email",
    "label": "Welcome · Florida",
    "subject": "{{first_name}}, welcome to PREPHUB",
    "preview": "Your readiness score: {{readiness_score}}%",
    "body": "WELCOME TO PREPHUB\n\nby DPA Help Center\n{{first_name}}, you're not denied. You're just a little unprepared. {{readiness_score}}% Your homebuyer readiness score.You're closer than you think.\nOpen your plan\n→ \n{{state_amount}}\n YOUR FIRST 3 STEPS\n1Gather My Three Credit Reports\n\n2My Free Homebuyer Credit Analysis\n\n3Start My Disputes\n\nStart step 1\nFree · takes a few minutesEvery step gets you closer to the keys to your first home. DPA Help Center Your readiness score is based on your responses and is not a loan approval. Program availability and qualification requirements vary.",
    "buttons": [
      {
        "label": "Open your plan",
        "url": "{{plan_url}}"
      },
      {
        "label": "Start step 1",
        "url": "{{credit_url}}"
      }
    ],
    "branches": [],
    "counted": false,
    "state_variant": "FL"
  },
  {
    "id": "n-day-0-3h-text",
    "row_code": "N",
    "day_label": "Day 0 +3h",
    "channel": "text",
    "label": "Not logged in",
    "subject": "",
    "preview": "",
    "body": "Hi {{first_name}}, it's DPA Help Center. Your homebuyer plan is ready — credit is the only piece left. Take a look 👇\nQuestions? Just reply\n— we answer fast.\nReply STOP to opt out.",
    "buttons": [
      {
        "label": "Open my plan",
        "url": "{{plan_url}}"
      }
    ],
    "branches": [],
    "counted": true,
    "state_variant": ""
  },
  {
    "id": "n-day-2-call",
    "row_code": "N",
    "day_label": "Day 2",
    "channel": "call",
    "label": "Never logged in",
    "subject": "",
    "preview": "",
    "body": "Hi {{first_name}}, this is Daisy with DPA Help Center. You signed up for PREPHUB two days ago, and your plan is ready. Want me to text you the link so you can see it?",
    "buttons": [],
    "branches": [
      "YesTexts the link → watches for login",
      "QuestionsAnswers, then texts the link",
      "VoicemailShort message + text with the link"
    ],
    "counted": true,
    "state_variant": ""
  },
  {
    "id": "n-day-5-email",
    "row_code": "N",
    "day_label": "Day 5",
    "channel": "email",
    "label": "Still not logged in",
    "subject": "Your plan to your first home is ready",
    "preview": "60 seconds",
    "body": "DPA HELP CENTER · PREPHUB\nYour plan is waitingHere's what's inside PREPHUB: your readiness score, your down payment help, and the 4 steps to finish your credit.Your PREPHUB plan in\n60 sec\nonds\n60 sec\n\nOpen my plan",
    "buttons": [
      {
        "label": "Open my plan",
        "url": "{{plan_url}}"
      }
    ],
    "branches": [],
    "counted": true,
    "state_variant": ""
  },
  {
    "id": "n-day-10-text",
    "row_code": "N",
    "day_label": "Day 10",
    "channel": "text",
    "label": "Still not logged in",
    "subject": "",
    "preview": "",
    "body": "{{first_name}}, it's DPA Help Center. One tap gets you into your PREPHUB plan — your first step takes about 5 minutes 👇\nQuestions? Just reply\n— we answer fast.\nReply STOP to opt out.",
    "buttons": [
      {
        "label": "Log in to PREPHUB",
        "url": "{{plan_url}}"
      }
    ],
    "branches": [],
    "counted": true,
    "state_variant": ""
  },
  {
    "id": "n-day-14-email",
    "row_code": "N",
    "day_label": "Day 14",
    "channel": "email",
    "label": "Amount changes by state",
    "subject": "Your down payment help is waiting on one thing",
    "preview": "Your plan is saved",
    "body": "DPA HELP CENTER · PREPHUB\nYour plan is saved{{first_name}}, {{state_amount}}. Log in to see your plan and your first step.\nLog in to PREPHUB",
    "buttons": [
      {
        "label": "Log in to PREPHUB",
        "url": "{{plan_url}}"
      }
    ],
    "branches": [],
    "counted": true,
    "state_variant": ""
  },
  {
    "id": "n-day-21-call",
    "row_code": "N",
    "day_label": "Day 21",
    "channel": "call",
    "label": "Still not logged in",
    "subject": "",
    "preview": "",
    "body": "Hi {{first_name}}, this is Daisy with DPA Help Center. I wanted to make sure you got into PREPHUB okay — any trouble logging in?",
    "buttons": [],
    "branches": [
      "TroubleResends the login link by text",
      "BusyPicks a better day, texts a reminder",
      "VoicemailShort message + text with the link"
    ],
    "counted": true,
    "state_variant": ""
  },
  {
    "id": "n-day-30-text",
    "row_code": "N",
    "day_label": "Day 30",
    "channel": "text",
    "label": "Still not logged in",
    "subject": "",
    "preview": "",
    "body": "{{first_name}}, down payment assistance funds are limited each year. Your plan is saved — log in and let's finish your credit 👇\nQuestions? Just reply\n— we answer fast.\nReply STOP to opt out.",
    "buttons": [
      {
        "label": "Log in to PREPHUB",
        "url": "{{plan_url}}"
      }
    ],
    "branches": [],
    "counted": true,
    "state_variant": ""
  },
  {
    "id": "n-later-monthly-email",
    "row_code": "N",
    "day_label": "Later/Monthly",
    "channel": "email",
    "label": "Monthly",
    "subject": "Still here when you're ready",
    "preview": "Your plan is saved",
    "body": "DPA HELP CENTER · PREPHUB\nThe door is still openYour PREPHUB plan is right where you left it, {{first_name}}. One login and you're moving.\nOpen my plan",
    "buttons": [
      {
        "label": "Open my plan",
        "url": "{{plan_url}}"
      }
    ],
    "branches": [],
    "counted": true,
    "state_variant": ""
  },
  {
    "id": "note-12",
    "row_code": "N",
    "day_label": "100%",
    "channel": "note",
    "label": "First login → the decision (row D)",
    "body": "First login → the decision (row D)",
    "buttons": [],
    "branches": [],
    "counted": false,
    "subject": "",
    "preview": ""
  },
  {
    "id": "d-day-0-3h-text",
    "row_code": "D",
    "day_label": "Day 0 +3h",
    "channel": "text",
    "label": "Logged in, no step yet",
    "subject": "",
    "preview": "",
    "body": "Good to see you in PREPHUB, {{first_name}} 👏 Step 1 is Gather My Three Credit Reports — about 5 minutes. Start here 👇\nQuestions? Just reply\n— we answer fast.\nReply STOP to opt out.",
    "buttons": [
      {
        "label": "Start step 1",
        "url": "{{credit_url}}"
      }
    ],
    "branches": [],
    "counted": true,
    "state_variant": ""
  },
  {
    "id": "d-day-2-email",
    "row_code": "D",
    "day_label": "Day 2",
    "channel": "email",
    "label": "Logged in, hasn't chosen",
    "subject": "Your credit, your way",
    "preview": "Credit is the last piece between you and 100%",
    "body": "DPA HELP CENTER · PREPHUB\nYour credit, your way{{first_name}}, you're {{readiness_score}}% ready. Credit is the last piece between you and 100% — and there's no wrong way to finish it. 1 · GET HELP FROM OUR TEAMInstant Prep Plan$49.97Roadmap + checklist\nI want to start this plan\nAgent Review + Plan$97A person reviews it with you\nI want to start this plan\nCredit Pathway$249Guided path to your first home\nI want to start this plan\nCredit Sweep + Tradeline$699Specialist review · disputes via our credit partner\nI want to start this plan\n2 · I ALREADY HAVE A CREDIT PLAN When do you expect it to be done? We'll check back then.\n30 days\n\n60 days\n\n90 days\n\nOther\n3 · I'LL DO IT MYSELF\nStart free in PREPHUB",
    "buttons": [
      {
        "label": "I want to start this plan",
        "url": ""
      },
      {
        "label": "I want to start this plan",
        "url": ""
      },
      {
        "label": "I want to start this plan",
        "url": ""
      },
      {
        "label": "I want to start this plan",
        "url": ""
      },
      {
        "label": "30 days",
        "url": ""
      },
      {
        "label": "60 days",
        "url": ""
      },
      {
        "label": "90 days",
        "url": ""
      },
      {
        "label": "Other",
        "url": ""
      },
      {
        "label": "Start free in PREPHUB",
        "url": "{{credit_url}}"
      }
    ],
    "branches": [],
    "counted": true,
    "state_variant": ""
  },
  {
    "id": "d-day-5-text",
    "row_code": "D",
    "day_label": "Day 5",
    "channel": "text",
    "label": "No answer",
    "subject": "",
    "preview": "",
    "body": "Quick one, {{first_name}}: how do you want to handle your credit? Our plan, your own plan, or free in PREPHUB — tap to choose 👇\nQuestions? Just reply\n— we answer fast.\nReply STOP to opt out.",
    "buttons": [
      {
        "label": "Choose my path",
        "url": "{{credit_url}}"
      }
    ],
    "branches": [],
    "counted": true,
    "state_variant": ""
  },
  {
    "id": "d-day-7-call",
    "row_code": "D",
    "day_label": "Day 7",
    "channel": "call",
    "label": "No answer",
    "subject": "",
    "preview": "",
    "body": "Hi {{first_name}}, this is Daisy with DPA Help Center. Credit is the last piece before your down payment help — want our plan, do you have your own, or would you like to do it free in PREPHUB?",
    "buttons": [],
    "branches": [
      "Our planSaved → row A",
      "Own planDate saved → row B",
      "MyselfStep 1 link by text → row C",
      "VoicemailShort message + same question by text"
    ],
    "counted": true,
    "state_variant": ""
  },
  {
    "id": "d-day-10-email",
    "row_code": "D",
    "day_label": "Day 10",
    "channel": "email",
    "label": "No answer",
    "subject": "Not sure which path? Here's how to choose",
    "preview": "60 seconds",
    "body": "DPA HELP CENTER · PREPHUB\nWhich path fits you?Which credit path fits you\n60 sec\nThere's no wrong answer — only waiting costs you.\nPick my path",
    "buttons": [
      {
        "label": "Pick my path",
        "url": ""
      }
    ],
    "branches": [],
    "counted": true,
    "state_variant": ""
  },
  {
    "id": "d-day-14-email",
    "row_code": "D",
    "day_label": "Day 14",
    "channel": "email",
    "label": "No answer",
    "subject": "Your 3 options, side by side",
    "preview": "Pick the one that fits",
    "body": "DPA HELP CENTER · PREPHUB\nYour 3 options{{first_name}}, whenever you're ready:Instant Prep Plan$49.97Roadmap + checklist\nI want to start this plan\nAgent Review + Plan$97A person reviews it with you\nI want to start this plan\nCredit Pathway$249Guided path to your first home\nI want to start this plan\nCredit Sweep + Tradeline$699Specialist review · disputes via our credit partner\nI want to start this plan\n\nI already have a plan\n\nI'll do it myself — free",
    "buttons": [
      {
        "label": "I want to start this plan",
        "url": ""
      },
      {
        "label": "I want to start this plan",
        "url": ""
      },
      {
        "label": "I want to start this plan",
        "url": ""
      },
      {
        "label": "I want to start this plan",
        "url": ""
      },
      {
        "label": "I already have a plan",
        "url": ""
      },
      {
        "label": "I'll do it myself — free",
        "url": "{{credit_url}}"
      }
    ],
    "branches": [],
    "counted": true,
    "state_variant": ""
  },
  {
    "id": "d-day-30-text",
    "row_code": "D",
    "day_label": "Day 30",
    "channel": "text",
    "label": "No answer",
    "subject": "",
    "preview": "",
    "body": "{{first_name}}, down payment assistance funds are limited each year. Want to finish your credit while they're available? 👇\nQuestions? Just reply\n— we answer fast.\nReply STOP to opt out.",
    "buttons": [
      {
        "label": "Choose my path",
        "url": "{{credit_url}}"
      }
    ],
    "branches": [],
    "counted": true,
    "state_variant": ""
  },
  {
    "id": "d-later-monthly-email",
    "row_code": "D",
    "day_label": "Later/Monthly",
    "channel": "email",
    "label": "Monthly",
    "subject": "Your plan is still saved",
    "preview": "Whenever you're ready",
    "body": "DPA HELP CENTER · PREPHUB\nThe door is still openPick your credit path whenever you're ready, {{first_name}} — your plan is right here.\nChoose my credit path",
    "buttons": [
      {
        "label": "Choose my credit path",
        "url": ""
      }
    ],
    "branches": [],
    "counted": true,
    "state_variant": ""
  },
  {
    "id": "note-21",
    "row_code": "D",
    "day_label": "100%",
    "channel": "note",
    "label": "Any answer → row A, B or C",
    "body": "Any answer → row A, B or C",
    "buttons": [],
    "branches": [],
    "counted": false,
    "subject": "",
    "preview": ""
  },
  {
    "id": "note-22",
    "row_code": "A",
    "day_label": "Day 0 +3h",
    "channel": "note",
    "label": "Same Day 0–2 as row D",
    "body": "Same Day 0–2 as row D",
    "buttons": [],
    "branches": [],
    "counted": false,
    "subject": "",
    "preview": ""
  },
  {
    "id": "a-day-2-email",
    "row_code": "A",
    "day_label": "Day 2",
    "channel": "email",
    "label": "Clicks \"I want to start this plan\" · instant",
    "subject": "You did it — your plan request is in",
    "preview": "Here's what happens next",
    "body": "DPA HELP CENTER · PREPHUB\nYour plan request is inThat's a big step toward your first home, {{first_name}}. We got your {{chosen_plan}} request.✓Request received2Our team reaches out within 1 business day3Your plan beginsNothing is charged until you confirm with our team.\nOpen my next PREPHUB step",
    "buttons": [
      {
        "label": "Open my next PREPHUB step",
        "url": "{{credit_url}}"
      }
    ],
    "branches": [],
    "counted": false,
    "state_variant": ""
  },
  {
    "id": "a-day-3-text",
    "row_code": "A",
    "day_label": "Day 3",
    "channel": "text",
    "label": "Partner reaches out",
    "subject": "",
    "preview": "",
    "body": "{{first_name}}, our credit partner is reaching out today about your {{chosen_plan}} 📞 Keep an eye out for the call.\nQuestions? Just reply\n— we answer fast.\nReply STOP to opt out.",
    "buttons": [
      {
        "label": "Track Your Progress",
        "url": "{{credit_url}}"
      }
    ],
    "branches": [],
    "counted": false,
    "state_variant": ""
  },
  {
    "id": "a-day-5-email",
    "row_code": "A",
    "day_label": "Day 5",
    "channel": "email",
    "label": "Plan started",
    "subject": "What happens next — in 60 seconds",
    "preview": "A quick video on your plan",
    "body": "DPA HELP CENTER · PREPHUB\nYour plan, explainedHow your credit plan works\n60 sec\nWhat to expect, and how to log updates in PREPHUB → Track Your Progress.\nWatch now",
    "buttons": [
      {
        "label": "Watch now",
        "url": ""
      }
    ],
    "branches": [],
    "counted": true,
    "state_variant": ""
  },
  {
    "id": "a-day-10-email",
    "row_code": "A",
    "day_label": "Day 10",
    "channel": "email",
    "label": "Check-in",
    "subject": "How are things going with the plan you chose?",
    "preview": "Quick check-in",
    "body": "DPA HELP CENTER · PREPHUB\nQuick check-in{{first_name}}, how's your {{chosen_plan}} going? One tap tells us.Going well → check-ins every 14 daysHaven't started / no reply → row A2I didn't choose a plan → back to the decision\nGoing well\n\nHaven't started",
    "buttons": [
      {
        "label": "Going well",
        "url": ""
      },
      {
        "label": "Haven't started",
        "url": ""
      }
    ],
    "branches": [],
    "counted": true,
    "state_variant": ""
  },
  {
    "id": "a-day-21-text",
    "row_code": "A",
    "day_label": "Day 21",
    "channel": "text",
    "label": "Going well · 14-day check-in",
    "subject": "",
    "preview": "",
    "body": "{{first_name}}, your credit is in motion 💪 Anything new on your report? Log it in PREPHUB so we can see your progress.\nQuestions? Just reply\n— we answer fast.\nReply STOP to opt out.",
    "buttons": [
      {
        "label": "Track Your Progress",
        "url": "{{credit_url}}"
      }
    ],
    "branches": [],
    "counted": true,
    "state_variant": ""
  },
  {
    "id": "note-28",
    "row_code": "A",
    "day_label": "Day 30-Day 60",
    "channel": "note",
    "label": "Check-in text every 14 days (Day 35, 49, 63…) until the plan is done",
    "body": "Check-in text every 14 days (Day 35, 49, 63…) until the plan is done",
    "buttons": [],
    "branches": [],
    "counted": false,
    "subject": "",
    "preview": ""
  },
  {
    "id": "a-100-email",
    "row_code": "A",
    "day_label": "100%",
    "channel": "email",
    "label": "Plan done",
    "subject": "Credit is done, {{first_name}} 🎉",
    "preview": "Your readiness score just hit 100%",
    "body": "Your readiness score just hit 100%. Next: start your application.",
    "buttons": [
      {
        "label": "Start my application",
        "url": "{{application_url}}"
      }
    ],
    "branches": [],
    "counted": false,
    "state_variant": ""
  },
  {
    "id": "note-30",
    "row_code": "A2",
    "day_label": "Day 0 +3h-Day 10",
    "channel": "note",
    "label": "Same as row A through the Day 10 check-in → no reply, or \"Haven't started\". Engagement meter drops.",
    "body": "Same as row A through the Day 10 check-in → no reply, or \"Haven't started\". Engagement meter drops.",
    "buttons": [],
    "branches": [],
    "counted": false,
    "subject": "",
    "preview": ""
  },
  {
    "id": "a2-day-14-text",
    "row_code": "A2",
    "day_label": "Day 14",
    "channel": "text",
    "label": "No reply",
    "subject": "",
    "preview": "",
    "body": "{{first_name}}, your plan is still saved. Tap to pick up where you left off — or switch paths, no pressure 👇\nQuestions? Just reply\n— we answer fast.\nReply STOP to opt out.",
    "buttons": [
      {
        "label": "Pick up my plan",
        "url": "{{credit_url}}"
      }
    ],
    "branches": [],
    "counted": true,
    "state_variant": ""
  },
  {
    "id": "a2-day-30-call",
    "row_code": "A2",
    "day_label": "Day 30",
    "channel": "call",
    "label": "Still quiet",
    "subject": "",
    "preview": "",
    "body": "Hi {{first_name}}, this is Daisy with DPA Help Center. Calling about your credit plan — want to keep it, switch it, or do it yourself free? Assistance funds are limited each year, so I want you ready.",
    "buttons": [],
    "branches": [
      "Keep itBack to row A",
      "SwitchPlans or free tools → row A or C",
      "VoicemailShort message + recap text"
    ],
    "counted": true,
    "state_variant": ""
  },
  {
    "id": "a2-later-monthly-email",
    "row_code": "A2",
    "day_label": "Later/Monthly",
    "channel": "email",
    "label": "Monthly",
    "subject": "Your plan is right where you left it",
    "preview": "Whenever you're ready",
    "body": "DPA HELP CENTER · PREPHUB\nThe door is still openOne step and you're moving toward your first home again, {{first_name}}.\nPick up my plan",
    "buttons": [
      {
        "label": "Pick up my plan",
        "url": "{{credit_url}}"
      }
    ],
    "branches": [],
    "counted": true,
    "state_variant": ""
  },
  {
    "id": "note-34",
    "row_code": "A2",
    "day_label": "100%",
    "channel": "note",
    "label": "Any reply → row A, B or C",
    "body": "Any reply → row A, B or C",
    "buttons": [],
    "branches": [],
    "counted": false,
    "subject": "",
    "preview": ""
  },
  {
    "id": "note-35",
    "row_code": "B",
    "day_label": "Day 0 +3h",
    "channel": "note",
    "label": "Same Day 0–2 as row D",
    "body": "Same Day 0–2 as row D",
    "buttons": [],
    "branches": [],
    "counted": false,
    "subject": "",
    "preview": ""
  },
  {
    "id": "b-day-2-text",
    "row_code": "B",
    "day_label": "Day 2",
    "channel": "text",
    "label": "Picks \"90 days\" · instant",
    "subject": "",
    "preview": "",
    "body": "Got it, {{first_name}} — love that you're already working on it. We'll check back around {{check_back_date}}. Your plan stays saved in PREPHUB.\nQuestions? Just reply\n— we answer fast.\nReply STOP to opt out.",
    "buttons": [
      {
        "label": "My PREPHUB plan",
        "url": "{{credit_url}}"
      }
    ],
    "branches": [],
    "counted": false,
    "state_variant": ""
  },
  {
    "id": "note-37",
    "row_code": "B",
    "day_label": "Day 3-Day 60",
    "channel": "note",
    "label": "Quiet — no credit nudges until 7 days before their date · PREPHUB Live + holidays only",
    "body": "Quiet — no credit nudges until 7 days before their date · PREPHUB Live + holidays only",
    "buttons": [],
    "branches": [],
    "counted": false,
    "subject": "",
    "preview": ""
  },
  {
    "id": "b-later-monthly-email",
    "row_code": "B",
    "day_label": "Later/Monthly",
    "channel": "email",
    "label": "Day 85 · 7 days before their date",
    "subject": "Almost time — let's see your progress",
    "preview": "We check back in 7 days",
    "body": "DPA HELP CENTER · PREPHUB\nAlmost timeYou told us your credit plan would be done around {{check_back_date}}. Pull fresh reports and upload them in PREPHUB → Gather My Three Credit Reports. Your free analysis shows what changed.\nUpload my new reports\nNeed more time?\nPick a new date",
    "buttons": [
      {
        "label": "Upload my new reports",
        "url": "{{credit_url}}"
      },
      {
        "label": "Pick a new date",
        "url": ""
      }
    ],
    "branches": [],
    "counted": true,
    "state_variant": ""
  },
  {
    "id": "b-later-monthly-call",
    "row_code": "B",
    "day_label": "Later/Monthly",
    "channel": "call",
    "label": "Day 92 · their date",
    "subject": "",
    "preview": "",
    "body": "Hi {{first_name}}, this is Daisy with DPA Help Center. You told us your credit plan would be done about now — is your credit ready?",
    "buttons": [],
    "branches": [
      "Ready\"I'll text you the link to upload your new reports.\"",
      "Not yet\"When should we check back?\" New date saved",
      "Not yet twiceOffers our plans or free tools",
      "VoicemailSame question by text"
    ],
    "counted": true,
    "state_variant": ""
  },
  {
    "id": "b-100-email",
    "row_code": "B",
    "day_label": "100%",
    "channel": "email",
    "label": "Credit ready",
    "subject": "Credit is done, {{first_name}} 🎉",
    "preview": "Your readiness score just hit 100%",
    "body": "Your readiness score just hit 100%. Next: start your application.",
    "buttons": [
      {
        "label": "Start my application",
        "url": "{{application_url}}"
      }
    ],
    "branches": [],
    "counted": false,
    "state_variant": ""
  },
  {
    "id": "note-41",
    "row_code": "C",
    "day_label": "Day 0 +3h",
    "channel": "note",
    "label": "Same Day 0–2 as row D",
    "body": "Same Day 0–2 as row D",
    "buttons": [],
    "branches": [],
    "counted": false,
    "subject": "",
    "preview": ""
  },
  {
    "id": "c-day-2-email",
    "row_code": "C",
    "day_label": "Day 2",
    "channel": "email",
    "label": "Picks \"do it myself\" · instant",
    "subject": "Step 1: your 3 credit reports",
    "preview": "Free · about 5 minutes",
    "body": "DPA HELP CENTER · PREPHUB\nLet's get your 3 reportsLove it, {{first_name}} — doing it yourself, free.\n1Gather My Three Credit Reports\n\n2My Free Homebuyer Credit Analysis\n\n3Start My Disputes\n\n4Track Your Progress\nCredit · step 1 of 4How to get your 3 credit reports\n60 sec\n\nUpload my reports",
    "buttons": [
      {
        "label": "Upload my reports",
        "url": "{{credit_url}}"
      }
    ],
    "branches": [],
    "counted": false,
    "state_variant": ""
  },
  {
    "id": "c-day-3-email",
    "row_code": "C",
    "day_label": "Day 3",
    "channel": "email",
    "label": "Step 1 done · instant",
    "subject": "Reports in — your free analysis is ready",
    "preview": "Nice work, {{first_name}}",
    "body": "DPA HELP CENTER · PREPHUB\nYour free analysis is readyNice work, {{first_name}} 🔥 Your 3 reports are in — that's the hardest part.\n✓Gather My Three Credit Reports\n\n2My Free Homebuyer Credit Analysis\n\n3Start My Disputes\n\n4Track Your Progress\nCredit · step 2 of 4\nSee my free credit analysis",
    "buttons": [
      {
        "label": "See my free credit analysis",
        "url": "{{credit_url}}"
      }
    ],
    "branches": [],
    "counted": false,
    "state_variant": ""
  },
  {
    "id": "c-day-5-email",
    "row_code": "C",
    "day_label": "Day 5",
    "channel": "email",
    "label": "Step 2 done · instant",
    "subject": "Here's exactly what to fix first",
    "preview": "Next: start your disputes",
    "body": "DPA HELP CENTER · PREPHUB\nWhat to fix firstYour analysis shows the top items. PREPHUB drafts the letters with you.\n✓Gather My Three Credit Reports\n\n✓My Free Homebuyer Credit Analysis\n\n3Start My Disputes\n\n4Track Your Progress\nCredit · step 3 of 4\nStart my disputes\nWant help instead?\nSee plans",
    "buttons": [
      {
        "label": "Start my disputes",
        "url": "{{credit_url}}"
      },
      {
        "label": "See plans",
        "url": "{{credit_url}}"
      }
    ],
    "branches": [],
    "counted": false,
    "state_variant": ""
  },
  {
    "id": "c-day-5-text",
    "row_code": "C",
    "day_label": "Day 5",
    "channel": "text",
    "label": "Or: 2 steps in one day",
    "subject": "",
    "preview": "",
    "body": "2 steps today, {{first_name}} — you're flying 🔥 Next up: your disputes, about 10 minutes 👇\nQuestions? Just reply\n— we answer fast.\nReply STOP to opt out.",
    "buttons": [
      {
        "label": "Start my disputes",
        "url": "{{credit_url}}"
      }
    ],
    "branches": [],
    "counted": false,
    "state_variant": ""
  },
  {
    "id": "c-day-7-email",
    "row_code": "C",
    "day_label": "Day 7",
    "channel": "email",
    "label": "Step 3 done · instant",
    "subject": "Disputes sent — the bureaus have 30 days",
    "preview": "Here's what happens next",
    "body": "DPA HELP CENTER · PREPHUB\nDisputes sentProud of you, {{first_name}} 🙌 The bureaus have 30 days to respond. Log every reply in PREPHUB.\n✓Gather My Three Credit Reports\n\n✓My Free Homebuyer Credit Analysis\n\n✓Start My Disputes\n\n4Track Your Progress\nCredit · step 4 of 4\nTrack my progress",
    "buttons": [
      {
        "label": "Track my progress",
        "url": "{{credit_url}}"
      }
    ],
    "branches": [],
    "counted": false,
    "state_variant": ""
  },
  {
    "id": "note-47",
    "row_code": "C",
    "day_label": "Day 10-Day 30",
    "channel": "note",
    "label": "Bureaus have 30 days to respond · no nudges",
    "body": "Bureaus have 30 days to respond · no nudges",
    "buttons": [],
    "branches": [],
    "counted": false,
    "subject": "",
    "preview": ""
  },
  {
    "id": "c-day-45-text",
    "row_code": "C",
    "day_label": "Day 45",
    "channel": "text",
    "label": "30 days after disputes",
    "subject": "",
    "preview": "",
    "body": "{{first_name}}, it's been 30 days since your disputes. Pull fresh reports and see what moved 👇\nQuestions? Just reply\n— we answer fast.\nReply STOP to opt out.",
    "buttons": [
      {
        "label": "Track Your Progress",
        "url": "{{credit_url}}"
      }
    ],
    "branches": [],
    "counted": true,
    "state_variant": ""
  },
  {
    "id": "note-49",
    "row_code": "C",
    "day_label": "Later/Monthly",
    "channel": "note",
    "label": "Checkpoint text every 30 days until the analysis clears",
    "body": "Checkpoint text every 30 days until the analysis clears",
    "buttons": [],
    "branches": [],
    "counted": false,
    "subject": "",
    "preview": ""
  },
  {
    "id": "c-100-email",
    "row_code": "C",
    "day_label": "100%",
    "channel": "email",
    "label": "Analysis clears",
    "subject": "Credit is done, {{first_name}} 🎉",
    "preview": "Your readiness score just hit 100%",
    "body": "Your readiness score just hit 100%. Next: start your application.",
    "buttons": [
      {
        "label": "Start my application",
        "url": "{{application_url}}"
      }
    ],
    "branches": [],
    "counted": false,
    "state_variant": ""
  },
  {
    "id": "note-51",
    "row_code": "C2",
    "day_label": "Day 0 +3h",
    "channel": "note",
    "label": "Same Day 0–2 as row D",
    "body": "Same Day 0–2 as row D",
    "buttons": [],
    "branches": [],
    "counted": false,
    "subject": "",
    "preview": ""
  },
  {
    "id": "note-52",
    "row_code": "C2",
    "day_label": "Day 2",
    "channel": "note",
    "label": "Same as row C",
    "body": "Same as row C",
    "buttons": [],
    "branches": [],
    "counted": false,
    "subject": "",
    "preview": ""
  },
  {
    "id": "c2-day-3-email",
    "row_code": "C2",
    "day_label": "Day 3",
    "channel": "email",
    "label": "Step 1 done · instant",
    "subject": "Reports in — your free analysis is ready",
    "preview": "Nice work, {{first_name}}",
    "body": "DPA HELP CENTER · PREPHUB\nYour free analysis is readyNice work, {{first_name}} 🔥 Your 3 reports are in — that's the hardest part.\n✓Gather My Three Credit Reports\n\n2My Free Homebuyer Credit Analysis\n\n3Start My Disputes\n\n4Track Your Progress\nCredit · step 2 of 4\nSee my free credit analysis",
    "buttons": [
      {
        "label": "See my free credit analysis",
        "url": "{{credit_url}}"
      }
    ],
    "branches": [],
    "counted": false,
    "state_variant": ""
  },
  {
    "id": "c2-day-5-text",
    "row_code": "C2",
    "day_label": "Day 5",
    "channel": "text",
    "label": "Stopped at step 2",
    "subject": "",
    "preview": "",
    "body": "{{first_name}}, your free credit analysis is ready and waiting — it shows exactly what to fix first 👇\nQuestions? Just reply\n— we answer fast.\nReply STOP to opt out.",
    "buttons": [
      {
        "label": "See my analysis",
        "url": "{{credit_url}}"
      }
    ],
    "branches": [],
    "counted": true,
    "state_variant": ""
  },
  {
    "id": "c2-day-7-email",
    "row_code": "C2",
    "day_label": "Day 7",
    "channel": "email",
    "label": "Still stopped",
    "subject": "The 60-second how-to for your next step",
    "preview": "Takes a few minutes",
    "body": "DPA HELP CENTER · PREPHUB\nYou're one step awayYour free credit analysis, explained\n60 sec\nFrom the PREPHUB video library — then you're back on track.\nWatch + continue",
    "buttons": [
      {
        "label": "Watch + continue",
        "url": ""
      }
    ],
    "branches": [],
    "counted": true,
    "state_variant": ""
  },
  {
    "id": "c2-day-10-call",
    "row_code": "C2",
    "day_label": "Day 10",
    "channel": "call",
    "label": "Still stopped",
    "subject": "",
    "preview": "",
    "body": "Hi {{first_name}}, this is Daisy with DPA Help Center. I saw you stopped at step 2 — want me to walk you through it right now?",
    "buttons": [],
    "branches": [
      "YesWalks them through, texts the link",
      "LaterPicks a time, texts a reminder",
      "VoicemailShort message + recap text"
    ],
    "counted": true,
    "state_variant": ""
  },
  {
    "id": "c2-day-21-email",
    "row_code": "C2",
    "day_label": "Day 21",
    "channel": "email",
    "label": "Still stopped",
    "subject": "Want us to handle it?",
    "preview": "You already did the hard part",
    "body": "DPA HELP CENTER · PREPHUB\nWant a hand?You already did the hard part, {{first_name}}. Let our team take it from here — or keep going free.Instant Prep Plan$49.97Roadmap + checklist\nI want to start this plan\nAgent Review + Plan$97A person reviews it with you\nI want to start this plan\nCredit Pathway$249Guided path to your first home\nI want to start this plan\nCredit Sweep + Tradeline$699Specialist review · disputes via our credit partner\nI want to start this plan\n\nKeep going myself",
    "buttons": [
      {
        "label": "I want to start this plan",
        "url": ""
      },
      {
        "label": "I want to start this plan",
        "url": ""
      },
      {
        "label": "I want to start this plan",
        "url": ""
      },
      {
        "label": "I want to start this plan",
        "url": ""
      },
      {
        "label": "Keep going myself",
        "url": "{{credit_url}}"
      }
    ],
    "branches": [],
    "counted": true,
    "state_variant": ""
  },
  {
    "id": "c2-day-30-text",
    "row_code": "C2",
    "day_label": "Day 30",
    "channel": "text",
    "label": "Still stopped",
    "subject": "",
    "preview": "",
    "body": "{{first_name}}, down payment assistance funds are limited each year. Let's finish your credit while they're available 👇\nQuestions? Just reply\n— we answer fast.\nReply STOP to opt out.",
    "buttons": [
      {
        "label": "Pick up where I left off",
        "url": "{{credit_url}}"
      }
    ],
    "branches": [],
    "counted": true,
    "state_variant": ""
  },
  {
    "id": "c2-later-monthly-email",
    "row_code": "C2",
    "day_label": "Later/Monthly",
    "channel": "email",
    "label": "Monthly",
    "subject": "Your next step is still waiting",
    "preview": "Whenever you're ready",
    "body": "DPA HELP CENTER · PREPHUB\nThe door is still openOne step and you're moving toward your first home again, {{first_name}}.\nPick up where I left off",
    "buttons": [
      {
        "label": "Pick up where I left off",
        "url": "{{credit_url}}"
      }
    ],
    "branches": [],
    "counted": true,
    "state_variant": ""
  },
  {
    "id": "note-60",
    "row_code": "C2",
    "day_label": "100%",
    "channel": "note",
    "label": "Finishes the step → back to row C",
    "body": "Finishes the step → back to row C",
    "buttons": [],
    "branches": [],
    "counted": false,
    "subject": "",
    "preview": ""
  },
  {
    "id": "q-any-day-text",
    "row_code": "Q",
    "day_label": "Any day",
    "channel": "text",
    "label": "Instant · AI answers",
    "subject": "",
    "preview": "",
    "body": "Do I have to pay for the analysis? >> No — My Free Homebuyer Credit Analysis is free in PREPHUB and takes about 2 minutes. Here's your link 👇",
    "buttons": [
      {
        "label": "My Free Homebuyer Credit Analysis",
        "url": "{{credit_url}}"
      }
    ],
    "branches": [],
    "counted": false,
    "state_variant": ""
  },
  {
    "id": "q-any-day-email",
    "row_code": "Q",
    "day_label": "Any day",
    "channel": "email",
    "label": "Needs a person",
    "subject": "Our team will follow up",
    "preview": "About your question",
    "body": "DPA HELP CENTER · PREPHUB\nGreat question, {{first_name}}Our team will email you within 1 business day. In the meantime, your next PREPHUB step is ready.\nOpen my next step",
    "buttons": [
      {
        "label": "Open my next step",
        "url": "{{credit_url}}"
      }
    ],
    "branches": [],
    "counted": false,
    "state_variant": ""
  },
  {
    "id": "s-any-day-email",
    "row_code": "S",
    "day_label": "Any day",
    "channel": "email",
    "label": "DIY → wants help",
    "subject": "Here's our team, right away",
    "preview": "You already did the hard part",
    "body": "DPA HELP CENTER · PREPHUB\nLet us helpEverything you've done stays saved.Instant Prep Plan$49.97Roadmap + checklist\nI want to start this plan\nAgent Review + Plan$97A person reviews it with you\nI want to start this plan\nCredit Pathway$249Guided path to your first home\nI want to start this plan\nCredit Sweep + Tradeline$699Specialist review · disputes via our credit partner\nI want to start this plan",
    "buttons": [
      {
        "label": "I want to start this plan",
        "url": ""
      },
      {
        "label": "I want to start this plan",
        "url": ""
      },
      {
        "label": "I want to start this plan",
        "url": ""
      },
      {
        "label": "I want to start this plan",
        "url": ""
      }
    ],
    "branches": [],
    "counted": false,
    "state_variant": ""
  },
  {
    "id": "s-any-day-email-2",
    "row_code": "S",
    "day_label": "Any day",
    "channel": "email",
    "label": "Own plan → not yet twice",
    "subject": "Want a hand finishing it?",
    "preview": "No pressure",
    "body": "DPA HELP CENTER · PREPHUB\nWant a hand?Your plan, our plan, or free tools — your progress stays saved.\nSee our plans\n\nDo it myself — free",
    "buttons": [
      {
        "label": "See our plans",
        "url": "{{credit_url}}"
      },
      {
        "label": "Do it myself — free",
        "url": "{{credit_url}}"
      }
    ],
    "branches": [],
    "counted": true,
    "state_variant": ""
  },
  {
    "id": "s-any-day-email-3",
    "row_code": "S",
    "day_label": "Any day",
    "channel": "email",
    "label": "Plan → doing it myself",
    "subject": "Start free in PREPHUB",
    "preview": "Right where you are",
    "body": "DPA HELP CENTER · PREPHUB\nStart free\n1Gather My Three Credit Reports\n\n2My Free Homebuyer Credit Analysis\n\n3Start My Disputes\n\n4Track Your Progress\nCredit · step 1 of 4\nStart step 1",
    "buttons": [
      {
        "label": "Start step 1",
        "url": "{{credit_url}}"
      }
    ],
    "branches": [],
    "counted": false,
    "state_variant": ""
  },
  {
    "id": "s-any-day-email-4",
    "row_code": "S",
    "day_label": "Any day",
    "channel": "email",
    "label": "\"I didn't choose a plan\"",
    "subject": "Your credit, your way",
    "preview": "Same decision email as Row D Day 2",
    "body": "DPA HELP CENTER · PREPHUB\nYour credit, your way{{first_name}}, you're {{readiness_score}}% ready. Credit is the last piece between you and 100% — and there's no wrong way to finish it. 1 · GET HELP FROM OUR TEAMInstant Prep Plan$49.97Roadmap + checklist\nI want to start this plan\nAgent Review + Plan$97A person reviews it with you\nI want to start this plan\nCredit Pathway$249Guided path to your first home\nI want to start this plan\nCredit Sweep + Tradeline$699Specialist review · disputes via our credit partner\nI want to start this plan\n2 · I ALREADY HAVE A CREDIT PLAN When do you expect it to be done? We'll check back then.\n30 days\n\n60 days\n\n90 days\n\nOther\n3 · I'LL DO IT MYSELF\nStart free in PREPHUB",
    "buttons": [
      {
        "label": "I want to start this plan",
        "url": ""
      },
      {
        "label": "I want to start this plan",
        "url": ""
      },
      {
        "label": "I want to start this plan",
        "url": ""
      },
      {
        "label": "I want to start this plan",
        "url": ""
      },
      {
        "label": "30 days",
        "url": ""
      },
      {
        "label": "60 days",
        "url": ""
      },
      {
        "label": "90 days",
        "url": ""
      },
      {
        "label": "Other",
        "url": ""
      },
      {
        "label": "Start free in PREPHUB",
        "url": "{{credit_url}}"
      }
    ],
    "branches": [],
    "counted": false,
    "state_variant": ""
  },
  {
    "id": "o-any-day-text",
    "row_code": "O",
    "day_label": "Any day",
    "channel": "text",
    "label": "Texts STOP",
    "subject": "",
    "preview": "",
    "body": "You're unsubscribed from DPA Help Center texts. No more texts. Reply START to rejoin.",
    "buttons": [],
    "branches": [],
    "counted": false,
    "state_variant": ""
  },
  {
    "id": "o-any-day-text-2",
    "row_code": "O",
    "day_label": "Any day",
    "channel": "text",
    "label": "Misses Daisy",
    "subject": "",
    "preview": "",
    "body": "Sorry I missed you, {{first_name}} — it's Daisy with DPA Help Center. Here's what I was calling about 👇\nQuestions? Just reply\n— we answer fast.\nReply STOP to opt out.",
    "buttons": [
      {
        "label": "Open my next step",
        "url": "{{credit_url}}"
      }
    ],
    "branches": [],
    "counted": true,
    "state_variant": ""
  },
  {
    "id": "o-any-day-email",
    "row_code": "O",
    "day_label": "Any day",
    "channel": "email",
    "label": "After STOP · texts become emails",
    "subject": "Your 2-week check-in",
    "preview": "Was a text — now an email",
    "body": "DPA HELP CENTER · PREPHUB\nProgress check-inYour credit is in motion, {{first_name}}. Anything new on your report? Log it in PREPHUB.\nTrack my progress",
    "buttons": [
      {
        "label": "Track my progress",
        "url": "{{credit_url}}"
      }
    ],
    "branches": [],
    "counted": true,
    "state_variant": ""
  },
  {
    "id": "r-any-day-email",
    "row_code": "R",
    "day_label": "Any day",
    "channel": "email",
    "label": "Instant",
    "subject": "Welcome back — right where you left off",
    "preview": "Your plan is saved",
    "body": "DPA HELP CENTER · PREPHUB\nWelcome back, {{first_name}} 👋Your plan is right where you left it. Pick up at your next step.\n✓Gather My Three Credit Reports\n\n2My Free Homebuyer Credit Analysis\n\n3Start My Disputes\n\n4Track Your Progress\nCredit · step 2 of 4\nContinue my step",
    "buttons": [
      {
        "label": "Continue my step",
        "url": "{{credit_url}}"
      }
    ],
    "branches": [],
    "counted": false,
    "state_variant": ""
  },
  {
    "id": "handoff-100-email",
    "row_code": "Handoff",
    "day_label": "100%",
    "channel": "email",
    "label": "Credit done · email",
    "subject": "Credit is done, {{first_name}} 🎉",
    "preview": "Your readiness score just hit 100%",
    "body": "Your readiness score just hit 100%. Next: start your application.",
    "buttons": [
      {
        "label": "Start my application",
        "url": "{{application_url}}"
      }
    ],
    "branches": [],
    "counted": false,
    "state_variant": ""
  },
  {
    "id": "handoff-100-text",
    "row_code": "Handoff",
    "day_label": "100%",
    "channel": "text",
    "label": "Credit done · text",
    "subject": "",
    "preview": "",
    "body": "Your readiness score just hit 100%. Next: start your application.",
    "buttons": [
      {
        "label": "Start my application",
        "url": "{{application_url}}"
      }
    ],
    "branches": [],
    "counted": false,
    "state_variant": ""
  },
  {
    "id": "handoff-100-email-2",
    "row_code": "Handoff",
    "day_label": "100%",
    "channel": "email",
    "label": "Application not started · follow-up",
    "subject": "Ready to start your application?",
    "preview": "Your secure application link is ready",
    "body": "{{first_name}}, you reached 100% readiness. Start your application when you’re ready to take the next step.",
    "buttons": [
      {
        "label": "Start my application",
        "url": "{{application_url}}"
      }
    ],
    "branches": [],
    "counted": true,
    "state_variant": ""
  },
  {
    "id": "handoff-application-submitted-email",
    "row_code": "Handoff",
    "day_label": "100%",
    "channel": "email",
    "label": "Application submitted · instant",
    "subject": "Application in — book your call",
    "preview": "Choose a time to speak with your loan officer",
    "body": "{{first_name}}, your application is in. Choose a time to speak with your loan officer.",
    "buttons": [
      {
        "label": "Book my call",
        "url": "{{booking_url}}"
      }
    ],
    "branches": [],
    "counted": false,
    "state_variant": ""
  }
]
$credit_journey$::jsonb) with ordinality as seed(item, position);
