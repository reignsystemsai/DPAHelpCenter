-- Jan 1 2027: booking a call is only for people at 100%. Everyone in the credit track is under 100%, so every "book my credit call" becomes their next step in PREPHUB.
do $do$
declare t jsonb := $tpl$[
 {
  "id": "a-day-2-email",
  "was": "That’s a big step toward your first home, {{first_name}}. We got your **{{chosen_plan}}** request.\n\nOur credit team will reach out to you. If you don’t want to wait, pick a time now.\n\n**Have these ready if you can:** your three credit reports, and a list of anything you already know is wrong.",
  "body": "That’s a big step toward your first home, {{first_name}}. We got your **{{chosen_plan}}** request.\n\nOur credit team will reach out to you. While you wait, keep moving in PREPHUB.\n\n**Have these ready if you can:** your three credit reports, and a list of anything you already know is wrong.",
  "buttons": [
   {
    "url": "{{credit_url}}",
    "label": "Open my next PREPHUB step"
   }
  ],
  "preview": "Keep moving while you wait.",
  "subject": "You did it. Your request is in"
 },
 {
  "id": "a2-later-monthly-email",
  "was": "{{first_name}}, you asked about credit help a while back, and we don’t want to leave you hanging.\n\nIf you still want it, book a call and we’ll pick up where you left off. If you changed your mind, that’s okay too. PREPHUB’s free steps are there whenever you want them.",
  "body": "{{first_name}}, you asked about credit help a while back, and we don’t want to leave you hanging.\n\nIf you still want it, reply to this email and we’ll pick up where you left off. If you changed your mind, that’s okay too. PREPHUB’s free steps are there whenever you want them.",
  "buttons": [
   {
    "url": "{{credit_url}}",
    "label": "Start step 1"
   }
  ],
  "preview": "Pick up where you left off.",
  "subject": "Still want help with your credit?"
 },
 {
  "id": "b-later-monthly-email",
  "was": "{{first_name}}, you told us your credit would be ready around **{{check_back_date}}**.\n\nPull fresh reports and upload them to PREPHUB. Your free analysis will show you what changed.\n\n**At 640 or higher?** Put your score in and move to your next step.\n\n**Not there yet?** Book a free call. A second set of eyes might catch something.",
  "body": "{{first_name}}, you told us your credit would be ready around **{{check_back_date}}**.\n\nPull fresh reports and upload them to PREPHUB. Your free analysis will show you what changed.\n\n**At 640 or higher?** Put your score in and move to your next step.\n\n**Not there yet?** That’s okay. Your free analysis will show you what to work on next.",
  "buttons": [
   {
    "url": "{{credit_url}}",
    "label": "Upload my new reports"
   }
  ],
  "preview": "You told us it would be done about now.",
  "subject": "Almost time. How’s your credit looking?"
 },
 {
  "id": "c-day-2-email",
  "was": "{{first_name}}, you’re doing it yourself. Good. Here’s how to start.\n\n**Get all three reports.** Equifax, Experian and TransUnion don’t always have the same things on them, and a mortgage lender looks at all three.\n\n**Get them for free.** AnnualCreditReport.com is the official site. You don’t need a card, and checking your own credit doesn’t lower your score.\n\n**Save each one as a PDF,** then upload it to PREPHUB. We’ll read them with you and show you what to look at first.\n\nIf you look at them and think “this is too much,” that’s okay. Book a call and we’ll go through them together.",
  "body": "{{first_name}}, you’re doing it yourself. Good. Here’s how to start.\n\n**Get all three reports.** Equifax, Experian and TransUnion don’t always have the same things on them, and a mortgage lender looks at all three.\n\n**Get them for free.** AnnualCreditReport.com is the official site. You don’t need a card, and checking your own credit doesn’t lower your score.\n\n**Save each one as a PDF,** then upload it to PREPHUB. We’ll read them with you and show you what to look at first.\n\nIf you look at them and think “this is too much,” that’s okay. Upload them and PREPHUB will go through them with you, one step at a time.",
  "buttons": [
   {
    "url": "{{credit_url}}",
    "label": "Upload my reports"
   }
  ],
  "preview": "Free, and it won’t hurt your score.",
  "subject": "Step 1: your three credit reports"
 },
 {
  "id": "c-day-5-email",
  "was": "Now you know what’s on there, {{first_name}}. Go in this order.\n\n**1. Things that are wrong.** An account that isn’t yours, a balance that’s off, or a debt listed twice. Dispute those first. PREPHUB helps you write the letters.\n\n**2. Anything past due.** Get caught up, even if it’s a small one.\n\n**3. Your card balances.** Get them under 30% of the limit, starting with the card closest to maxed out.\n\n**4. Old collections.** Ask us before you pay.\n\nIf your list is long, you don’t have to do it alone. Our credit team can take it from here. The first call is free.",
  "body": "Now you know what’s on there, {{first_name}}. Go in this order.\n\n**1. Things that are wrong.** An account that isn’t yours, a balance that’s off, or a debt listed twice. Dispute those first. PREPHUB helps you write the letters.\n\n**2. Anything past due.** Get caught up, even if it’s a small one.\n\n**3. Your card balances.** Get them under 30% of the limit, starting with the card closest to maxed out.\n\n**4. Old collections.** Ask us before you pay.\n\nIf your list is long, take it one at a time. You don’t have to finish it today.",
  "buttons": [
   {
    "url": "{{credit_url}}",
    "label": "Start my disputes"
   }
  ],
  "preview": "Start with what’s wrong, then what you owe.",
  "subject": "Here’s what to fix first"
 },
 {
  "id": "c-day-7-email",
  "was": "Good job, {{first_name}}. That was the hard part.\n\nThe credit bureaus usually have 30 days to look into it and write you back. **While you wait:**\nKeep copies of everything you sent.\nPay every bill on time, even if it’s just the minimum.\nDon’t open new credit or finance anything.\nKeep bringing your card balances down.\n\nWhen the answers come in, log them in PREPHUB so you can see what changed. If they say no and you know it’s wrong, call us. There may be more you can do.",
  "body": "Good job, {{first_name}}. That was the hard part.\n\nThe credit bureaus usually have 30 days to look into it and write you back. **While you wait:**\nKeep copies of everything you sent.\nPay every bill on time, even if it’s just the minimum.\nDon’t open new credit or finance anything.\nKeep bringing your card balances down.\n\nWhen the answers come in, log them in PREPHUB so you can see what changed. If they say no and you know it’s wrong, reply to this email. There may be more you can do.",
  "buttons": [
   {
    "url": "{{credit_url}}",
    "label": "Track my progress"
   }
  ],
  "preview": "The bureaus usually have 30 days.",
  "subject": "Your disputes are out. What happens now"
 },
 {
  "id": "c2-day-21-email",
  "was": "{{first_name}}, you already did what most people don’t. You pulled your reports and put them in one place.\n\nIf life got busy, let our credit team pick it up. They already have a head start because your reports are in.\n\n**On the call, they’ll tell you:**\nWhat’s hurting your score the most.\nWhat can be disputed and what can’t.\nWhat it costs if you want them to do it.\nAbout how long it could take.\n\nIt’s 15 minutes and it’s free. Remember what you’re working toward: up to $35,000 toward your down payment / closing costs, if you qualify.",
  "body": "{{first_name}}, you already did what most people don’t. You pulled your reports and put them in one place.\n\nIf life got busy, that’s okay. Everything you did is saved, and you already have a head start because your reports are in.\n\n**Your free analysis shows you:**\nWhat’s hurting your score the most.\nWhat you can dispute.\nWhat to work on first.\n\nIt takes about 2 minutes. Remember what you’re working toward: up to $35,000 toward your down payment / closing costs, if you qualify.",
  "buttons": [
   {
    "url": "{{credit_url}}",
    "label": "Pick up where I left off"
   }
  ],
  "preview": "You already did the first part.",
  "subject": "You already did the hard part"
 },
 {
  "id": "c2-day-7-email",
  "was": "{{first_name}}, your three reports are already in PREPHUB. All that’s left is to look at what they say.\n\nSome people are nervous to open it. That’s normal. But what’s on there is on there either way, and once you see it, you can do something about it.\n\nIf you’d rather have somebody go through it with you, book a free call. They’ll walk you through it.",
  "body": "{{first_name}}, your three reports are already in PREPHUB. All that’s left is to look at what they say.\n\nSome people are nervous to open it. That’s normal. But what’s on there is on there either way, and once you see it, you can do something about it.\n\nPREPHUB walks you through it, one step at a time.",
  "buttons": [
   {
    "url": "{{credit_url}}",
    "label": "See what to fix first"
   }
  ],
  "preview": "See what’s holding your score back.",
  "subject": "You’re one look away from knowing"
 },
 {
  "id": "c2-fix-email",
  "was": "{{first_name}}, you’ve seen what’s on your reports. Knowing is good. Fixing is what moves your score.\n\nDon’t try to do it all. **Pick one:**\nSomething is wrong on your report? Send that dispute.\nA card is close to the limit? Put your next extra dollars there.\nBehind on a bill? Call them and get caught up.\n\nIf your reports are clean and it’s mostly card balances, you may not need a dispute at all.\n\nLooking at a long list? This is where a lot of people hand it to our credit team. The first call is free, and you’ll know the cost before you decide.",
  "body": "{{first_name}}, you’ve seen what’s on your reports. Knowing is good. Fixing is what moves your score.\n\nDon’t try to do it all. **Pick one:**\nSomething is wrong on your report? Send that dispute.\nA card is close to the limit? Put your next extra dollars there.\nBehind on a bill? Call them and get caught up.\n\nIf your reports are clean and it’s mostly card balances, you may not need a dispute at all.\n\nLooking at a long list? Start with one. PREPHUB keeps track of the rest for you.",
  "buttons": [
   {
    "url": "{{credit_url}}",
    "label": "Start my disputes"
   }
  ],
  "preview": "Pick the easiest one and start there.",
  "subject": "You know what’s wrong. Let’s fix one thing"
 },
 {
  "id": "c2-later-monthly-email",
  "was": "{{first_name}}, the reports you uploaded are at least a couple of months old, and things may have changed since then.\n\nPull fresh ones and add them to PREPHUB, so you’re working on what’s really there today.\n\nOr skip the homework. Book a free call and our credit team will go over it with you.",
  "body": "{{first_name}}, the reports you uploaded are at least a couple of months old, and things may have changed since then.\n\nPull fresh ones and add them to PREPHUB, so you’re working on what’s really there today.\n\nIt only takes a few minutes, and your plan updates with what’s new.",
  "buttons": [
   {
    "url": "{{credit_url}}",
    "label": "Upload my new reports"
   }
  ],
  "preview": "Lenders want to see what’s there now.",
  "subject": "Your credit reports are getting old"
 },
 {
  "id": "d-day-10-email",
  "was": "Your score can feel like a mystery. It mostly comes down to a few things, {{first_name}}.\n\n**1. Paying on time.** This is the biggest one. A payment more than 30 days late can stay on your report for seven years. If you’re behind on something, get caught up on that first.\n\n**2. How much of your cards you use.** Try to stay under 30% of your limit. On a card with a $1,000 limit, that means owing less than $300. Lower is even better.\n\n**3. Mistakes.** Look for accounts that aren’t yours, wrong balances, and the same debt listed twice. You can dispute those for free, and the credit bureaus usually have 30 days to look into it.\n\n**4. New credit.** Now isn’t the time to finance a car or open a store card. Wait until you have your keys.\n\n**5. Old collections.** Talk to us before you pay one. Paying it doesn’t always raise your score, and you may need that cash for your house.\n\nNot sure which one is hurting you? That’s what the call is for.",
  "body": "Your score can feel like a mystery. It mostly comes down to a few things, {{first_name}}.\n\n**1. Paying on time.** This is the biggest one. A payment more than 30 days late can stay on your report for seven years. If you’re behind on something, get caught up on that first.\n\n**2. How much of your cards you use.** Try to stay under 30% of your limit. On a card with a $1,000 limit, that means owing less than $300. Lower is even better.\n\n**3. Mistakes.** Look for accounts that aren’t yours, wrong balances, and the same debt listed twice. You can dispute those for free, and the credit bureaus usually have 30 days to look into it.\n\n**4. New credit.** Now isn’t the time to finance a car or open a store card. Wait until you have your keys.\n\n**5. Old collections.** Reply to this email before you pay one. Paying it doesn’t always raise your score, and you may need that cash for your house.\n\nNot sure which one is hurting you? Upload your three reports to PREPHUB and your free analysis will show you.",
  "buttons": [
   {
    "url": "{{credit_url}}",
    "label": "Get my three reports"
   }
  ],
  "preview": "Five things, in plain English.",
  "subject": "What’s really moving your credit score"
 },
 {
  "id": "d-day-14-email",
  "was": "Lenders look at more than your score, {{first_name}}. They also add up what you pay every month.\n\nIt’s called debt to income. They take your monthly bills, like car notes, credit cards and student loans, add your new house payment, and compare that to what you make before taxes.\n\n**Here’s an example.** Say you make $4,000 a month. You pay $600 on your bills, and the house would be $1,400. That’s $2,000, or 50%. Hometown Heroes stops at 50%.\n\nSo paying down one card can help you twice. It can help your score, and it frees up room for the house.\n\nPut your numbers in the calculator and see where you stand. It takes a couple of minutes. If you’re 1099, use your profit after write-offs. An estimate is fine.",
  "body": "Lenders look at more than your score, {{first_name}}. They also add up what you pay every month.\n\nIt’s called debt to income. They take your monthly bills, like car notes, credit cards and student loans, add your new house payment, and compare that to what you make before taxes.\n\n**Here’s an example.** Say you make $4,000 a month. You pay $600 on your bills, and the house would be $1,400. That’s $2,000, or 50%. Hometown Heroes stops at 50%.\n\nSo paying down one card can help you twice. It can help your score, and it frees up room for the house.\n\nPut your numbers in the calculator and see where you stand. It takes a couple of minutes. If you’re 1099, use your profit after write-offs. An estimate is fine.",
  "buttons": [
   {
    "url": "{{income_url}}",
    "label": "Open my calculator"
   }
  ],
  "preview": "Once in your score, and again in how much house you can buy.",
  "subject": "Your credit cards count twice"
 },
 {
  "id": "d-day-2-email",
  "was": "{{first_name}}, credit is your next step, and it may be the one that matters most.\n\nHere’s why. Florida Hometown Heroes gives up to $35,000 toward your down payment / closing costs if you qualify. To get it, you need a credit score of **at least 640**.\n\nSo this isn’t just about a better score. It could be the difference between getting that help and coming up with the money yourself.\n\n**Want help with it?**\nBook a free 15-minute call with our credit team. They’ll look at where you are, what’s pulling your score down, and what it would take to fix it. If you want them to do the work for you, that’s a paid service, and you’ll know the cost before you decide.\n\n**Want to do it yourself?**\nPREPHUB walks you through it for free, one step at a time.",
  "body": "{{first_name}}, credit is your next step, and it may be the one that matters most.\n\nHere’s why. Florida Hometown Heroes gives up to $35,000 toward your down payment / closing costs if you qualify. To get it, you need a credit score of **at least 640**.\n\nSo this isn’t just about a better score. It could be the difference between getting that help and coming up with the money yourself.\n\n**Where to start**\nGet your three credit reports and upload them to PREPHUB. You’ll see what’s pulling your score down and what to fix first. It’s free, one step at a time.",
  "buttons": [
   {
    "url": "{{credit_url}}",
    "label": "Get my three reports"
   }
  ],
  "preview": "Here’s the score to aim for.",
  "subject": "Your credit could be worth up to $35,000"
 },
 {
  "id": "d-day-21-email",
  "was": "Let’s talk about it straight, {{first_name}}.\n\nYou can fix your credit yourself, for free. If you have one or two small things on your report and the time to stay on top of them, PREPHUB will show you how.\n\n**People usually get help when:**\nThey have several collections or charge-offs.\nThere are accounts on their report that aren’t theirs.\nThey tried before and got stuck.\nThey just don’t have the time.\n\nIf that’s you, look at what’s on the other side. A 640 score could open the door to up to $35,000 toward your down payment / closing costs, if you qualify. Next to that, getting help can be well worth it.\n\nThe call is free. You’ll hear what they’d work on, what it costs and how long it could take. Then you decide.\n\nNobody can promise you a score, and be careful with anybody who does. What we can do is show you what’s in the way and work on it with you.",
  "body": "Let’s talk about it straight, {{first_name}}.\n\nYou can fix your credit yourself, for free. If you have one or two small things on your report and the time to stay on top of them, PREPHUB will show you how.\n\n**People usually get help when:**\nThey have several collections or charge-offs.\nThere are accounts on their report that aren’t theirs.\nThey tried before and got stuck.\nThey just don’t have the time.\n\nIf that’s you, look at what’s on the other side. A 640 score could open the door to up to $35,000 toward your down payment / closing costs, if you qualify. Next to that, getting help can be well worth it.\n\nWant to talk about getting help? Reply to this email and tell us. You’ll know the cost before you decide.\n\nNobody can promise you a score, and be careful with anybody who does. What we can do is show you what’s in the way and work on it with you.",
  "buttons": [
   {
    "url": "{{credit_url}}",
    "label": "Pick up where I left off"
   }
  ],
  "preview": "An honest answer.",
  "subject": "Is it worth paying for credit help?"
 },
 {
  "id": "d-day-30-email",
  "was": "The last round of Florida Hometown Heroes had $50 million for down payment / closing costs. It was gone in about six months.\n\nCredit takes time too. A dispute alone can take 30 days. So if you wait for the next round to open before you start, you could miss it.\n\n{{first_name}}, the best time to start was last month. The next best time is today.\n\nTake 15 minutes with our credit team. You’ll leave knowing what to fix first and how long it could take. If you’d rather do it on your own, start with your three reports.",
  "body": "The last round of Florida Hometown Heroes had $50 million for down payment / closing costs. It was gone in about six months.\n\nCredit takes time too. A dispute alone can take 30 days. So if you wait for the next round to open before you start, you could miss it.\n\n{{first_name}}, the best time to start was last month. The next best time is today.\n\nStart with your three reports. Once they’re in PREPHUB, you’ll know what to fix first.",
  "buttons": [
   {
    "url": "{{credit_url}}",
    "label": "Get my three reports"
   }
  ],
  "preview": "The last round was gone in about six months.",
  "subject": "The money won’t wait on your credit"
 },
 {
  "id": "d-later-monthly-email",
  "was": "It’s been a little while, {{first_name}}. Take a minute and check your score.\n\n**If it’s 640 or higher,** put it in PREPHUB. That could finish your credit section and move you to your next step.\n\n**If it’s close,** paying down a card before the statement closes could help.\n\n**If it hasn’t moved,** something on your report is probably holding it back. Book a free call and we’ll look at it with you.",
  "body": "It’s been a little while, {{first_name}}. Take a minute and check your score.\n\n**If it’s 640 or higher,** put it in PREPHUB. That could finish your credit section and move you to your next step.\n\n**If it’s close,** paying down a card before the statement closes could help.\n\n**If it hasn’t moved,** something on your report is probably holding it back. Upload your reports to PREPHUB and your free analysis will show you what it is.",
  "buttons": [
   {
    "url": "{{credit_url}}",
    "label": "Update my score"
   }
  ],
  "preview": "A quick check-in.",
  "subject": "Where’s your credit score today?"
 },
 {
  "id": "o-any-day-email",
  "was": "{{first_name}}, is there anything new on your credit reports? Log it in PREPHUB so you can see your progress.\n\nIf something came back that you don’t understand, book a call and we’ll go over it.",
  "body": "{{first_name}}, is there anything new on your credit reports? Log it in PREPHUB so you can see your progress.\n\nIf something came back that you don’t understand, reply to this email and we’ll go over it.",
  "buttons": [
   {
    "url": "{{credit_url}}",
    "label": "Track my progress"
   }
  ],
  "preview": "A quick two-week check-in.",
  "subject": "Anything new on your credit?"
 },
 {
  "id": "r-any-day-email",
  "was": "Good to see you, {{first_name}}. Everything you did is still saved.\n\nOpen PREPHUB to keep going, or book a call if you want somebody to help you figure out what’s next.",
  "body": "Good to see you, {{first_name}}. Everything you did is still saved.\n\nOpen PREPHUB and it will show you what’s next.",
  "buttons": [
   {
    "url": "{{credit_url}}",
    "label": "Pick up where I left off"
   }
  ],
  "preview": "Pick up where you left off.",
  "subject": "Welcome back. You didn’t lose anything"
 },
 {
  "id": "s-any-day-email",
  "was": "Good call, {{first_name}}. Everything you’ve already done is saved, so nobody is starting over.\n\nPick a time and our credit team will go over your reports with you. You’ll know the cost before you decide anything.",
  "body": "Good call, {{first_name}}. Everything you’ve already done is saved, so nobody is starting over.\n\nOur credit team will reach out to you about your reports. You’ll know the cost before you decide anything.",
  "buttons": [
   {
    "url": "{{credit_url}}",
    "label": "Pick up where I left off"
   }
  ],
  "preview": "Everything you did is saved.",
  "subject": "Let’s get you some help"
 },
 {
  "id": "s-any-day-email-2",
  "was": "{{first_name}}, credit work often takes longer than people think. If yours is dragging, let’s find out why.\n\nBook a free call. We’ll look at what’s been done and what’s left. You can stay with your own plan, let us help, or use PREPHUB’s free steps.",
  "body": "{{first_name}}, credit work often takes longer than people think. If yours is dragging, let’s find out why.\n\nPull fresh reports and upload them to PREPHUB. Your free analysis will show you what’s been done and what’s left.",
  "buttons": [
   {
    "url": "{{credit_url}}",
    "label": "Start step 1"
   }
  ],
  "preview": "See what’s been done and what’s left.",
  "subject": "Is your credit work dragging?"
 },
 {
  "id": "s-any-day-email-3",
  "was": "No problem, {{first_name}}. PREPHUB’s steps are free.\n\nStart with your three credit reports, then open your free analysis to see what to fix first. If you ever want help, the call is always there.",
  "body": "No problem, {{first_name}}. PREPHUB’s steps are free.\n\nStart with your three credit reports, then open your free analysis to see what to fix first. If you ever want help, just reply.",
  "buttons": [
   {
    "url": "{{credit_url}}",
    "label": "Start step 1"
   }
  ],
  "preview": "Your three reports come first.",
  "subject": "Doing it yourself? Start here"
 },
 {
  "id": "s-any-day-email-4",
  "was": "Thanks for telling us, {{first_name}}. Nothing is charged.\n\nYou can talk it over with our credit team for free, or do it yourself in PREPHUB. Either way, the goal is a score of at least 640.",
  "body": "Thanks for telling us, {{first_name}}. Nothing is charged.\n\nYou can keep working on your credit in PREPHUB for free. The goal is a score of at least 640.",
  "buttons": [
   {
    "url": "{{credit_url}}",
    "label": "Start step 1"
   }
  ],
  "preview": "Here’s where to start.",
  "subject": "Let’s sort out your credit plan"
 },
 {
  "id": "a2-day-14-text",
  "was": "{{first_name}}, your credit plan is still here. Want to talk it over? Reply CREDIT and we'll call you, or pick a time:\nQuestions? Just reply. We answer fast. Reply STOP to opt out.",
  "body": "{{first_name}}, your credit plan is still here. Pick up where you left off:\nQuestions? Just reply. We answer fast. Reply STOP to opt out.",
  "buttons": [
   {
    "url": "{{credit_url}}",
    "label": "Start step 1"
   }
  ],
  "preview": "",
  "subject": ""
 },
 {
  "id": "c2-day-30-text",
  "was": "{{first_name}}, the last Hometown Heroes round had $50 million, gone in about six months. Your reports are already in. Let's finish before the next one. Reply CREDIT and we'll call you, or pick a time:\nQuestions? Just reply. We answer fast. Reply STOP to opt out.",
  "body": "{{first_name}}, the last Hometown Heroes round was gone in about six months. Your reports are already in. See what to fix first:\nQuestions? Just reply. We answer fast. Reply STOP to opt out.",
  "buttons": [
   {
    "url": "{{credit_url}}",
    "label": "See my analysis"
   }
  ],
  "preview": "",
  "subject": ""
 },
 {
  "id": "c2-fix-text",
  "was": "{{first_name}}, your credit list is still waiting. Want us to take it off your hands? Reply CREDIT and we'll call you, or pick a time:\nQuestions? Just reply. We answer fast. Reply STOP to opt out.",
  "body": "{{first_name}}, your credit list is still waiting. Pick one thing and start there:\nQuestions? Just reply. We answer fast. Reply STOP to opt out.",
  "buttons": [
   {
    "url": "{{credit_url}}",
    "label": "Start my disputes"
   }
  ],
  "preview": "",
  "subject": ""
 },
 {
  "id": "d-day-30-text",
  "was": "{{first_name}}, the last Hometown Heroes round had $50 million. It was gone in about six months. Let's get your credit moving before the next one. Reply CREDIT and we'll call you, or pick a time:\nQuestions? Just reply. We answer fast. Reply STOP to opt out.",
  "body": "{{first_name}}, the last Hometown Heroes round was gone in about six months. Get your credit moving before the next one:\nQuestions? Just reply. We answer fast. Reply STOP to opt out.",
  "buttons": [
   {
    "url": "{{credit_url}}",
    "label": "Start step 1"
   }
  ],
  "preview": "",
  "subject": ""
 },
 {
  "id": "d-day-5-text",
  "was": "Hi {{first_name}}, a 640 credit score could open the door to up to $35,000 toward your home if you qualify. Want help getting there? Reply CREDIT and we'll call you, or pick a time:\nQuestions? Just reply. We answer fast. Reply STOP to opt out.",
  "body": "Hi {{first_name}}, a 640 credit score could open the door to up to $35,000 if you qualify. See how to get there:\nQuestions? Just reply. We answer fast. Reply STOP to opt out.",
  "buttons": [
   {
    "url": "{{credit_url}}",
    "label": "Start step 1"
   }
  ],
  "preview": "",
  "subject": ""
 },
 {
  "id": "o-any-day-text-2",
  "was": "Sorry I missed you, {{first_name}}. It's Daisy, the AI assistant at DPA Help Center. I was calling about your credit. Pick a time that works for you:\nQuestions? Just reply. We answer fast. Reply STOP to opt out.",
  "body": "Sorry I missed you, {{first_name}}. It's Daisy, the AI assistant at DPA Help Center. I was calling about your credit. Your next step is in PREPHUB:\nQuestions? Just reply. We answer fast. Reply STOP to opt out.",
  "buttons": [
   {
    "url": "{{credit_url}}",
    "label": "Start step 1"
   }
  ],
  "preview": "",
  "subject": ""
 },
 {
  "id": "d-day-7-call",
  "was": "Hi {{first_name}}, this is Daisy, the AI assistant at DPA Help Center. Credit is your next step toward your down payment help. Would you like a free call with our credit team, or are you working on it yourself?",
  "body": "Hi {{first_name}}, this is Daisy, the AI assistant at DPA Help Center. Credit is your next step toward your down payment help. Would you like me to text you the link to your credit step in PREPHUB, or are you already working on it?",
  "buttons": [],
  "preview": "",
  "subject": "",
  "branches": [
   "Yes — Text the link to their credit step",
   "Already working on it — Encourage them, offer the link",
   "Not now — Ask when to check back",
   "Voicemail — Short message + text with the link"
  ]
 },
 {
  "id": "c2-day-10-call",
  "was": "Hi {{first_name}}, this is Daisy, the AI assistant at DPA Help Center. I saw your credit reports are in. Want me to set you up with a free call so our credit team can go over them with you?",
  "body": "Hi {{first_name}}, this is Daisy, the AI assistant at DPA Help Center. I saw your credit reports are in. Want me to text you the link to see what to fix first?",
  "buttons": [],
  "preview": "",
  "subject": "",
  "branches": [
   "Yes — Text the analysis link",
   "Doing it myself — Encourage them, offer the link",
   "Voicemail — Short message + text with the link"
  ]
 },
 {
  "id": "a2-day-30-call",
  "was": "Hi {{first_name}}, this is Daisy, the AI assistant at DPA Help Center. I'm calling about your credit plan. Would you like to get it started, or talk with our credit team first? The last Hometown Heroes round was gone in about six months, so I want you ready.",
  "body": "Hi {{first_name}}, this is Daisy, the AI assistant at DPA Help Center. I'm calling about your credit plan. Want me to text you the link so you can pick up where you left off? The last Hometown Heroes round was gone in about six months, so I want you ready.",
  "buttons": [],
  "preview": "",
  "subject": "",
  "branches": [
   "Yes — Text the link to their credit plan",
   "Doing it myself — Text the free steps",
   "Voicemail — Short message + text with the link"
  ]
 }
]$tpl$::jsonb; n integer;
begin
  update public.prephub_credit_journey_templates q
    set body = x->>'body', buttons = x->'buttons', preview = x->>'preview', subject = x->>'subject', branches = coalesce(x->'branches', q.branches)
    from jsonb_array_elements(t) x where q.id = x->>'id' and q.body in (x->>'was', x->>'body');
  get diagnostics n = row_count;
  if n <> jsonb_array_length(t) then raise exception 'Credit track words changed since this was written: % of % matched', n, jsonb_array_length(t); end if;
  if exists (select 1 from public.prephub_credit_journey_templates where buttons::text like '%{{call_url}}%') then raise exception 'A credit message still offers a call'; end if;
end $do$;
