-- Credit track, Dec 26 2026: emails go to everyone we have permission to email, it starts at the first login, and people who are working are left alone.
do $do$
declare d text; n text;
begin
  d := pg_get_functiondef('public.prephub_credit_journey_send_allowed(uuid)'::regprocedure);
  n := replace(d,'public.prephub_audit_allowed_email(l.id)','public.prephub_audit_consent_email_allowed(l.id)');
  if n = d then raise exception 'credit email rule not found'; end if;
  execute n;

  select pg_get_functiondef(p.oid) into d from pg_proc p where p.proname='prephub_credit_journey_facts' and p.pronamespace='public'::regnamespace;
  n := replace(d,'''archived'',l.archived_at','''active_at'',private.prephub_quiet_since(l.id,l.claimed_at),
    -- A call with the credit team, booked on their calendar.
    ''call_at'',(select max(b.starts_at) from public.ws_bookings b where lower(b.client_email)=lower(l.email) and b.canceled_at is null and b.status<>''canceled''),
    -- Already a credit repair client in CreditLeve.
    ''with_team'',exists(select from public.ws_leads c join public.ws_workspaces w on w.id=c.workspace_id and w.industry=''credit repair'' where lower(c.email)=lower(l.email) and c.section in (''ready'',''client'')),
    ''credit_partner'',exists(select from private.prephub_referral_partners r where r.enabled and r.service=''Credit repair''),
    ''archived'',l.archived_at');
  if n = d then raise exception 'credit facts not found'; end if;
  execute n;

  -- Credit people have their own texts, so the general "pick up where you left off" ones skip them.
  d := pg_get_functiondef('public.prephub_sms_claim()'::regprocedure);
  n := replace(d,'and l.next_section is not null','and l.next_section is not null and not (l.next_section=''credit'' and public.prephub_credit_journey_released(l.id))');
  if n = d then raise exception 'step texts not found'; end if;
  execute n;
end $do$;

-- The words, one row for each message. Existing messages are rewritten in place; new ones go at the end of the list.
with t as (select r.*, row_number() over () n from jsonb_to_recordset($tpl$[
 {
  "id": "d-day-0-3h-text",
  "row_code": "D",
  "day_label": "Day 0 +3h",
  "channel": "text",
  "label": "Right after they log in",
  "subject": "",
  "preview": "",
  "body": "Good to see you in PREPHUB, {{first_name}}. Step 1 is getting your three credit reports. It takes about 5 minutes:\nQuestions? Just reply. We answer fast. Reply STOP to opt out.",
  "buttons": [
   {
    "label": "Start step 1",
    "url": "{{credit_url}}"
   }
  ],
  "branches": []
 },
 {
  "id": "d-day-2-email",
  "row_code": "D",
  "day_label": "Day 2",
  "channel": "email",
  "label": "2 quiet days",
  "subject": "Your credit could be worth up to $35,000",
  "preview": "Here’s the score to aim for.",
  "body": "{{first_name}}, you’re **{{readiness_score}}% ready**, and credit is what’s left.\n\nHere’s why it matters so much. Florida Hometown Heroes gives up to $35,000 toward your down payment / closing costs if you qualify. To get it, you need a credit score of **at least 640**.\n\nSo this isn’t just about a better score. It could be the difference between getting that help and coming up with the money yourself.\n\n**Want help with it?**\nBook a free 15-minute call with our credit team. They’ll look at where you are, what’s pulling your score down, and what it would take to fix it. If you want them to do the work for you, that’s a paid service, and you’ll know the cost before you decide.\n\n**Want to do it yourself?**\nPREPHUB walks you through it for free, one step at a time.",
  "buttons": [
   {
    "label": "Book my credit call",
    "url": "{{call_url}}"
   },
   {
    "label": "Get my three reports",
    "url": "{{credit_url}}"
   }
  ],
  "branches": []
 },
 {
  "id": "d-day-5-text",
  "row_code": "D",
  "day_label": "Day 5",
  "channel": "text",
  "label": "5 quiet days",
  "subject": "",
  "preview": "",
  "body": "Hi {{first_name}}, a 640 credit score could open the door to up to $35,000 toward your home if you qualify. Want help getting there? Reply CREDIT and we'll call you, or pick a time:\nQuestions? Just reply. We answer fast. Reply STOP to opt out.",
  "buttons": [
   {
    "label": "Book my credit call",
    "url": "{{call_url}}"
   }
  ],
  "branches": []
 },
 {
  "id": "d-day-7-call",
  "row_code": "D",
  "day_label": "Day 7",
  "channel": "call",
  "label": "7 quiet days",
  "subject": "",
  "preview": "",
  "body": "Hi {{first_name}}, this is Daisy, the AI assistant at DPA Help Center. Credit is the last big piece before your down payment help. Would you like a free call with our credit team, or are you working on it yourself?",
  "buttons": [],
  "branches": [
   "Wants the call — Text their booking link",
   "Doing it myself — Offer step 1, the three reports",
   "Not now — Ask when to check back",
   "Voicemail — Short message + booking link by text"
  ]
 },
 {
  "id": "d-day-10-email",
  "row_code": "D",
  "day_label": "Day 10",
  "channel": "email",
  "label": "10 quiet days",
  "subject": "What’s really moving your credit score",
  "preview": "Five things, in plain English.",
  "body": "Your score can feel like a mystery. It mostly comes down to a few things, {{first_name}}.\n\n**1. Paying on time.** This is the biggest one. A payment more than 30 days late can stay on your report for seven years. If you’re behind on something, get caught up on that first.\n\n**2. How much of your cards you use.** Try to stay under 30% of your limit. On a card with a $1,000 limit, that means owing less than $300. Lower is even better.\n\n**3. Mistakes.** Look for accounts that aren’t yours, wrong balances, and the same debt listed twice. You can dispute those for free, and the credit bureaus usually have 30 days to look into it.\n\n**4. New credit.** Now isn’t the time to finance a car or open a store card. Wait until you have your keys.\n\n**5. Old collections.** Talk to us before you pay one. Paying it doesn’t always raise your score, and you may need that cash for your house.\n\nNot sure which one is hurting you? That’s what the call is for.",
  "buttons": [
   {
    "label": "Book my credit call",
    "url": "{{call_url}}"
   },
   {
    "label": "Get my three reports",
    "url": "{{credit_url}}"
   }
  ],
  "branches": []
 },
 {
  "id": "d-day-14-email",
  "row_code": "D",
  "day_label": "Day 14",
  "channel": "email",
  "label": "14 quiet days",
  "subject": "Your credit cards count twice",
  "preview": "Once in your score, and again in how much house you can buy.",
  "body": "Lenders look at more than your score, {{first_name}}. They also add up what you pay every month.\n\nIt’s called debt to income. They take your monthly bills, like car notes, credit cards and student loans, add your new house payment, and compare that to what you make before taxes.\n\n**Here’s an example.** Say you make $4,000 a month. You pay $600 on your bills, and the house would be $1,400. That’s $2,000, or 50%. Hometown Heroes stops at 50%.\n\nSo paying down one card can help you twice. It can help your score, and it frees up room for the house.\n\nPut your numbers in the calculator and see where you stand. It takes a couple of minutes. If you’re 1099, use your profit after write-offs. An estimate is fine.",
  "buttons": [
   {
    "label": "Open my calculator",
    "url": "{{income_url}}"
   },
   {
    "label": "Book my credit call",
    "url": "{{call_url}}"
   }
  ],
  "branches": []
 },
 {
  "id": "d-day-21-email",
  "row_code": "D",
  "day_label": "Day 21",
  "channel": "email",
  "label": "21 quiet days",
  "subject": "Is it worth paying for credit help?",
  "preview": "An honest answer.",
  "body": "Let’s talk about it straight, {{first_name}}.\n\nYou can fix your credit yourself, for free. If you have one or two small things on your report and the time to stay on top of them, PREPHUB will show you how.\n\n**People usually get help when:**\nThey have several collections or charge-offs.\nThere are accounts on their report that aren’t theirs.\nThey tried before and got stuck.\nThey just don’t have the time.\n\nIf that’s you, look at what’s on the other side. A 640 score could open the door to up to $35,000 toward your down payment / closing costs, if you qualify. Next to that, getting help can be well worth it.\n\nThe call is free. You’ll hear what they’d work on, what it costs and how long it could take. Then you decide.\n\nNobody can promise you a score, and be careful with anybody who does. What we can do is show you what’s in the way and work on it with you.",
  "buttons": [
   {
    "label": "Book my credit call",
    "url": "{{call_url}}"
   },
   {
    "label": "I’ll keep going myself",
    "url": "{{credit_url}}"
   }
  ],
  "branches": []
 },
 {
  "id": "d-day-30-email",
  "row_code": "D",
  "day_label": "Day 30",
  "channel": "email",
  "label": "30 quiet days",
  "subject": "The money won’t wait on your credit",
  "preview": "The last round was gone in about six months.",
  "body": "The last round of Florida Hometown Heroes had $50 million for down payment / closing costs. It was gone in about six months.\n\nCredit takes time too. A dispute alone can take 30 days. So if you wait for the next round to open before you start, you could miss it.\n\n{{first_name}}, the best time to start was last month. The next best time is today.\n\nTake 15 minutes with our credit team. You’ll leave knowing what to fix first and how long it could take. If you’d rather do it on your own, start with your three reports.",
  "buttons": [
   {
    "label": "Book my credit call",
    "url": "{{call_url}}"
   },
   {
    "label": "Get my three reports",
    "url": "{{credit_url}}"
   }
  ],
  "branches": []
 },
 {
  "id": "d-day-30-text",
  "row_code": "D",
  "day_label": "Day 30",
  "channel": "text",
  "label": "33 quiet days",
  "subject": "",
  "preview": "",
  "body": "{{first_name}}, the last Hometown Heroes round had $50 million. It was gone in about six months. Let's get your credit moving before the next one. Reply CREDIT and we'll call you, or pick a time:\nQuestions? Just reply. We answer fast. Reply STOP to opt out.",
  "buttons": [
   {
    "label": "Book my credit call",
    "url": "{{call_url}}"
   }
  ],
  "branches": []
 },
 {
  "id": "d-later-monthly-email",
  "row_code": "D",
  "day_label": "Later/Monthly",
  "channel": "email",
  "label": "Every month they stay quiet",
  "subject": "Where’s your credit score today?",
  "preview": "A quick check-in.",
  "body": "It’s been a little while, {{first_name}}. Take a minute and check your score.\n\n**If it’s 640 or higher,** put it in PREPHUB. That could finish your credit section and move you to your next step.\n\n**If it’s close,** paying down a card before the statement closes could help.\n\n**If it hasn’t moved,** something on your report is probably holding it back. Book a free call and we’ll look at it with you.",
  "buttons": [
   {
    "label": "Update my score",
    "url": "{{credit_url}}"
   },
   {
    "label": "Book my credit call",
    "url": "{{call_url}}"
   }
  ],
  "branches": []
 },
 {
  "id": "c-day-2-email",
  "row_code": "C",
  "day_label": "Day 2",
  "channel": "email",
  "label": "When they pick “do it myself”",
  "subject": "Step 1: your three credit reports",
  "preview": "Free, and it won’t hurt your score.",
  "body": "{{first_name}}, you’re doing it yourself. Good. Here’s how to start.\n\n**Get all three reports.** Equifax, Experian and TransUnion don’t always have the same things on them, and a mortgage lender looks at all three.\n\n**Get them for free.** AnnualCreditReport.com is the official site. You don’t need a card, and checking your own credit doesn’t lower your score.\n\n**Save each one as a PDF,** then upload it to PREPHUB. We’ll read them with you and show you what to look at first.\n\nIf you look at them and think “this is too much,” that’s okay. Book a call and we’ll go through them together.",
  "buttons": [
   {
    "label": "Upload my reports",
    "url": "{{credit_url}}"
   },
   {
    "label": "Book my credit call",
    "url": "{{call_url}}"
   }
  ],
  "branches": []
 },
 {
  "id": "c-day-3-email",
  "row_code": "C",
  "day_label": "Day 3",
  "channel": "email",
  "label": "When all three reports are in",
  "subject": "Your reports are in. Now let’s read them",
  "preview": "Your free analysis is ready.",
  "body": "Nice work, {{first_name}}. A lot of people never get this far.\n\nYour free analysis is ready. It goes through your reports and points out what could be hurting you with a lender, like late payments, collections, high card balances and things that don’t look right.\n\nOpen it and look at the first item. You don’t have to fix everything today. You just need to know where to start.",
  "buttons": [
   {
    "label": "See my free credit analysis",
    "url": "{{credit_url}}"
   }
  ],
  "branches": []
 },
 {
  "id": "c-day-5-email",
  "row_code": "C",
  "day_label": "Day 5",
  "channel": "email",
  "label": "When they finish the analysis",
  "subject": "Here’s what to fix first",
  "preview": "Start with what’s wrong, then what you owe.",
  "body": "Now you know what’s on there, {{first_name}}. Go in this order.\n\n**1. Things that are wrong.** An account that isn’t yours, a balance that’s off, or a debt listed twice. Dispute those first. PREPHUB helps you write the letters.\n\n**2. Anything past due.** Get caught up, even if it’s a small one.\n\n**3. Your card balances.** Get them under 30% of the limit, starting with the card closest to maxed out.\n\n**4. Old collections.** Ask us before you pay.\n\nIf your list is long, you don’t have to do it alone. Our credit team can take it from here. The first call is free.",
  "buttons": [
   {
    "label": "Start my disputes",
    "url": "{{credit_url}}"
   },
   {
    "label": "Book my credit call",
    "url": "{{call_url}}"
   }
  ],
  "branches": []
 },
 {
  "id": "c-day-7-email",
  "row_code": "C",
  "day_label": "Day 7",
  "channel": "email",
  "label": "When their disputes go out",
  "subject": "Your disputes are out. What happens now",
  "preview": "The bureaus usually have 30 days.",
  "body": "Good job, {{first_name}}. That was the hard part.\n\nThe credit bureaus usually have 30 days to look into it and write you back. **While you wait:**\nKeep copies of everything you sent.\nPay every bill on time, even if it’s just the minimum.\nDon’t open new credit or finance anything.\nKeep bringing your card balances down.\n\nWhen the answers come in, log them in PREPHUB so you can see what changed. If they say no and you know it’s wrong, call us. There may be more you can do.",
  "buttons": [
   {
    "label": "Track my progress",
    "url": "{{credit_url}}"
   },
   {
    "label": "Book my credit call",
    "url": "{{call_url}}"
   }
  ],
  "branches": []
 },
 {
  "id": "c-day-5-text",
  "row_code": "C",
  "day_label": "Day 5",
  "channel": "text",
  "label": "Two steps in one day",
  "subject": "",
  "preview": "",
  "body": "Two steps in one day, {{first_name}}. That's how it's done. Next up is your disputes, about 10 minutes:\nQuestions? Just reply. We answer fast. Reply STOP to opt out.",
  "buttons": [
   {
    "label": "Start my disputes",
    "url": "{{credit_url}}"
   }
  ],
  "branches": []
 },
 {
  "id": "c-day-45-text",
  "row_code": "C",
  "day_label": "Day 45",
  "channel": "text",
  "label": "30 days after their disputes",
  "subject": "",
  "preview": "",
  "body": "{{first_name}}, it's been 30 days since you sent your disputes. Pull fresh reports and see what changed:\nQuestions? Just reply. We answer fast. Reply STOP to opt out.",
  "buttons": [
   {
    "label": "Track my progress",
    "url": "{{credit_url}}"
   }
  ],
  "branches": []
 },
 {
  "id": "c2-day-3-email",
  "row_code": "C2",
  "day_label": "Day 3",
  "channel": "email",
  "label": "Reports in, analysis not opened",
  "subject": "Your reports are in. Don’t stop now",
  "preview": "The next step takes about two minutes.",
  "body": "{{first_name}}, you got all three reports in. The next part is the one that helps you most, and we already did the reading.\n\nYour free analysis is waiting. It shows you what a lender may ask about and what to fix first.\n\nIt takes about two minutes to look at.",
  "buttons": [
   {
    "label": "See my free credit analysis",
    "url": "{{credit_url}}"
   }
  ],
  "branches": []
 },
 {
  "id": "c2-day-5-text",
  "row_code": "C2",
  "day_label": "Day 5",
  "channel": "text",
  "label": "Analysis still not opened",
  "subject": "",
  "preview": "",
  "body": "{{first_name}}, your free credit analysis is ready. It shows you what to fix first:\nQuestions? Just reply. We answer fast. Reply STOP to opt out.",
  "buttons": [
   {
    "label": "See my analysis",
    "url": "{{credit_url}}"
   }
  ],
  "branches": []
 },
 {
  "id": "c2-day-7-email",
  "row_code": "C2",
  "day_label": "Day 7",
  "channel": "email",
  "label": "Analysis still not opened",
  "subject": "You’re one look away from knowing",
  "preview": "See what’s holding your score back.",
  "body": "{{first_name}}, your three reports are already in PREPHUB. All that’s left is to look at what they say.\n\nSome people are nervous to open it. That’s normal. But what’s on there is on there either way, and once you see it, you can do something about it.\n\nIf you’d rather have somebody go through it with you, book a free call. They’ll walk you through it.",
  "buttons": [
   {
    "label": "See what to fix first",
    "url": "{{credit_url}}"
   },
   {
    "label": "Book my credit call",
    "url": "{{call_url}}"
   }
  ],
  "branches": []
 },
 {
  "id": "c2-day-10-call",
  "row_code": "C2",
  "day_label": "Day 10",
  "channel": "call",
  "label": "Still stopped",
  "subject": "",
  "preview": "",
  "body": "Hi {{first_name}}, this is Daisy, the AI assistant at DPA Help Center. I saw your credit reports are in. Want me to set you up with a free call so our credit team can go over them with you?",
  "buttons": [],
  "branches": [
   "Yes — Text their booking link",
   "Doing it myself — Text the analysis link",
   "Voicemail — Short message + booking link by text"
  ]
 },
 {
  "id": "c2-fix-email",
  "row_code": "C2",
  "day_label": "Day 3",
  "channel": "email",
  "label": "Saw the analysis, nothing fixed yet",
  "subject": "You know what’s wrong. Let’s fix one thing",
  "preview": "Pick the easiest one and start there.",
  "body": "{{first_name}}, you’ve seen what’s on your reports. Knowing is good. Fixing is what moves your score.\n\nDon’t try to do it all. **Pick one:**\nSomething is wrong on your report? Send that dispute.\nA card is close to the limit? Put your next extra dollars there.\nBehind on a bill? Call them and get caught up.\n\nIf your reports are clean and it’s mostly card balances, you may not need a dispute at all.\n\nLooking at a long list? This is where a lot of people hand it to our credit team. The first call is free, and you’ll know the cost before you decide.",
  "buttons": [
   {
    "label": "Book my credit call",
    "url": "{{call_url}}"
   },
   {
    "label": "Start my disputes",
    "url": "{{credit_url}}"
   }
  ],
  "branches": []
 },
 {
  "id": "c2-fix-text",
  "row_code": "C2",
  "day_label": "Day 10",
  "channel": "text",
  "label": "Still nothing fixed",
  "subject": "",
  "preview": "",
  "body": "{{first_name}}, your credit list is still waiting. Want us to take it off your hands? Reply CREDIT and we'll call you, or pick a time:\nQuestions? Just reply. We answer fast. Reply STOP to opt out.",
  "buttons": [
   {
    "label": "Book my credit call",
    "url": "{{call_url}}"
   }
  ],
  "branches": []
 },
 {
  "id": "c2-day-21-email",
  "row_code": "C2",
  "day_label": "Day 21",
  "channel": "email",
  "label": "Still stopped after three weeks",
  "subject": "Want us to take it from here?",
  "preview": "You already did the first part.",
  "body": "{{first_name}}, you already did what most people don’t. You pulled your reports and put them in one place.\n\nIf life got busy, let our credit team pick it up. They already have a head start because your reports are in.\n\n**On the call, they’ll tell you:**\nWhat’s hurting your score the most.\nWhat can be disputed and what can’t.\nWhat it costs if you want them to do it.\nAbout how long it could take.\n\nIt’s 15 minutes and it’s free. Remember what you’re working toward: up to $35,000 toward your down payment / closing costs, if you qualify.",
  "buttons": [
   {
    "label": "Book my credit call",
    "url": "{{call_url}}"
   },
   {
    "label": "I’ll keep going myself",
    "url": "{{credit_url}}"
   }
  ],
  "branches": []
 },
 {
  "id": "c2-day-30-text",
  "row_code": "C2",
  "day_label": "Day 30",
  "channel": "text",
  "label": "Still stopped after a month",
  "subject": "",
  "preview": "",
  "body": "{{first_name}}, the last Hometown Heroes round had $50 million, gone in about six months. Your reports are already in. Let's finish before the next one. Reply CREDIT and we'll call you, or pick a time:\nQuestions? Just reply. We answer fast. Reply STOP to opt out.",
  "buttons": [
   {
    "label": "Book my credit call",
    "url": "{{call_url}}"
   }
  ],
  "branches": []
 },
 {
  "id": "c2-later-monthly-email",
  "row_code": "C2",
  "day_label": "Later/Monthly",
  "channel": "email",
  "label": "Every month they stay quiet",
  "subject": "Your credit reports are getting old",
  "preview": "Lenders want to see what’s there now.",
  "body": "{{first_name}}, the reports you uploaded are at least a couple of months old, and things may have changed since then.\n\nPull fresh ones and add them to PREPHUB, so you’re working on what’s really there today.\n\nOr skip the homework. Book a free call and our credit team will go over it with you.",
  "buttons": [
   {
    "label": "Upload my new reports",
    "url": "{{credit_url}}"
   },
   {
    "label": "Book my credit call",
    "url": "{{call_url}}"
   }
  ],
  "branches": []
 },
 {
  "id": "a-day-2-email",
  "row_code": "A",
  "day_label": "Day 2",
  "channel": "email",
  "label": "When they ask for a plan on the site",
  "subject": "You did it. Your request is in",
  "preview": "Pick a time so you don’t have to wait.",
  "body": "That’s a big step toward your first home, {{first_name}}. We got your **{{chosen_plan}}** request.\n\nOur credit team will reach out to you. If you don’t want to wait, pick a time now.\n\n**Have these ready if you can:** your three credit reports, and a list of anything you already know is wrong.",
  "buttons": [
   {
    "label": "Book my credit call",
    "url": "{{call_url}}"
   },
   {
    "label": "Open my next PREPHUB step",
    "url": "{{credit_url}}"
   }
  ],
  "branches": []
 },
 {
  "id": "a-day-21-text",
  "row_code": "A",
  "day_label": "Day 21",
  "channel": "text",
  "label": "When it’s going well",
  "subject": "",
  "preview": "",
  "body": "{{first_name}}, your credit is moving. Anything new on your report? Log it in PREPHUB so we can see your progress:\nQuestions? Just reply. We answer fast. Reply STOP to opt out.",
  "buttons": [
   {
    "label": "Track my progress",
    "url": "{{credit_url}}"
   }
  ],
  "branches": []
 },
 {
  "id": "a2-day-14-text",
  "row_code": "A2",
  "day_label": "Day 14",
  "channel": "text",
  "label": "14 quiet days",
  "subject": "",
  "preview": "",
  "body": "{{first_name}}, your credit plan is still here. Want to talk it over? Reply CREDIT and we'll call you, or pick a time:\nQuestions? Just reply. We answer fast. Reply STOP to opt out.",
  "buttons": [
   {
    "label": "Book my credit call",
    "url": "{{call_url}}"
   }
  ],
  "branches": []
 },
 {
  "id": "a2-day-30-call",
  "row_code": "A2",
  "day_label": "Day 30",
  "channel": "call",
  "label": "30 quiet days",
  "subject": "",
  "preview": "",
  "body": "Hi {{first_name}}, this is Daisy, the AI assistant at DPA Help Center. I'm calling about your credit plan. Would you like to get it started, or talk with our credit team first? The last Hometown Heroes round was gone in about six months, so I want you ready.",
  "buttons": [],
  "branches": [
   "Start it — Text their booking link",
   "Talk first — Text their booking link",
   "Doing it myself — Text the free steps",
   "Voicemail — Short message + booking link by text"
  ]
 },
 {
  "id": "a2-later-monthly-email",
  "row_code": "A2",
  "day_label": "Later/Monthly",
  "channel": "email",
  "label": "Every month they stay quiet",
  "subject": "Still want help with your credit?",
  "preview": "Pick a time and we’ll get it moving.",
  "body": "{{first_name}}, you asked about credit help a while back, and we don’t want to leave you hanging.\n\nIf you still want it, book a call and we’ll pick up where you left off. If you changed your mind, that’s okay too. PREPHUB’s free steps are there whenever you want them.",
  "buttons": [
   {
    "label": "Book my credit call",
    "url": "{{call_url}}"
   },
   {
    "label": "Start step 1",
    "url": "{{credit_url}}"
   }
  ],
  "branches": []
 },
 {
  "id": "b-day-2-text",
  "row_code": "B",
  "day_label": "Day 2",
  "channel": "text",
  "label": "When they already have their own plan",
  "subject": "",
  "preview": "",
  "body": "Got it, {{first_name}}. Glad you're already working on it. We'll check back around {{check_back_date}}. Your plan stays saved in PREPHUB:\nQuestions? Just reply. We answer fast. Reply STOP to opt out.",
  "buttons": [
   {
    "label": "My PREPHUB plan",
    "url": "{{credit_url}}"
   }
  ],
  "branches": []
 },
 {
  "id": "b-later-monthly-email",
  "row_code": "B",
  "day_label": "Later/Monthly",
  "channel": "email",
  "label": "7 days before their date",
  "subject": "Almost time. How’s your credit looking?",
  "preview": "You told us it would be done about now.",
  "body": "{{first_name}}, you told us your credit would be ready around **{{check_back_date}}**.\n\nPull fresh reports and upload them to PREPHUB. Your free analysis will show you what changed.\n\n**At 640 or higher?** Put your score in and move to your next step.\n\n**Not there yet?** Book a free call. A second set of eyes might catch something.",
  "buttons": [
   {
    "label": "Upload my new reports",
    "url": "{{credit_url}}"
   },
   {
    "label": "Book my credit call",
    "url": "{{call_url}}"
   }
  ],
  "branches": []
 },
 {
  "id": "s-any-day-email",
  "row_code": "S",
  "day_label": "Any day",
  "channel": "email",
  "label": "Doing it themselves, then wants help",
  "subject": "Let’s get you some help",
  "preview": "Everything you did is saved.",
  "body": "Good call, {{first_name}}. Everything you’ve already done is saved, so nobody is starting over.\n\nPick a time and our credit team will go over your reports with you. You’ll know the cost before you decide anything.",
  "buttons": [
   {
    "label": "Book my credit call",
    "url": "{{call_url}}"
   }
  ],
  "branches": []
 },
 {
  "id": "s-any-day-email-2",
  "row_code": "S",
  "day_label": "Any day",
  "channel": "email",
  "label": "Has their own plan, says “not yet” twice",
  "subject": "Want a second opinion on your credit?",
  "preview": "It’s free to ask.",
  "body": "{{first_name}}, credit work often takes longer than people think. If yours is dragging, let’s find out why.\n\nBook a free call. We’ll look at what’s been done and what’s left. You can stay with your own plan, let us help, or use PREPHUB’s free steps.",
  "buttons": [
   {
    "label": "Book my credit call",
    "url": "{{call_url}}"
   },
   {
    "label": "Start step 1",
    "url": "{{credit_url}}"
   }
  ],
  "branches": []
 },
 {
  "id": "s-any-day-email-3",
  "row_code": "S",
  "day_label": "Any day",
  "channel": "email",
  "label": "Had a plan, now doing it themselves",
  "subject": "Doing it yourself? Start here",
  "preview": "Your three reports come first.",
  "body": "No problem, {{first_name}}. PREPHUB’s steps are free.\n\nStart with your three credit reports, then open your free analysis to see what to fix first. If you ever want help, the call is always there.",
  "buttons": [
   {
    "label": "Start step 1",
    "url": "{{credit_url}}"
   },
   {
    "label": "Book my credit call",
    "url": "{{call_url}}"
   }
  ],
  "branches": []
 },
 {
  "id": "s-any-day-email-4",
  "row_code": "S",
  "day_label": "Any day",
  "channel": "email",
  "label": "“I didn’t choose a plan”",
  "subject": "Let’s sort out your credit plan",
  "preview": "Two ways to go.",
  "body": "Thanks for telling us, {{first_name}}. Nothing is charged.\n\nYou can talk it over with our credit team for free, or do it yourself in PREPHUB. Either way, the goal is a score of at least 640.",
  "buttons": [
   {
    "label": "Book my credit call",
    "url": "{{call_url}}"
   },
   {
    "label": "Start step 1",
    "url": "{{credit_url}}"
   }
  ],
  "branches": []
 },
 {
  "id": "o-any-day-text-2",
  "row_code": "O",
  "day_label": "Any day",
  "channel": "text",
  "label": "Daisy called and got no answer",
  "subject": "",
  "preview": "",
  "body": "Sorry I missed you, {{first_name}}. It's Daisy, the AI assistant at DPA Help Center. I was calling about your credit. Pick a time that works for you:\nQuestions? Just reply. We answer fast. Reply STOP to opt out.",
  "buttons": [
   {
    "label": "Book my credit call",
    "url": "{{call_url}}"
   }
  ],
  "branches": []
 },
 {
  "id": "o-any-day-email",
  "row_code": "O",
  "day_label": "Any day",
  "channel": "email",
  "label": "Can’t text them: two-week check-in",
  "subject": "Anything new on your credit?",
  "preview": "A quick two-week check-in.",
  "body": "{{first_name}}, is there anything new on your credit reports? Log it in PREPHUB so you can see your progress.\n\nIf something came back that you don’t understand, book a call and we’ll go over it.",
  "buttons": [
   {
    "label": "Track my progress",
    "url": "{{credit_url}}"
   },
   {
    "label": "Book my credit call",
    "url": "{{call_url}}"
   }
  ],
  "branches": []
 },
 {
  "id": "r-any-day-email",
  "row_code": "R",
  "day_label": "Any day",
  "channel": "email",
  "label": "When they come back",
  "subject": "Welcome back. You didn’t lose anything",
  "preview": "Pick up where you left off.",
  "body": "Good to see you, {{first_name}}. Everything you did is still saved.\n\nOpen PREPHUB to keep going, or book a call if you want somebody to help you figure out what’s next.",
  "buttons": [
   {
    "label": "Pick up where I left off",
    "url": "{{credit_url}}"
   },
   {
    "label": "Book my credit call",
    "url": "{{call_url}}"
   }
  ],
  "branches": []
 }
]$tpl$::jsonb)
  r(id text,row_code text,day_label text,channel text,label text,subject text,preview text,body text,buttons jsonb,branches jsonb))
insert into public.prephub_credit_journey_templates as x (id,position,row_code,day_label,channel,label,subject,preview,body,buttons,branches,counted)
select t.id, coalesce((select o.position from public.prephub_credit_journey_templates o where o.id=t.id),(select max(position) from public.prephub_credit_journey_templates)+t.n::integer),
  t.row_code,t.day_label,t.channel,t.label,t.subject,t.preview,t.body,t.buttons,t.branches,t.row_code in ('D','C2','A2') from t
on conflict (id) do update set day_label=excluded.day_label,label=excluded.label,subject=excluded.subject,preview=excluded.preview,body=excluded.body,buttons=excluded.buttons,branches=excluded.branches,
  video_slot=null,no_video_body=null,no_video_subject=null,no_video_preview=null;

-- The short closing line in every credit text.
update public.prephub_credit_journey_templates set body=replace(body,'Questions? Just reply — we answer fast.','Questions? Just reply. We answer fast.') where channel='text' and body like '%Just reply — we answer fast.%';

-- Anything still waiting from the old welcome and "Never logged in" messages is closed.
update private.credit_journey_deliveries d set status='blocked' from public.prephub_credit_journey_templates t where t.id=d.template_id and t.row_code in ('All','N') and d.status='queued' and d.test_run is null;
