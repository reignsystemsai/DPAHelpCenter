// ../../../tmp/tpl.mjs
var call = { label: "Book my credit call", url: "{{call_url}}" };
var go = (label, url = "{{credit_url}}") => ({ label, url });
var F = "\nQuestions? Just reply. We answer fast. Reply STOP to opt out.";
var T = [
  ["d-day-0-3h-text", "D", "Day 0 +3h", "text", "Right after they log in", "", "", "Good to see you in PREPHUB, {{first_name}}. Step 1 is getting your three credit reports. It takes about 5 minutes:" + F, [go("Start step 1")]],
  [
    "d-day-2-email",
    "D",
    "Day 2",
    "email",
    "2 quiet days",
    "Your credit could be worth up to $35,000",
    "Here\u2019s the score to aim for.",
    "{{first_name}}, credit is your next step, and it may be the one that matters most.\n\nHere\u2019s why. Florida Hometown Heroes gives up to $35,000 toward your down payment / closing costs if you qualify. To get it, you need a credit score of **at least 640**.\n\nSo this isn\u2019t just about a better score. It could be the difference between getting that help and coming up with the money yourself.\n\n**Want help with it?**\nBook a free 15-minute call with our credit team. They\u2019ll look at where you are, what\u2019s pulling your score down, and what it would take to fix it. If you want them to do the work for you, that\u2019s a paid service, and you\u2019ll know the cost before you decide.\n\n**Want to do it yourself?**\nPREPHUB walks you through it for free, one step at a time.",
    [call, go("Get my three reports")]
  ],
  ["d-day-5-text", "D", "Day 5", "text", "5 quiet days", "", "", "Hi {{first_name}}, a 640 credit score could open the door to up to $35,000 toward your home if you qualify. Want help getting there? Reply CREDIT and we'll call you, or pick a time:" + F, [call]],
  ["d-day-7-call", "D", "Day 7", "call", "7 quiet days", "", "", "Hi {{first_name}}, this is Daisy, the AI assistant at DPA Help Center. Credit is your next step toward your down payment help. Would you like a free call with our credit team, or are you working on it yourself?", [], ["Wants the call \u2014 Text their booking link", "Doing it myself \u2014 Offer step 1, the three reports", "Not now \u2014 Ask when to check back", "Voicemail \u2014 Short message + booking link by text"]],
  [
    "d-day-10-email",
    "D",
    "Day 10",
    "email",
    "10 quiet days",
    "What\u2019s really moving your credit score",
    "Five things, in plain English.",
    "Your score can feel like a mystery. It mostly comes down to a few things, {{first_name}}.\n\n**1. Paying on time.** This is the biggest one. A payment more than 30 days late can stay on your report for seven years. If you\u2019re behind on something, get caught up on that first.\n\n**2. How much of your cards you use.** Try to stay under 30% of your limit. On a card with a $1,000 limit, that means owing less than $300. Lower is even better.\n\n**3. Mistakes.** Look for accounts that aren\u2019t yours, wrong balances, and the same debt listed twice. You can dispute those for free, and the credit bureaus usually have 30 days to look into it.\n\n**4. New credit.** Now isn\u2019t the time to finance a car or open a store card. Wait until you have your keys.\n\n**5. Old collections.** Talk to us before you pay one. Paying it doesn\u2019t always raise your score, and you may need that cash for your house.\n\nNot sure which one is hurting you? That\u2019s what the call is for.",
    [call, go("Get my three reports")]
  ],
  [
    "d-day-14-email",
    "D",
    "Day 14",
    "email",
    "14 quiet days",
    "Your credit cards count twice",
    "Once in your score, and again in how much house you can buy.",
    "Lenders look at more than your score, {{first_name}}. They also add up what you pay every month.\n\nIt\u2019s called debt to income. They take your monthly bills, like car notes, credit cards and student loans, add your new house payment, and compare that to what you make before taxes.\n\n**Here\u2019s an example.** Say you make $4,000 a month. You pay $600 on your bills, and the house would be $1,400. That\u2019s $2,000, or 50%. Hometown Heroes stops at 50%.\n\nSo paying down one card can help you twice. It can help your score, and it frees up room for the house.\n\nPut your numbers in the calculator and see where you stand. It takes a couple of minutes. If you\u2019re 1099, use your profit after write-offs. An estimate is fine.",
    [go("Open my calculator", "{{income_url}}"), call]
  ],
  [
    "d-day-21-email",
    "D",
    "Day 21",
    "email",
    "21 quiet days",
    "Is it worth paying for credit help?",
    "An honest answer.",
    "Let\u2019s talk about it straight, {{first_name}}.\n\nYou can fix your credit yourself, for free. If you have one or two small things on your report and the time to stay on top of them, PREPHUB will show you how.\n\n**People usually get help when:**\nThey have several collections or charge-offs.\nThere are accounts on their report that aren\u2019t theirs.\nThey tried before and got stuck.\nThey just don\u2019t have the time.\n\nIf that\u2019s you, look at what\u2019s on the other side. A 640 score could open the door to up to $35,000 toward your down payment / closing costs, if you qualify. Next to that, getting help can be well worth it.\n\nThe call is free. You\u2019ll hear what they\u2019d work on, what it costs and how long it could take. Then you decide.\n\nNobody can promise you a score, and be careful with anybody who does. What we can do is show you what\u2019s in the way and work on it with you.",
    [call, go("I\u2019ll keep going myself")]
  ],
  [
    "d-day-30-email",
    "D",
    "Day 30",
    "email",
    "30 quiet days",
    "The money won\u2019t wait on your credit",
    "The last round was gone in about six months.",
    "The last round of Florida Hometown Heroes had $50 million for down payment / closing costs. It was gone in about six months.\n\nCredit takes time too. A dispute alone can take 30 days. So if you wait for the next round to open before you start, you could miss it.\n\n{{first_name}}, the best time to start was last month. The next best time is today.\n\nTake 15 minutes with our credit team. You\u2019ll leave knowing what to fix first and how long it could take. If you\u2019d rather do it on your own, start with your three reports.",
    [call, go("Get my three reports")]
  ],
  ["d-day-30-text", "D", "Day 30", "text", "33 quiet days", "", "", "{{first_name}}, the last Hometown Heroes round had $50 million. It was gone in about six months. Let's get your credit moving before the next one. Reply CREDIT and we'll call you, or pick a time:" + F, [call]],
  [
    "d-later-monthly-email",
    "D",
    "Later/Monthly",
    "email",
    "Every month they stay quiet",
    "Where\u2019s your credit score today?",
    "A quick check-in.",
    "It\u2019s been a little while, {{first_name}}. Take a minute and check your score.\n\n**If it\u2019s 640 or higher,** put it in PREPHUB. That could finish your credit section and move you to your next step.\n\n**If it\u2019s close,** paying down a card before the statement closes could help.\n\n**If it hasn\u2019t moved,** something on your report is probably holding it back. Book a free call and we\u2019ll look at it with you.",
    [go("Update my score"), call]
  ],
  [
    "c-day-2-email",
    "C",
    "Day 2",
    "email",
    "When they pick \u201Cdo it myself\u201D",
    "Step 1: your three credit reports",
    "Free, and it won\u2019t hurt your score.",
    "{{first_name}}, you\u2019re doing it yourself. Good. Here\u2019s how to start.\n\n**Get all three reports.** Equifax, Experian and TransUnion don\u2019t always have the same things on them, and a mortgage lender looks at all three.\n\n**Get them for free.** AnnualCreditReport.com is the official site. You don\u2019t need a card, and checking your own credit doesn\u2019t lower your score.\n\n**Save each one as a PDF,** then upload it to PREPHUB. We\u2019ll read them with you and show you what to look at first.\n\nIf you look at them and think \u201Cthis is too much,\u201D that\u2019s okay. Book a call and we\u2019ll go through them together.",
    [go("Upload my reports"), call]
  ],
  [
    "c-day-3-email",
    "C",
    "Day 3",
    "email",
    "When all three reports are in",
    "Your reports are in. Now let\u2019s read them",
    "Your free analysis is ready.",
    "Nice work, {{first_name}}. A lot of people never get this far.\n\nYour free analysis is ready. It goes through your reports and points out what could be hurting you with a lender, like late payments, collections, high card balances and things that don\u2019t look right.\n\nOpen it and look at the first item. You don\u2019t have to fix everything today. You just need to know where to start.",
    [go("See my free credit analysis")]
  ],
  [
    "c-day-5-email",
    "C",
    "Day 5",
    "email",
    "When they finish the analysis",
    "Here\u2019s what to fix first",
    "Start with what\u2019s wrong, then what you owe.",
    "Now you know what\u2019s on there, {{first_name}}. Go in this order.\n\n**1. Things that are wrong.** An account that isn\u2019t yours, a balance that\u2019s off, or a debt listed twice. Dispute those first. PREPHUB helps you write the letters.\n\n**2. Anything past due.** Get caught up, even if it\u2019s a small one.\n\n**3. Your card balances.** Get them under 30% of the limit, starting with the card closest to maxed out.\n\n**4. Old collections.** Ask us before you pay.\n\nIf your list is long, you don\u2019t have to do it alone. Our credit team can take it from here. The first call is free.",
    [go("Start my disputes"), call]
  ],
  [
    "c-day-7-email",
    "C",
    "Day 7",
    "email",
    "When their disputes go out",
    "Your disputes are out. What happens now",
    "The bureaus usually have 30 days.",
    "Good job, {{first_name}}. That was the hard part.\n\nThe credit bureaus usually have 30 days to look into it and write you back. **While you wait:**\nKeep copies of everything you sent.\nPay every bill on time, even if it\u2019s just the minimum.\nDon\u2019t open new credit or finance anything.\nKeep bringing your card balances down.\n\nWhen the answers come in, log them in PREPHUB so you can see what changed. If they say no and you know it\u2019s wrong, call us. There may be more you can do.",
    [go("Track my progress"), call]
  ],
  ["c-day-5-text", "C", "Day 5", "text", "Two steps in one day", "", "", "Two steps in one day, {{first_name}}. That's how it's done. Next up is your disputes, about 10 minutes:" + F, [go("Start my disputes")]],
  ["c-day-45-text", "C", "Day 45", "text", "30 days after their disputes", "", "", "{{first_name}}, it's been 30 days since you sent your disputes. Pull fresh reports and see what changed:" + F, [go("Track my progress")]],
  [
    "c2-day-3-email",
    "C2",
    "Day 3",
    "email",
    "Reports in, analysis not opened",
    "Your reports are in. Don\u2019t stop now",
    "The next step takes about two minutes.",
    "{{first_name}}, you got all three reports in. The next part is the one that helps you most, and we already did the reading.\n\nYour free analysis is waiting. It shows you what a lender may ask about and what to fix first.\n\nIt takes about two minutes to look at.",
    [go("See my free credit analysis")]
  ],
  ["c2-day-5-text", "C2", "Day 5", "text", "Analysis still not opened", "", "", "{{first_name}}, your free credit analysis is ready. It shows you what to fix first:" + F, [go("See my analysis")]],
  [
    "c2-day-7-email",
    "C2",
    "Day 7",
    "email",
    "Analysis still not opened",
    "You\u2019re one look away from knowing",
    "See what\u2019s holding your score back.",
    "{{first_name}}, your three reports are already in PREPHUB. All that\u2019s left is to look at what they say.\n\nSome people are nervous to open it. That\u2019s normal. But what\u2019s on there is on there either way, and once you see it, you can do something about it.\n\nIf you\u2019d rather have somebody go through it with you, book a free call. They\u2019ll walk you through it.",
    [go("See what to fix first"), call]
  ],
  ["c2-day-10-call", "C2", "Day 10", "call", "Still stopped", "", "", "Hi {{first_name}}, this is Daisy, the AI assistant at DPA Help Center. I saw your credit reports are in. Want me to set you up with a free call so our credit team can go over them with you?", [], ["Yes \u2014 Text their booking link", "Doing it myself \u2014 Text the analysis link", "Voicemail \u2014 Short message + booking link by text"]],
  [
    "c2-fix-email",
    "C2",
    "Day 3",
    "email",
    "Saw the analysis, nothing fixed yet",
    "You know what\u2019s wrong. Let\u2019s fix one thing",
    "Pick the easiest one and start there.",
    "{{first_name}}, you\u2019ve seen what\u2019s on your reports. Knowing is good. Fixing is what moves your score.\n\nDon\u2019t try to do it all. **Pick one:**\nSomething is wrong on your report? Send that dispute.\nA card is close to the limit? Put your next extra dollars there.\nBehind on a bill? Call them and get caught up.\n\nIf your reports are clean and it\u2019s mostly card balances, you may not need a dispute at all.\n\nLooking at a long list? This is where a lot of people hand it to our credit team. The first call is free, and you\u2019ll know the cost before you decide.",
    [call, go("Start my disputes")]
  ],
  ["c2-fix-text", "C2", "Day 10", "text", "Still nothing fixed", "", "", "{{first_name}}, your credit list is still waiting. Want us to take it off your hands? Reply CREDIT and we'll call you, or pick a time:" + F, [call]],
  [
    "c2-day-21-email",
    "C2",
    "Day 21",
    "email",
    "Still stopped after three weeks",
    "Want us to take it from here?",
    "You already did the first part.",
    "{{first_name}}, you already did what most people don\u2019t. You pulled your reports and put them in one place.\n\nIf life got busy, let our credit team pick it up. They already have a head start because your reports are in.\n\n**On the call, they\u2019ll tell you:**\nWhat\u2019s hurting your score the most.\nWhat can be disputed and what can\u2019t.\nWhat it costs if you want them to do it.\nAbout how long it could take.\n\nIt\u2019s 15 minutes and it\u2019s free. Remember what you\u2019re working toward: up to $35,000 toward your down payment / closing costs, if you qualify.",
    [call, go("I\u2019ll keep going myself")]
  ],
  ["c2-day-30-text", "C2", "Day 30", "text", "Still stopped after a month", "", "", "{{first_name}}, the last Hometown Heroes round had $50 million, gone in about six months. Your reports are already in. Let's finish before the next one. Reply CREDIT and we'll call you, or pick a time:" + F, [call]],
  [
    "c2-later-monthly-email",
    "C2",
    "Later/Monthly",
    "email",
    "Every month they stay quiet",
    "Your credit reports are getting old",
    "Lenders want to see what\u2019s there now.",
    "{{first_name}}, the reports you uploaded are at least a couple of months old, and things may have changed since then.\n\nPull fresh ones and add them to PREPHUB, so you\u2019re working on what\u2019s really there today.\n\nOr skip the homework. Book a free call and our credit team will go over it with you.",
    [go("Upload my new reports"), call]
  ],
  [
    "a-day-2-email",
    "A",
    "Day 2",
    "email",
    "When they ask for a plan on the site",
    "You did it. Your request is in",
    "Pick a time so you don\u2019t have to wait.",
    "That\u2019s a big step toward your first home, {{first_name}}. We got your **{{chosen_plan}}** request.\n\nOur credit team will reach out to you. If you don\u2019t want to wait, pick a time now.\n\n**Have these ready if you can:** your three credit reports, and a list of anything you already know is wrong.",
    [call, go("Open my next PREPHUB step")]
  ],
  ["a-day-21-text", "A", "Day 21", "text", "When it\u2019s going well", "", "", "{{first_name}}, your credit is moving. Anything new on your report? Log it in PREPHUB so we can see your progress:" + F, [go("Track my progress")]],
  ["a2-day-14-text", "A2", "Day 14", "text", "14 quiet days", "", "", "{{first_name}}, your credit plan is still here. Want to talk it over? Reply CREDIT and we'll call you, or pick a time:" + F, [call]],
  ["a2-day-30-call", "A2", "Day 30", "call", "30 quiet days", "", "", "Hi {{first_name}}, this is Daisy, the AI assistant at DPA Help Center. I'm calling about your credit plan. Would you like to get it started, or talk with our credit team first? The last Hometown Heroes round was gone in about six months, so I want you ready.", [], ["Start it \u2014 Text their booking link", "Talk first \u2014 Text their booking link", "Doing it myself \u2014 Text the free steps", "Voicemail \u2014 Short message + booking link by text"]],
  [
    "a2-later-monthly-email",
    "A2",
    "Later/Monthly",
    "email",
    "Every month they stay quiet",
    "Still want help with your credit?",
    "Pick a time and we\u2019ll get it moving.",
    "{{first_name}}, you asked about credit help a while back, and we don\u2019t want to leave you hanging.\n\nIf you still want it, book a call and we\u2019ll pick up where you left off. If you changed your mind, that\u2019s okay too. PREPHUB\u2019s free steps are there whenever you want them.",
    [call, go("Start step 1")]
  ],
  ["b-day-2-text", "B", "Day 2", "text", "When they already have their own plan", "", "", "Got it, {{first_name}}. Glad you're already working on it. We'll check back around {{check_back_date}}. Your plan stays saved in PREPHUB:" + F, [go("My PREPHUB plan")]],
  [
    "b-later-monthly-email",
    "B",
    "Later/Monthly",
    "email",
    "7 days before their date",
    "Almost time. How\u2019s your credit looking?",
    "You told us it would be done about now.",
    "{{first_name}}, you told us your credit would be ready around **{{check_back_date}}**.\n\nPull fresh reports and upload them to PREPHUB. Your free analysis will show you what changed.\n\n**At 640 or higher?** Put your score in and move to your next step.\n\n**Not there yet?** Book a free call. A second set of eyes might catch something.",
    [go("Upload my new reports"), call]
  ],
  [
    "s-any-day-email",
    "S",
    "Any day",
    "email",
    "Doing it themselves, then wants help",
    "Let\u2019s get you some help",
    "Everything you did is saved.",
    "Good call, {{first_name}}. Everything you\u2019ve already done is saved, so nobody is starting over.\n\nPick a time and our credit team will go over your reports with you. You\u2019ll know the cost before you decide anything.",
    [call]
  ],
  [
    "s-any-day-email-2",
    "S",
    "Any day",
    "email",
    "Has their own plan, says \u201Cnot yet\u201D twice",
    "Want a second opinion on your credit?",
    "It\u2019s free to ask.",
    "{{first_name}}, credit work often takes longer than people think. If yours is dragging, let\u2019s find out why.\n\nBook a free call. We\u2019ll look at what\u2019s been done and what\u2019s left. You can stay with your own plan, let us help, or use PREPHUB\u2019s free steps.",
    [call, go("Start step 1")]
  ],
  [
    "s-any-day-email-3",
    "S",
    "Any day",
    "email",
    "Had a plan, now doing it themselves",
    "Doing it yourself? Start here",
    "Your three reports come first.",
    "No problem, {{first_name}}. PREPHUB\u2019s steps are free.\n\nStart with your three credit reports, then open your free analysis to see what to fix first. If you ever want help, the call is always there.",
    [go("Start step 1"), call]
  ],
  [
    "s-any-day-email-4",
    "S",
    "Any day",
    "email",
    "\u201CI didn\u2019t choose a plan\u201D",
    "Let\u2019s sort out your credit plan",
    "Two ways to go.",
    "Thanks for telling us, {{first_name}}. Nothing is charged.\n\nYou can talk it over with our credit team for free, or do it yourself in PREPHUB. Either way, the goal is a score of at least 640.",
    [call, go("Start step 1")]
  ],
  ["o-any-day-text-2", "O", "Any day", "text", "Daisy called and got no answer", "", "", "Sorry I missed you, {{first_name}}. It's Daisy, the AI assistant at DPA Help Center. I was calling about your credit. Pick a time that works for you:" + F, [call]],
  ["o-any-day-email", "O", "Any day", "email", "Can\u2019t text them: two-week check-in", "Anything new on your credit?", "A quick two-week check-in.", "{{first_name}}, is there anything new on your credit reports? Log it in PREPHUB so you can see your progress.\n\nIf something came back that you don\u2019t understand, book a call and we\u2019ll go over it.", [go("Track my progress"), call]],
  ["r-any-day-email", "R", "Any day", "email", "When they come back", "Welcome back. You didn\u2019t lose anything", "Pick up where you left off.", "Good to see you, {{first_name}}. Everything you did is still saved.\n\nOpen PREPHUB to keep going, or book a call if you want somebody to help you figure out what\u2019s next.", [go("Pick up where I left off"), call]]
];
var rowsOut = T.map(([id, row_code, day_label, channel, label, subject, preview2, body, buttons2, branches]) => ({ id, row_code, day_label, channel, label, subject, preview: preview2, body, buttons: buttons2, branches: branches || [] }));

// manager/dpa-state-offer.mjs
var stateCodes = { fl: "FL", florida: "FL", ga: "GA", georgia: "GA" };
var florida = new Set("239 305 321 324 352 386 407 448 561 645 656 689 727 728 754 772 786 813 850 863 904 941 954".split(" "));
var georgia = new Set("229 404 470 478 678 706 762 770 912 943".split(" "));
var stateCode = (value) => stateCodes[String(value ?? "").trim().toLowerCase()] || null;
var qualifier = "For those who qualify, program rules apply.";
var offers = {
  FL: { amount: "$35,000", program: "Florida Hometown Heroes" }
};
var neutralDpaHeadline = "Down payment assistance starts here";
function dpaStateOffer(state) {
  const offer = offers[stateCode(state)];
  return offer ? { ...offer, headline: "Get up to " + offer.amount, qualifier } : { headline: neutralDpaHeadline, qualifier: "" };
}

// manager/next-step.mjs
var WORDS = { credit: "your credit", dti: "your income and debts", income: "your income and debts", job: "your work history", employment: "your work history", taxes: "your taxes", documents: "your documents", savings: "your savings" };
var PAGES = { credit: "credit", dti: "income", income: "income", job: "employment", employment: "employment", taxes: "taxes", documents: "documents", savings: "savings" };
var nextWords = (key) => WORDS[key] || "your checklist";
var nextPage = (key) => PAGES[key] || "overview";

// manager/nurture-templates.mjs?v=14
var highlight = (id) => "https://www.instagram.com/stories/highlights/" + id + "/";
var PREPHUB = highlight("17928578454446765");
var FL = highlight("18122212864960887");
var TESTIMONIES = highlight("18056056084730321");
var REEL_01_URL = "https://www.instagram.com/reel/Dgbp_4iRogS/";
var reel01Intro = "Haven\u2019t watched my first video yet?";
var reel01Disclosure = "For those who qualify, program rules apply.";
var reel01EmailHtml = `<p>${reel01Intro} <a href="${REEL_01_URL}">Watch it here.</a><br><small>${reel01Disclosure}</small></p>`;
var reel01EmailText = `${reel01Intro} Watch it here: ${REEL_01_URL}
${reel01Disclosure}`;
var TRUST = highlight("18022468886254249");
var templates = {
  "manychat-welcome": ["Welcome to the DPA Help Center", "Here are your next steps after our Instagram conversation.", "I\u2019m Douglas Thompson. Thanks for connecting with me on Instagram. When you\u2019re ready, use the button below to open your application. If you\u2019re still getting ready to buy, you can use PREPHUB to work through your next steps."],
  welcome: ["Welcome to PREPHUB", "Watch my two-minute video and see where to start.", "I\u2019m Douglas Thompson. I made a short video to show you how PREPHUB works. Watch it, then log in and find your first step. If you\u2019re new to down payment / closing costs assistance, my Instagram highlights are a good place to learn what to look for."],
  "day-2": ["Here\u2019s your next step: {{next}}", "It\u2019s waiting for you in PREPHUB.", "{{standing}} Your next step is {{next}}.\n\nPREPHUB shows you what to do first and keeps track of it for you.\n\nTap the button and you\u2019re in. No password needed."],
  "day-5": ["You don\u2019t need any paperwork today", "Two minutes to see how this works.", "I made a two-minute video that shows you how PREPHUB works and where to start.\n\nYou don\u2019t need any paperwork today. Just watch it, open your plan and see what\u2019s next.\n\nMost people are closer than they think."],
  "day-14": ["$50 million, gone in about six months", "Be ready before the next round.", "The last round of Florida Hometown Heroes had $50 million for down payment / closing costs. It was gone in about six months.\n\nThe money goes to the people who are ready. Everybody else waits for the next round.\n\nSo now is the time to get started. Your next step is {{next}}. Open your plan and get it moving this week."],
  "day-21": ["Got a pay stub handy?", "One picture, and one thing is off your list.", "Here\u2019s an easy one. Take a picture of your newest pay stub and add it to PREPHUB.\n\nLenders will ask for it, so that\u2019s one thing already done. If you\u2019re 1099, use your last tax return.\n\nThe rest can wait. Just start with one."],
  "day-30": ["Still want to buy a home?", "Your plan is saved. Pick up where you left off.", "It\u2019s been about a month, so I wanted to check on you.\n\nYour plan is still saved, and your next step is {{next}}. If you\u2019re still thinking about buying, tap the button and pick up where you left off.\n\nIf now isn\u2019t the time, that\u2019s okay. It\u2019ll be here when you\u2019re ready. Want to talk it through? Call 1-833-302-8953."],
  monthly: ["How\u2019s your homebuying plan coming along?", "Take a fresh look at your next step in PREPHUB.", "A lot can change in a month. If your income, savings, or timeline changed, take a look at your plan and update anything that\u2019s new. I\u2019ve included a short video to help you get back into it."],
  "welcome-back": ["Your PREPHUB plan is still here", "Watch a quick refresher and pick up where you left off.", "I wanted to check in and leave you with something useful. My short video shows how to get back into PREPHUB. Your plan is ready for you whenever you have time to pick it up."],
  engaged: ["Here\u2019s your next step in PREPHUB", "Use the tools in your next section to keep moving.", "Your PREPHUB score is {{score}}%. Open {{section}} and work on the first item that\u2019s still waiting. Watch the video if you\u2019d like me to walk you through it."],
  // Income track. "dti" is income and debts, "job" is work history. Sent only while that is still their next step.
  "income-dti-start": ["Next up: your income and debts", "This is how you find out what you can afford.", "Your next step in PREPHUB is your income and debts.\n\nIt\u2019s one of the first things a lender will ask about, and it tells you how much house fits your budget.\n\nOpen your calculator and put in what you make before taxes and what you pay on your debts each month. An estimate is fine. If you\u2019re 1099, use your profit after write-offs.\n\nBuying with somebody? Add their income too. Two incomes can change your numbers fast."],
  "income-job-start": ["Next up: your work history", "Start with the job you have today.", "Your next step in PREPHUB is your work history.\n\nLenders usually want to see two years of it. That can be one job, a few jobs, or your own business.\n\nStart with the job you have today and the month you started. Then add the one before it. If you\u2019re 1099, pick \u201C1099 / Self-Employed.\u201D\n\nIt takes a few minutes, and you only have to do it once."],
  "income-dti-3": ["Let\u2019s look at your income and debts", "The calculator in PREPHUB does the math for you.", "A lender looks at two things together: what you make each month before taxes, and what you already pay on your debts each month.\n\nThere\u2019s a calculator in PREPHUB that does the math for you. Put in your income and your monthly payments: car, credit cards, student loans. Use the minimum payment for each card. An estimate is fine to start.\n\nIf you\u2019re 1099 or work for yourself, pick \u201C1099 / Self-Employed\u201D and use your profit for the year, after your business write-offs. That\u2019s closer to what a lender looks at than the total you were paid.\n\nYou\u2019ll see your debt-to-income number right away, so you\u2019ll know if this is what you need to work on."],
  "income-dti-10": ["One payment can make a difference", "Less going out each month leaves more room for a house payment.", "When less of your income goes to debt every month, there\u2019s more room for a house payment.\n\nTry this. Open your calculator and pick the debt you could pay off first. Take it out and watch your number change. Then put it back until it\u2019s really paid off.\n\nAnd while you\u2019re getting ready, try not to finance a car or open a new card. If you\u2019re thinking about it, reply and ask us first."],
  "income-dti-21": ["$50 million, gone in about six months", "That\u2019s how fast the last Hometown Heroes round went.", "The last round of Florida Hometown Heroes opened in August 2025 with $50 million for down payment / closing costs. By February it was all spoken for. That\u2019s about six months.\n\nMore than 3,000 families got that help. When the money runs out, everybody else waits for the next round.\n\nSo now is the time to get started. Open your calculator and put in your income and your debts. If you\u2019re 1099, use your profit after write-offs. An estimate is fine.\n\nNot sure which program fits you? That\u2019s our job. Your job is to be ready."],
  "income-job-3": ["Let\u2019s get your work history in order", "Start with the last two years.", "Lenders usually want to see your last two years of work.\n\nOpen PREPHUB and list each job, with the month you started and the month you left. If you get a W-2, find your pay stubs from the last 30 days and your W-2s from the last two years. If you\u2019re 1099 or work for yourself, pick \u201C1099 / Self-Employed\u201D and find your last two years of tax returns, all pages.\n\nYou don\u2019t have to do it all today. Start with the job you have now."],
  "income-job-10": ["Changed jobs? That\u2019s okay", "A new job or a gap doesn\u2019t automatically stop you.", "A new job or a gap in work doesn\u2019t automatically stop you from buying a home. It just has to be explained.\n\nWrite down the dates and what happened. School, a new baby, a layoff, a better offer. Put it in PREPHUB so it\u2019s ready when somebody asks.\n\nWent from a W-2 job to 1099? Put down the month you made the switch. Lenders usually want to see two years of working for yourself, but some programs accept less. If that\u2019s you, reply and tell us how long it\u2019s been."],
  "income-job-21": ["The money goes to people who are ready", "Get your work history done before the next round is gone.", "A lot of down payment assistance is first come, first served. The last Hometown Heroes round had $50 million, and it was gone in about six months.\n\nYou don\u2019t want to be looking for an old W-2 or a tax return while somebody else gets the money.\n\nNow is the time to get started. Put in the job you have today, or your business if you\u2019re 1099. Then add the one before it.\n\nIf you get stuck, reply and we\u2019ll help you."],
  "income-month": ["Don\u2019t wait until the money is gone", "Some down payment programs run out. Be ready before they do.", "Some of the biggest down payment programs don\u2019t stay open all year. In 2025, Florida Hometown Heroes opened with $50 million, and it was gone in about six months.\n\nWe can\u2019t control when the money runs out. We can control how ready you are.\n\nYou\u2019re {{score}}% ready right now. Your next step is {{section}}. Open PREPHUB and get it done today."],
  "taxes-copy-3": ["Find your last two tax returns", "Your W-2 isn\u2019t your tax return.", "Lenders usually want your last two years of tax returns. Not just the W-2 or the 1099. The return itself, with every page.\n\nIf you filed online, you can most likely log in to that website and download it. If somebody did your taxes, call and ask for a copy.\n\nThen put both years in PREPHUB so they\u2019re in one place when a lender asks. The page tells you which two years.\n\nNeed help filing your taxes? Tap \u201CHelp me file my taxes\u201D and we\u2019ll connect you with one of our preferred tax professionals."],
  "taxes-file-3": ["Haven\u2019t filed yet? Start with one year", "You don\u2019t have to fix everything today.", "Lenders usually want your last two years of tax returns. If one is missing, it can hold up your loan even when everything else is ready.\n\nOpen PREPHUB and mark which years you filed and which ones you didn\u2019t. Then start with one. Get your W-2s or 1099s for that year together.\n\nNeed help? Tap \u201CHelp me file my taxes\u201D and we\u2019ll connect you with one of our preferred tax professionals."],
  "taxes-copy-10": ["Can\u2019t find your tax return?", "The IRS can help, and one way is free.", "If you lost your copy, you can still get your records.\n\nGo to IRS.gov and look for \u201CGet Transcript.\u201D It\u2019s free. A transcript shows most of what was on your return, and many lenders will take it. If a lender wants the full return, you can ask the IRS for a copy. There\u2019s a fee, and it takes longer.\n\nOnce you have it, put it in PREPHUB. If you get stuck, reply and tell us which year you\u2019re missing."],
  "taxes-file-10": ["You don\u2019t have to do your taxes alone", "We work with tax professionals who can get you filed.", "A lot of people put off their taxes because they don\u2019t know where to start. You don\u2019t have to figure it out by yourself.\n\nTap \u201CHelp me file my taxes\u201D and we\u2019ll connect you with one of our preferred tax professionals. Get your W-2s or 1099s together for the years you\u2019re missing.\n\nIf you\u2019re 1099, tell them you\u2019re getting ready to buy a house before you file. Write-offs lower your taxes, but they also lower the income a lender counts.\n\nIf you owe, still file. The IRS has payment plans."],
  "taxes-copy-21": ["Two papers could be holding up your house", "You already did the hard part.", "You already filed. That\u2019s the hard part. All that\u2019s left is getting both returns into PREPHUB.\n\nDown payment money doesn\u2019t wait. The last Hometown Heroes round had $50 million, and it was gone in about six months. The people who got it had their paperwork ready.\n\nNow is the time to get this done. Open your tax page and add the first one today."],
  "taxes-file-21": ["Don\u2019t let a tax return cost you the money", "Down payment help runs out. Get filed before the next round is gone.", "Down payment money doesn\u2019t wait for anybody. The last Hometown Heroes round had $50 million, and it was gone in about six months.\n\nIf your taxes aren\u2019t filed when the money is there, somebody else gets it.\n\nNow is the time to get started. Tap \u201CHelp me file my taxes\u201D and we\u2019ll connect you with one of our preferred tax professionals."],
  "taxes-month": ["Are your taxes ready for a lender?", "A quick check before the next round of money.", "You\u2019re {{score}}% ready right now, and taxes is your next step.\n\nWe can\u2019t control when the down payment money runs out. We can control how ready you are.\n\nOpen your tax page. If you filed, add your return. If you haven\u2019t, tap \u201CHelp me file my taxes\u201D and we\u2019ll connect you with one of our preferred tax professionals."],
  "taxes-season": ["It\u2019s tax season. Let\u2019s get this done", "The best time of year to get your returns ready for a lender.", "This is the best time of the year to get your taxes ready for a lender.\n\nFile this year\u2019s return and save a copy. If you\u2019re missing an older year, do that one at the same time.\n\nGetting a refund? It can go toward your down payment / closing costs.\n\nThe deadline is in the middle of April, and tax offices get busy. Tap \u201CHelp me file my taxes\u201D and we\u2019ll connect you with one of our preferred tax professionals."],
  completed: ["You moved up in PREPHUB", "See your updated score and the next section to work on.", "You finished a section. Your PREPHUB score is now {{score}}%. Take a minute to look at {{section}}, then pick the next item you can finish."],
  "almost-ready": ["You\u2019re almost there", "See what happens when you reach 100% in PREPHUB.", "You\u2019ve put real work into your plan. Watch my video to see what happens at 100%, then go back to PREPHUB and finish the last few items."],
  "webinar-live-7d": ["I\u2019m going live next week", "Join my monthly live PREPHUB webinar.", "I\u2019ll be live in the PREPHUB room on {{webinarDate}}. Bring your questions about buying your first home and getting down payment / closing costs assistance."],
  "webinar-live-1d": ["See you tomorrow in the PREPHUB live room", "Bring your questions to my live webinar.", "Our monthly live PREPHUB webinar is tomorrow, {{webinarDate}}. I\u2019ll answer questions and help you plan your next step."],
  "webinar-live-1h": ["I\u2019m going live in one hour", "Open the PREPHUB live room to join me.", "I go live at {{webinarDate}}. Come as you are, bring a question, and I\u2019ll help you work through the next step."],
  "dpa-welcome": ["Welcome to the DPA Help Center", "See what comes next with DPA and watch my video about down payment assistance.", "I\u2019m Douglas Thompson. You\u2019re ready for the next step with the DPA Help Center. Use the button below when you\u2019re ready to open your application."],
  ready: ["Your next step with the DPA Help Center", "Watch my video and see what happens after you start.", "When you\u2019re ready, sign in to start or resume your application. My team can help you understand what to prepare and how we review down payment / closing costs assistance."],
  application: ["You started your application", "Pick up where you left off and stay connected.", "I\u2019m glad you\u2019re working on your application. Use the link below to pick up where you left off. You can also follow me on Instagram for the next homebuying walkthrough."]
};
var startButton = (key, section2) => ({ "day-2": ["See my next step", nextPage(section2)], "day-5": ["Open my plan", "overview"], "day-14": ["Open my plan", nextPage(section2)], "day-21": ["Add my pay stub", "documents"], "day-30": ["Pick up where I left off", nextPage(section2)] })[key] || null;
var creditCall = ["Want help with your credit? A 640 score could open the door to up to $35,000 toward your down payment / closing costs, if you qualify. Book a free 15-minute call and our credit team will show you what\u2019s holding your score back.", "Book my credit call"];
var offersCreditCall = (key, section2) => section2 === "credit" && ["day-2", "day-14", "day-30"].includes(key);
var strongCall = ["From what you told us, your credit and your income are in good shape. You may be closer than you think. Book a free call with me and we\u2019ll go over what\u2019s left.", "Book my call"];
var taxHelpButton = (key) => /^taxes-(?:copy-3|file-|month|season)/.test(key) ? "Help me file my taxes" : null;

// manager/first-text.mjs?v=1
function firstText(firstName, score, state, link) {
  const name = /^[A-Za-z][A-Za-z '-]{0,24}$/.test(firstName || "") ? firstName.trim() : "";
  const pct = Math.max(0, Math.min(100, Math.round(score)));
  const amount = state === "FL" ? "$35,000" : "";
  const middle = pct >= 100 ? amount ? "You could get up to " + amount + " toward your down payment / closing costs." : "You could get help toward your down payment / closing costs." : "You're closer to homeownership than you think, and we want to tell you why.";
  return "DPA Help Center: Congrats" + (name ? ", " + name : "") + "!\n\nYour readiness score is " + pct + "%.\n\n" + middle + "\n\nBook your call:\n" + link + "\n\nReply STOP to opt out.";
}

// manager/dpa-welcome-v2.mjs?v=2
var N = "#021124";
var R = "#D22630";
var M = "#52617c";
var LINE = "#DDE4F0";
var SANS = "Inter,'Helvetica Neue',Arial,sans-serif";
var CAL = "https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/dpa-email-assets/calendar.png";
var esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
var safe = (v) => {
  try {
    const u = new URL(v);
    return u.protocol === "https:" && !u.username && !u.password ? u.href : "";
  } catch {
    return "";
  }
};
var STATES = { FL: "Florida" };
function renderWelcomeV2({ firstName, score, state, bookUrl, unsubscribeUrl, subject, nextStep }) {
  const book = safe(bookUrl), unsub = safe(unsubscribeUrl);
  if (!book || !unsub) throw new Error("Welcome v2 needs a booking link and an unsubscribe link");
  const pct = Math.max(0, Math.min(100, Number(score) || 0));
  const ready = pct >= 100;
  const name = /^[\p{L}\p{M}’' -]{1,40}$/u.test(firstName || "") ? String(firstName).trim() : "";
  const offer = dpaStateOffer(state);
  const where = STATES[String(state || "").toUpperCase()] || "";
  const sub = ready ? "On reaching 100% readiness." : "On taking your first step toward homeownership.";
  const next2 = ready ? "See your next step &rarr;" : "See what&rsquo;s left to reach 100% &rarr;";
  const bullets = ready ? ["The programs you may qualify for", "How much you could get", "Starting your application together"] : ["What you may qualify for", "What&rsquo;s holding your score back", "Your fastest path to 100%"];
  const a = (t, st = "") => `<a href="${esc(book)}" style="color:${R};font-weight:700;text-decoration:none;${st}">${t}</a>`;
  const button = (t) => `<a href="${esc(book)}" style="display:inline-block;background:${R};color:#ffffff;text-decoration:none;font:800 15px/1 ${SANS};letter-spacing:.06em;padding:16px 26px;border-radius:4px;white-space:nowrap">${t}</a>`;
  const money = offer.amount ? `
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="stack"><tr>
   <td valign="middle" style="padding-right:16px">
    <div style="font:800 11px/1 ${SANS};letter-spacing:.2em;color:${R}">GET UP TO</div>
    <div class="money" style="font:900 52px/1 ${SANS};letter-spacing:-.04em;color:${N};margin:6px 0 8px">${esc(offer.amount)}</div>
    <div style="font:400 15px/1.5 ${SANS};color:${M}">toward your down payment / closing costs${where ? " in " + where : ""}. For those who qualify.</div>
   </td>
   <td valign="middle" align="right" class="pad-top">${a("Check your eligibility &rarr;", "font-size:15px;white-space:nowrap")}</td>
  </tr></table>
  <div style="height:1px;background:${LINE};margin:34px 0;font-size:0;line-height:0">&nbsp;</div>` : "";
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><title>${esc(subject || "DPA Help Center")}</title>
<style>
@media only screen and (max-width:480px){
 .wrap{padding:0!important}.card{border-radius:0!important}.in{padding:28px 22px!important}
 .stack td{display:block!important;width:100%!important;text-align:left!important;padding-right:0!important}
 .pad-top{padding-top:16px!important}
 .pct{font-size:64px!important}.pct-label{display:block!important;padding:8px 0 0!important}
 .big{font-size:32px!important}.why-line{font-size:17px!important;white-space:normal!important}.br{display:inline!important}
 .why{font-size:64px!important;margin-top:22px!important}.money{font-size:44px!important}
 .cal{width:84px!important;height:auto!important}
}
</style></head>
<body style="margin:0;padding:0;background:#EFF5FF">
<div style="display:none;max-height:0;overflow:hidden">You&rsquo;re closer to homeownership than you think. Book your call.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#EFF5FF"><tr><td class="wrap" align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="card" style="max-width:600px;background:#ffffff;border-radius:6px"><tr><td class="in" style="padding:36px 40px;font-family:${SANS};color:${N}">

 <div style="font:900 20px/1 ${SANS};letter-spacing:.14em;color:${N}">DPA HELP CENTER</div>
 <div style="height:3px;width:56px;background:${R};margin:14px 0 30px;font-size:0;line-height:0">&nbsp;</div>

 <h1 class="big" style="margin:0;font:800 40px/1.1 ${SANS};letter-spacing:-.025em;color:${N}">Congratulations${name ? ", " + esc(name) : ""} &#127881;</h1>
 <p style="margin:8px 0 28px;font:400 16px/1.45 ${SANS};color:${M}">${sub}</p>

 <table role="presentation" cellpadding="0" cellspacing="0" class="stack"><tr>
  <td valign="middle" style="padding-right:18px"><div class="pct" style="font:900 72px/1 ${SANS};letter-spacing:-.04em;color:${N}">${pct}%</div></td>
  <td valign="middle" class="pct-label">
   <div style="font:700 17px/1.3 ${SANS};color:${N}">Your Readiness Score</div>
   ${!ready && nextStep ? `<div style="font:400 15px/1.4 ${SANS};color:${M};margin:3px 0 4px">Your next step: ${esc(nextWords(nextStep))}</div>` : ""}
   ${a(next2, "font-size:14px")}
  </td></tr></table>

 <div style="height:1px;background:${LINE};margin:30px 0 14px;font-size:0;line-height:0">&nbsp;</div>

 <div style="text-align:center;padding:14px 0">
  <div class="why-line" style="font:700 22px/1.3 ${SANS};letter-spacing:-.01em;color:${N}">You&rsquo;re closer to homeownership<span class="br" style="display:none"><br></span> than you think.</div>
  <div class="why-line" style="font:700 22px/1.3 ${SANS};letter-spacing:-.01em;color:${N};margin-top:4px">And we want to tell you</div>
  <div class="why" style="font:900 76px/1 ${SANS};letter-spacing:-.04em;color:${N};margin-top:28px">${a("why", `color:${N};font-weight:900`)}</div>
  <div style="font:700 28px/1 ${SANS};color:${R};margin:6px 0 20px">&darr;</div>
  ${button("BOOK YOUR CALL")}
 </div>

 <div style="height:34px;font-size:0;line-height:0">&nbsp;</div>
 ${money}

 <a href="${esc(book)}" style="float:right;margin:0 0 10px 18px"><img class="cal" src="${CAL}" width="110" height="103" alt="Pick a time" style="display:block;border:0"></a>
 <div style="font:800 11px/1 ${SANS};letter-spacing:.2em;color:${R};margin:2px 0 8px">YOUR CALL</div>
 <div style="font:800 22px/1.25 ${SANS};letter-spacing:-.025em;color:${N};margin:0 0 10px">Fifteen minutes with a DPA specialist</div>
 <table role="presentation" cellpadding="0" cellspacing="0" style="margin-bottom:16px">${bullets.map((t) => `<tr><td style="padding:3px 10px 3px 0;color:${R};font-weight:900;vertical-align:top;font-family:${SANS}">&#10003;</td><td style="padding:3px 0;font:400 15px/1.5 ${SANS};color:${N}">${t}</td></tr>`).join("")}</table>
 <div style="font:400 16px/1.5 ${SANS};color:${N};clear:both"><b>Let&rsquo;s talk now.</b> ${a("Pick a time that works for you &rarr;", "white-space:nowrap")}</div>

 <p style="font:400 12px/1.5 ${SANS};color:#7A86A3;margin:28px 0 0">Your readiness score is based on your responses and is not a loan approval. Program availability and qualification requirements vary. Program rules apply.</p>
</td></tr></table>
<div style="padding:18px 22px;font:11px/1.6 ${SANS};color:#5B6A8E;text-align:center">
 <a href="${esc(unsub)}" style="color:#5B6A8E">Unsubscribe</a> &middot; <a href="https://www.dpahelpcenter.com/privacy/" style="color:#5B6A8E">Privacy</a> &middot; <a href="https://www.dpahelpcenter.com/sms-terms/" style="color:#5B6A8E">SMS terms</a>
</div>
</td></tr></table></body></html>`;
  const text2 = [
    `Congratulations${name ? ", " + name : ""}!`,
    sub.replace(/&rsquo;/g, "\u2019"),
    `Your Readiness Score: ${pct}%`,
    !ready && nextStep ? "Your next step: " + nextWords(nextStep) : "",
    "You\u2019re closer to homeownership than you think. And we want to tell you why.",
    "Book your call: " + book,
    offer.amount ? `Get up to ${offer.amount} toward your down payment / closing costs${where ? " in " + where : ""}. For those who qualify.` : "",
    "Your call: fifteen minutes with a DPA specialist.",
    ...bullets.map((b) => "- " + b.replace(/&rsquo;/g, "\u2019")),
    "Let\u2019s talk now. Pick a time that works for you: " + book,
    "Your readiness score is based on your responses and is not a loan approval. Program availability and qualification requirements vary. Program rules apply.",
    "Unsubscribe: " + unsub
  ].filter(Boolean).join("\n\n");
  return { html, text: text2 };
}

// manager/tax-help-words.mjs?v=2
var tel = (p) => {
  const d = String(p || "").replace(/\D/g, "").slice(-10);
  return d.length === 10 ? "(" + d.slice(0, 3) + ") " + d.slice(3, 6) + "-" + d.slice(6) : "";
};
var helpText = ({ first: first2 }) => "DPA Help Center: Hi " + (first2 || "there") + ", we got your request for help with your taxes. One of our preferred affiliate tax professionals will reach out to you. Reply STOP to opt out.";
var partnerText = ({ name, phone }) => "DPA Help Center: New tax client for you.\n\n" + name + "\n" + tel(phone) + "\n\nThey asked for help filing their taxes and know you will be calling. Reply STOP to opt out.";

// manager/text-spacing.mjs?v=1
var LINK = /\s*((?:https?:\/\/|(?:[a-z0-9-]+\.)*dpahelpcenter\.com\/)[^\s]+)/gi;
var STOP = /(?:^|\s+)(Reply STOP to (?:opt out|end(?: texts)?)\.)\s*$/i;
var GREETING = /^((?:DPA Help Center: )?(?:Hi [^,.!?\n]{1,60},|Hey [^,.!?\n]{1,60}!))\s+(\S)/;
var sentences = (line) => line.split(/(?<=[.!?])(?<!\b(?:[A-Z]|Mr|Mrs|Ms|Dr|Jr|Sr|St)\.)\s+(?=["“]?[A-Z0-9])/u);
function group(line) {
  const out = [];
  for (const s of sentences(line)) {
    const last = out.length - 1;
    if (last >= 0 && !s.endsWith(":") && (out[last] + " " + s).length <= 90) out[last] += " " + s;
    else out.push(s);
  }
  return out;
}
function paragraph(line) {
  const out = [];
  let from = 0;
  const words = (text2) => {
    const t = text2.trim();
    if (t) out.push(...group(t));
  };
  const link = (url) => {
    const last = out.length - 1;
    if (last >= 0 && !/^https?:|\n/.test(out[last])) out[last] += "\n" + url;
    else out.push(url);
  };
  for (const m of line.matchAll(LINK)) {
    words(line.slice(from, m.index));
    link(m[1].replace(/[.,]+$/, ""));
    from = m.index + m[0].length;
  }
  words(line.slice(from));
  return out;
}
function spaceText(value) {
  let body = String(value ?? "").replace(/\r\n?/g, "\n").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').trim();
  const stop = STOP.exec(body)?.[1];
  if (stop) body = body.replace(STOP, "");
  const parts = [];
  for (const block of body.split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean)) {
    if (block.includes("\n")) {
      parts.push(block);
      continue;
    }
    if (/^(?:https?:\/\/|(?:[a-z0-9-]+\.)*dpahelpcenter\.com\/)\S+$/i.test(block) && parts.length && !parts.at(-1).includes("\n")) {
      parts[parts.length - 1] += "\n" + block;
      continue;
    }
    const hi = parts.length ? null : GREETING.exec(block);
    if (hi) {
      parts.push(hi[1]);
      parts.push(...paragraph(hi[2].toUpperCase() + block.slice(hi[0].length)));
    } else parts.push(...paragraph(block));
  }
  if (stop) parts.push(stop);
  return parts.join("\n\n");
}

// manager/prephub-sms-plan.mjs?v=4
var host = "https://www.dpahelpcenter.com";
var smsLinks = {
  prephub: host + "/prephub/",
  application: host + "/application/",
  registration: host + "/webinar/prephub-live/"
};
var smsSteps = [
  ["welcome", "new", "Right after signup", "Hi {first_name}, welcome to PREPHUB. Your plan is ready here: {prephub_link}"],
  ["missed", "new", "10 minutes after Daisy gets no answer or voicemail", "Hi {first_name}, Daisy from Doug's team just tried you. Your PREPHUB plan is waiting: {prephub_link}. Call 1-833-302-8953 or text back anytime."],
  ["login_2", "new", "Day 2 \xB7 only before first login", "Hi {first_name}, {score_line}. See what's left to reach 100%: {prephub_link}"],
  ["login_4", "new", "Day 4 \xB7 only before first login", "Hi {first_name}, your next step is {next_step}. PREPHUB shows you what to do first: {step_link}"],
  ["login_7", "new", "Day 7 \xB7 only before first login", "Hi {first_name}, down payment money runs out, and it goes to the people who are ready. Open your plan today: {prephub_link}"],
  ["login_14", "new", "Day 14 \xB7 last login reminder", "Hi {first_name}, still want to buy a home? Your plan is saved. Pick up here when you're ready: {prephub_link}"],
  ...[7, 14, 30].map((day) => ["step_" + day, "engaged", "Day " + day + " on the same step", "Hi {first_name}, you're {score}% ready. Your next step is {section}. Pick up where you left off: {prephub_link}"]),
  ["ready", "ready", "When a PREPHUB lead reaches 100%", "Hi {first_name}, you're 100% ready! Doug's team will reach out to start your application."],
  ["dpa_start", "ready", "Signup at 100% or entry to the DPA track", "Hi {first_name}, you're ready. Start your application here: {application_link}"],
  ["dpa_resume", "applied", "Application saved and unfinished after 3 days", "Hi {first_name}, your application is saved. Finish it here: {application_link}"],
  ["callback", "callback", "After a callback from the verified voice number is scheduled", "Hi {first_name}, you asked for a callback. Doug's team will call you {day_time} from 689-268-1400."],
  ["transfer", "callback", "Transfer did not connect and a same-day Doug callback is assigned", "Hi {first_name}, sorry we missed each other. Doug will call you back today."],
  ["live_registered", "live", "At registration", "You're registered for PREPHUB Live with Doug, Tue {date} at 7 PM ET. Link: {live_link}"],
  ["live_day", "live", "Day before", "PREPHUB Live with Doug is tomorrow at 7 PM ET. Bring your questions: {live_link}"],
  ["live_hour", "live", "1 hour before", "PREPHUB Live starts in 1 hour (7 PM ET): {live_link}"],
  ["live_start", "live", "At start", "We're live now! Join here: {live_link}"],
  ["live_replay", "live", "Next day if they didn\u2019t attend and a replay is available", "Missed PREPHUB Live? Watch the replay: {replay_link}"]
];
var taxSmsSteps = [
  ["tax_step_7", "engaged", "7 quiet days", "Hi {first_name}, taxes is your next step. Put your last two tax returns in PREPHUB here: {tax_link}"],
  ["tax_step_14", "engaged", "14 quiet days", "Hi {first_name}, still need to file your taxes? Tap here and we'll connect you with one of our preferred tax professionals: {tax_help_link}"],
  ["tax_step_30", "engaged", "30 quiet days", "Hi {first_name}, down payment money runs out. Don't let your taxes hold you up. Pick up where you left off: {tax_link}"]
];
var incomeSmsSteps = [
  ["income_step_7", "engaged", "7 quiet days", "Hi {first_name}, a lender will ask what you make and what you owe. Put your numbers in the calculator and see where you stand: {income_link}"],
  ["income_step_14", "engaged", "14 quiet days", "Hi {first_name}, want to know how much house fits your budget? If you're buying with somebody, add their income too: {income_link}"],
  ["income_step_30", "engaged", "30 quiet days", "Hi {first_name}, the last Hometown Heroes round was gone in about six months. Get your income done now, so you're ready for the next one: {income_link}"],
  ["job_step_7", "engaged", "7 quiet days", "Hi {first_name}, your work history is next. Start with the job you have today. It takes a few minutes: {job_link}"],
  ["job_step_14", "engaged", "14 quiet days", "Hi {first_name}, changed jobs or went 1099? That doesn't automatically stop you. Put your dates in here: {job_link}"],
  ["job_step_30", "engaged", "30 quiet days", "Hi {first_name}, the last Hometown Heroes round was gone in about six months. Get your work history done now, so you're ready for the next one: {job_link}"]
];
var byKey = new Map([...smsSteps, ...taxSmsSteps, ...incomeSmsSteps].map((step) => [step[0], step[3]]));

// manager/credit-journey-model.mjs?v=2
var rows = {
  D: "Logged in \xB7 hasn\u2019t picked a path",
  A: "Picked a plan",
  A2: "Picked a plan \xB7 went quiet",
  B: "Has their own plan",
  C: "Doing it free \xB7 moving fast",
  C2: "Doing it free \xB7 stopped on a step",
  Q: "Asks a question",
  S: "Switches paths",
  O: "Opt-outs & no pickup",
  R: "Comes back",
  Handoff: "100% handoff"
};

// manager/dpa-readiness-templates.mjs?v=2
var APPLY = "Start my application";
var FINISH = "Finish my application";
var CALL = "Book my call";
var VIDEO = "Watch the video";
var READY_LETTERS = Object.freeze({
  ready: {
    label: "They reach 100%",
    when: "Right away",
    subject: "{first}, you\u2019re ready",
    body: "You made it to 100%. From what you told us, your credit, your income, your taxes and your work history are where they need to be.\n\nA lot of people work for months to get where you are right now.\n\n{money}So let\u2019s get you moving. Pick a time and we\u2019ll go over it together on the phone. If you\u2019d rather get a head start, you can begin your application now.\n\nHave a question first? Just reply to this email.",
    buttons: [CALL, APPLY],
    text: "Hi {first}, it's Doug with DPA Help Center. You're at 100%, so you're ready for the next step. Want to go over it together? Pick a time that works for you: {book} Reply STOP to opt out."
  },
  unwatched: {
    label: "No call, no application",
    when: "The next day",
    subject: "Before you apply",
    body: "I have a short video for people who are right where you are, ready to buy and wondering what comes next. Give it a couple of minutes before you apply.\n\nThen, if you\u2019d rather talk it through, pick a time and ask me anything. That\u2019s what the call is for.",
    buttons: [VIDEO, CALL]
  },
  watched: {
    label: "They watched the video",
    when: "After they watch it",
    subject: "What questions do you have?",
    body: "Thanks for watching the video.\n\nWhat questions did it bring up for you? Reply and tell me, or pick a time and we\u2019ll talk it through.\n\nIf you\u2019re good to go, start your application. It helps to have your last two tax returns, your recent pay stubs and your bank statements close by.",
    buttons: [APPLY, CALL]
  },
  start4: {
    label: "Still no application",
    when: "Day 4",
    subject: "What\u2019s holding you up?",
    body: "You\u2019re ready to apply, but I haven\u2019t seen an application from you yet. What\u2019s holding you up?\n\nIf it\u2019s because you haven\u2019t found a house, that\u2019s okay. You don\u2019t need one picked out to apply. Applying first shows you what you can afford, so you know where to look.\n\nIf it\u2019s something else, reply and tell me. There\u2019s usually a way to work through it.",
    buttons: [APPLY, CALL],
    text: "Hi {first}, Doug here. I haven't seen your application yet. Is something holding you up? Text me back and let me know."
  },
  start10: {
    label: "Still no application",
    when: "Day 10",
    subject: "Let\u2019s do it together",
    body: "If the application feels like a lot, let\u2019s do it together.\n\nPick a time and have your pay stubs and tax returns close by. We\u2019ll go through it on the phone, one question at a time.",
    buttons: [CALL, APPLY],
    text: "Hi {first}, Doug here. If the application feels like a lot, we can do it together on the phone. Pick a time: {book}"
  },
  start21: {
    label: "Still no application",
    when: "Day 21",
    subject: "The money doesn\u2019t wait",
    body: "{runsout}You already did the hard part. I don\u2019t want you to miss it because of an application.\n\nStart it today, or pick a time and we\u2019ll get it done together.",
    buttons: [APPLY, CALL]
  },
  day2: {
    label: "Opened it, didn\u2019t finish",
    when: "2 days after they open it",
    subject: "Did you get stuck on something?",
    body: "You opened your application, but I haven\u2019t received it yet. Did you get stuck on something?\n\nIf a question stopped you, reply and tell me which one. I\u2019ll help you with it.\n\nIf you just ran out of time, you can pick it back up here.",
    buttons: [FINISH, CALL],
    text: "Hi {first}, Doug here. You opened your application but I haven't received it yet. Did you get stuck on something? Text me back and I'll help."
  },
  day5: {
    label: "Opened it, didn\u2019t finish",
    when: "Day 5",
    subject: "Want to finish it together?",
    body: "Your application is still open. Want to finish it together?\n\nPick a time and we\u2019ll go through what\u2019s left on the phone. If you\u2019d rather do it yourself, it\u2019s right here waiting for you.",
    buttons: [CALL, FINISH],
    text: "Hi {first}, Doug here. Your application is still open. Want to finish it together on the phone? Pick a time: {book}"
  },
  day10: {
    label: "Opened it, didn\u2019t finish",
    when: "Day 10",
    subject: "Is it the paperwork?",
    body: "When an application stops halfway, it\u2019s usually the paperwork. So here\u2019s what to pull together:\n\nYour last two tax returns. Your last 30 days of pay stubs. Your last two months of bank statements. A photo ID.\n\nMissing one of those? Reply and tell me which one, and we\u2019ll figure it out.",
    buttons: [FINISH, CALL],
    text: "Hi {first}, Doug here. Is it the paperwork that's holding up your application? Tell me what you're missing and we'll figure it out."
  },
  day21: {
    label: "Opened it, didn\u2019t finish",
    when: "Day 21",
    subject: "The money doesn\u2019t wait",
    body: "{runsout}You\u2019re already at 100% and your application is started. Let\u2019s not leave it there.\n\nFinish it today, or pick a time and we\u2019ll get it done together.",
    buttons: [FINISH, CALL]
  },
  month: {
    label: "Checking in",
    when: "Once a month, until they apply",
    subject: "Are you still looking to buy?",
    body: "I\u2019m checking in to see where things stand. Are you still looking to buy a home?\n\nIf something changed, like your job, your income or your timing, reply and tell me. We\u2019ll update your plan around it.\n\nIf now isn\u2019t the time, tell me when I should check back. And if you\u2019re ready, pick a time and let\u2019s talk.",
    buttons: [CALL, APPLY],
    text: "Hi {first}, it's Doug with DPA Help Center. Are you still looking to buy a home? If your timing changed, just text me back and let me know. Reply STOP to opt out."
  },
  submitted: {
    label: "They apply",
    when: "Right away",
    subject: "I got your application",
    body: "Your application came through. Thank you.\n\nI\u2019ll look it over and reach out to you about what comes next.\n\nUntil we talk, please don\u2019t open new credit, finance a car or change jobs. Any of those can change your numbers. If one of them is about to happen, tell me first.",
    buttons: [CALL],
    text: "Hi {first}, it's Doug. I got your application, thank you. I'll look it over and reach out about what comes next. Until then, please don't open any new credit."
  }
});
var DPA_READINESS_STAGES = Object.freeze(Object.fromEntries(Object.entries(READY_LETTERS).map(([k, l]) => [k, { label: l.label, preheader: l.body.split("\n\n")[0].replace(/\{\w+\}/g, "") || l.subject }])));
var cleanName = (value) => {
  const n = String(value || "").replace(/\s+/g, " ").trim();
  return /^[\p{L}\p{M}’' -]{1,40}$/u.test(n) ? n : "";
};
function stageOf(stage) {
  if (!Object.hasOwn(READY_LETTERS, stage)) throw new RangeError(`Unknown DPA readiness stage: ${stage}`);
  return READY_LETTERS[stage];
}
function letterWords(stage, { firstName, state } = {}) {
  const letter = stageOf(stage), first2 = cleanName(firstName), offer = dpaStateOffer(state);
  const words = {
    money: offer.amount ? `In Florida, you could get up to ${offer.amount} toward your down payment / closing costs through ${offer.program}. That\u2019s for those who qualify, and program rules apply.

` : "",
    runsout: offer.amount ? "The last round of Hometown Heroes money was gone in about six months. When it runs out, everybody waits for the next one.\n\n" : "Down payment help is limited. When it runs out, everybody waits for the next round.\n\n"
  };
  const fill2 = (t) => t.replace(/\{(\w+)\}/g, (_, k) => words[k] ?? "");
  const subject = first2 ? letter.subject.replace("{first}", first2) : letter.subject.replace("{first}, y", "Y");
  return { subject, greeting: first2 ? `Hi ${first2},` : "Hi,", paragraphs: fill2(letter.body).split("\n\n").filter(Boolean), buttons: letter.buttons };
}
function renderCompactDpaReadinessSms(stage, { firstName, bookUrl = "" } = {}) {
  const words = stageOf(stage).text;
  if (!words) throw Error("No text goes with this DPA readiness milestone");
  if (words.includes("{book}") && !bookUrl) throw Error("DPA booking link unavailable");
  const first2 = cleanName(firstName);
  return words.replace("Hi {first},", first2 ? `Hi ${first2},` : "Hi,").replace("{book}", bookUrl);
}
var gsmBasic = new Set(Array.from(`@\xA3$\xA5\xE8\xE9\xF9\xEC\xF2\xC7
\xD8\xF8\r\xC5\xE5\u0394_\u03A6\u0393\u039B\u03A9\u03A0\u03A8\u03A3\u0398\u039E\xC6\xE6\xDF\xC9 !"#\xA4%&'()*+,-./0123456789:;<=>?\xA1ABCDEFGHIJKLMNOPQRSTUVWXYZ\xC4\xD6\xD1\xDC\xA7\xBFabcdefghijklmnopqrstuvwxyz\xE4\xF6\xF1\xFC\xE0`));
var gsmExtended = new Set(Array.from("^{}\\[~]|\u20AC\f"));

// manager/event-track.mjs?v=5
var TOPICS = {
  "2026-12-29": "the programs that can help with your down payment / closing costs",
  "2027-01-26": "credit, and what really moves your score",
  "2027-02-23": "income and debts, and how much home fits your budget",
  "2027-03-30": "tax returns and job history, and how to get your file ready",
  "2027-04-27": "what\u2019s open right now in Florida",
  "2027-05-25": "the programs that can help with your down payment / closing costs",
  "2027-06-29": "credit, and what really moves your score",
  "2027-07-27": "income and debts, and how much home fits your budget",
  "2027-08-31": "tax returns and job history, and how to get your file ready",
  "2027-09-28": "what\u2019s open right now in Florida",
  "2027-10-26": "the programs that can help with your down payment / closing costs",
  "2027-11-30": "credit, and what really moves your score",
  "2027-12-28": "income and debts, and how much home fits your budget"
};
var EVENT = [
  {
    id: "lateinvite",
    once: "2026-12-29",
    days: -2,
    at: "14:00",
    when: "This month only \xB7 Sun, Dec 27, 2 PM",
    side: "out",
    ch: "email",
    about: "The invite",
    subject: "Tuesday at 7: more than one way to get help buying a home",
    body: "Hi {first},\n\nMost people hear about one down payment program and stop there if it doesn\u2019t fit. There\u2019s more than one way to get help.\n\nThis {date} at 7 PM Eastern, I\u2019m going live to walk through it: {programs}. Each one has its own rules, and some open and close during the year.\n\nWe\u2019ll also share some wins, and I\u2019ll answer your questions live. You\u2019ll meet people working toward the same thing you are.\n\nIt\u2019s one hour, it\u2019s free and it\u2019s online. Come even if you\u2019re just getting started.",
    buttons: [["Save my spot", "register"]]
  },
  {
    id: "came",
    days: 1,
    at: "10:00",
    when: "The day after \xB7 Wed 10 AM",
    side: "came",
    ch: "email",
    about: "If they came",
    subject: "Thank you for coming, {first}",
    body: "Hi {first},\n\nIt was good to have you with us last night.\n\nPick one thing you heard and get it done this week. Then come back and tell us how it went. The next PREPHUB Live is {next} at 7 PM Eastern.\n\nWe do this every month, and you can keep coming until you have your keys. Know somebody who\u2019s thinking about buying? Bring them with you.",
    call: "Did something from last night make you think about your own situation? Book a free call and we\u2019ll go over what\u2019s next for you.",
    buttons: [["Save my spot", "register"], ["Invite a friend", "friend"]]
  },
  {
    id: "after",
    days: 1,
    at: "10:00",
    when: "The day after \xB7 Wed 10 AM",
    side: "missed",
    ch: "email",
    about: "If they didn\u2019t come",
    subject: "Let\u2019s keep going, {first}",
    body: "Hi {first},\n\nLast night was PREPHUB Live, our monthly get-together for people working toward their first home. If you couldn\u2019t make it, there\u2019s another one coming.\n\nWherever you are on the journey, stay on it. We do this every month, and you can keep coming until you have your keys. The next one is {next} at 7 PM Eastern.\n\nKnow somebody who\u2019s thinking about buying? Bring them with you.",
    call: "Couldn\u2019t make it? Let\u2019s talk one on one. Book a free call and we\u2019ll go over what\u2019s next for you.",
    buttons: [["Save my spot", "register"], ["Invite a friend", "friend"]]
  },
  {
    id: "onething",
    days: -21,
    at: "10:00",
    when: "3 weeks before \xB7 Tue 10 AM",
    side: "all",
    ch: "email",
    about: "Hold yourself accountable",
    subject: "{first}, what\u2019s your one thing this month?",
    body: "Getting ready to buy a home can feel like a lot. So pick one thing.\n\nPay one card down. Find one tax return. Upload one pay stub. Open your plan, choose it, and finish it before {date}.\n\nThen come tell us about it. It\u2019s easier to get something done when people are waiting to hear how it went.",
    buttons: [["Pick my one thing", "prephub"], ["Save my spot", "register"]]
  },
  {
    id: "community",
    days: -14,
    at: "10:00",
    when: "2 weeks before \xB7 Tue 10 AM",
    side: "out",
    ch: "email",
    about: "Join the community",
    subject: "You don\u2019t have to figure this out by yourself",
    body: "Hi {first},\n\nOnce a month, people who are working toward their first home get together with me online. Some are just getting started. Some are almost there.\n\nOn {date} I\u2019m teaching {topic}. You can ask your questions in the chat and hear from people doing the same thing you are.\n\nCome for the answers. Stay for the people.",
    buttons: [["Save my spot", "register"]]
  },
  {
    id: "win",
    days: -14,
    at: "10:00",
    when: "2 weeks before \xB7 Tue 10 AM",
    side: "in",
    ch: "email",
    about: "Share your wins",
    subject: "Got a win? Bring it to PREPHUB Live",
    body: "Hi {first},\n\nYou\u2019re signed up for {date}. Before I teach anything, we celebrate what people got done.\n\nIt doesn\u2019t have to be big. If you opened a letter you\u2019d been putting off, that counts.\n\nBring yours and share it with everybody that night. Somebody there may need to hear it.",
    buttons: [["Invite a friend", "friend"]]
  },
  {
    id: "question",
    days: -7,
    at: "10:00",
    when: "1 week before \xB7 Tue 10 AM",
    side: "out",
    ch: "email",
    about: "Get your questions answered",
    subject: "What\u2019s your biggest question about buying a home?",
    body: "Hi {first},\n\nNext Tuesday at 7 PM Eastern, I\u2019m answering questions live.\n\nCan I buy with my score? What if I didn\u2019t file last year? Do I have to pay the help back? Bring the one that\u2019s been on your mind.\n\nThere\u2019s a place to write it when you save your spot, so I can get to it that night.",
    buttons: [["Save my spot", "register"]]
  },
  {
    id: "friend",
    days: -7,
    at: "10:00",
    when: "1 week before \xB7 Tue 10 AM",
    side: "in",
    ch: "email",
    about: "Bring a friend",
    subject: "Who do you know that\u2019s still renting?",
    body: "Hi {first},\n\nYou probably know somebody who\u2019s thinking about buying a home and doesn\u2019t know where to start.\n\nBring them next Tuesday. It\u2019s free, and it helps to have somebody doing this with you.\n\nTap below and you\u2019ll get a link you can text them yourself.",
    buttons: [["Invite a friend", "friend"]]
  },
  {
    id: "callout",
    days: -5,
    at: "13:00",
    when: "5 days before \xB7 Thu afternoon",
    side: "out",
    ch: "call",
    about: "Reminder",
    subject: "Daisy reminds them it\u2019s coming",
    body: "\u201CHi {first}, this is Daisy, the AI assistant at DPA Help Center. Quick reminder, PREPHUB Live is Tuesday night at 7 Eastern. Bring your wins, your questions, and a friend. It\u2019s a whole community of first-time home buyers, and we\u2019d love to see you there.\u201D\n\nIf they say they want to come, she saves their spot.\n\nThen she asks: \u201CIs there anything you\u2019d like me to pass along to Doug before I let you go?\u201D She listens, says it back, and saves it for you.\n\nThen she ends the call: \u201CThank you for your time, {first}. It was a pleasure speaking with you. Have a nice day. Goodbye.\u201D"
  },
  {
    id: "callin",
    days: -5,
    at: "13:00",
    when: "5 days before \xB7 Thu afternoon",
    side: "in",
    ch: "call",
    about: "Reminder",
    subject: "Daisy reminds them it\u2019s coming",
    body: "\u201CHi {first}, this is Daisy, the AI assistant at DPA Help Center. Quick reminder, PREPHUB Live is Tuesday night at 7 Eastern, and you\u2019re on the list. Bring your wins, your questions, and a friend. It\u2019s a whole community of first-time home buyers, and we\u2019d love to see you there.\u201D\n\nThen she asks: \u201CIs there anything you\u2019d like me to pass along to Doug before I let you go?\u201D She listens, says it back, and saves it for you.\n\nThen she ends the call: \u201CThank you for your time, {first}. It was a pleasure speaking with you. Have a nice day. Goodbye.\u201D"
  },
  {
    id: "tomorrowout",
    days: -1,
    at: "10:00",
    when: "The day before \xB7 Mon 10 AM",
    side: "out",
    ch: "email",
    about: "Come as you are",
    subject: "Tomorrow at 7: come as you are",
    body: "Hi {first},\n\nPREPHUB Live is tomorrow at 7 PM Eastern. You don\u2019t need a perfect score or all your paperwork. You just need to show up.\n\nIt\u2019s one hour, it\u2019s free, and you can join from your phone.",
    buttons: [["Save my spot", "register"]]
  },
  {
    id: "spotSms",
    days: -1,
    at: "10:00",
    when: "The day before \xB7 Mon 10 AM",
    side: "out",
    ch: "text",
    about: "Save your spot",
    subject: "Text",
    body: "Hi {first}, it\u2019s Doug with DPA Help Center. PREPHUB Live is tomorrow at 7 PM ET. It\u2019s free and online. Save your spot: {join} Reply STOP to opt out."
  },
  {
    id: "tomorrowin",
    days: -1,
    at: "10:00",
    when: "The day before \xB7 Mon 10 AM",
    side: "in",
    ch: "email",
    about: "See you tomorrow",
    subject: "Tomorrow at 7: your link is inside",
    body: "Hi {first},\n\nI\u2019ll see you tomorrow at 7 PM Eastern. Bring one win and one question.\n\nKeep this email so your link is easy to find.",
    buttons: [["Join PREPHUB Live", "join"], ["Invite a friend", "friend"]]
  },
  {
    id: "tomorrowSms",
    days: -1,
    at: "10:00",
    when: "The day before \xB7 Mon 10 AM",
    side: "in",
    ch: "text",
    about: "See you tomorrow",
    subject: "Text",
    body: "Hi {first}, it\u2019s Doug with DPA Help Center. PREPHUB Live is tomorrow at 7 PM ET. Bring a win or a question. Join here: {join} Reply STOP to opt out."
  },
  {
    id: "todayout",
    days: 0,
    at: "09:00",
    when: "Event day \xB7 Tue 9 AM",
    side: "out",
    ch: "email",
    about: "There\u2019s still time",
    subject: "Tonight at 7 PM Eastern",
    body: "Hi {first},\n\nWe\u2019re live tonight at 7 PM Eastern. We\u2019ll share some wins, I\u2019ll teach {topic}, and then I\u2019ll take your questions.\n\nThere\u2019s still time to save your spot.",
    buttons: [["Save my spot", "register"]]
  },
  {
    id: "todayin",
    days: 0,
    at: "09:00",
    when: "Event day \xB7 Tue 9 AM",
    side: "in",
    ch: "email",
    about: "Tonight\u2019s the night",
    subject: "Tonight at 7 PM Eastern: here\u2019s your link",
    body: "Hi {first},\n\nTonight\u2019s the night. The room opens at 6:50, and we start right at 7 PM Eastern.\n\nHave your win and your question ready. I\u2019ll see you there.",
    buttons: [["Join PREPHUB Live", "join"]]
  },
  {
    id: "hourSms",
    days: 0,
    at: "18:00",
    when: "Event day \xB7 Tue 6 PM",
    side: "in",
    ch: "text",
    about: "One hour to go",
    subject: "Text",
    body: "{first}, PREPHUB Live starts in 1 hour. Tap to join: {join} Reply STOP to opt out."
  },
  {
    id: "liveSms",
    days: 0,
    at: "19:00",
    when: "Event day \xB7 7 PM, once you\u2019re live",
    side: "in",
    ch: "text",
    about: "We\u2019re live, if they\u2019re not in yet",
    subject: "Text",
    body: "Hi {first}, it\u2019s Doug. We\u2019re live right now. Come on in: {join} Reply STOP to opt out."
  },
  {
    id: "liveEmail",
    days: 0,
    at: "19:00",
    when: "Event day \xB7 7 PM, once you\u2019re live",
    side: "in",
    ch: "email",
    about: "We\u2019re live, for people who don\u2019t get texts",
    subject: "We\u2019re live, {first}. Come on in",
    body: "Hi {first},\n\nPREPHUB Live just started. Tap the button and you\u2019re in. You can join from your phone.",
    buttons: [["Join now", "join"]]
  }
];
var PROGRAMS = { FL: "state programs like Florida Hometown Heroes and the Florida bond program, county programs, and lender programs" };
var BOOK = ["Book my call", "book"];

// manager/nurture-tracks.mjs
var H = (t, c, ...k) => {
  const e = document.createElement(t);
  if (c) e.className = c;
  k.flat().forEach((x) => x != null && e.append(x));
  return e;
};
var NAME = { email: "Email", text: "Text", call: "Daisy calls", note: "Note" };
var mail = (k, when, sent, extra = {}) => {
  const [subject, , body] = templates[k];
  return { when, ch: "email", subject, body, sent, ...extra };
};
var text = (k, when) => {
  const s = [...smsSteps, ...taxSmsSteps, ...incomeSmsSteps].find((q) => q[0] === k);
  return { when: when || s[2], ch: "text", subject: "Text", body: "DPA Help Center: " + s[3] + " Reply STOP to opt out.", sent: new RegExp("^prephub_sms_" + k.replace(/^(?:tax|income|job)_/, "") + "$") };
};
var call2 = (when, subject, body) => ({ when, ch: "call", subject, body });
var section = (area, tool, tx = tool === "taxes" ? "tax_" : "") => [
  mail("engaged", "When this is their next step", new RegExp("engaged-start-" + tool)),
  text(tx + "step_7", "7 quiet days"),
  call2("7 quiet days", "Daisy checks in", "She asks what\u2019s holding them up on " + area + " and helps them take the next step."),
  text(tx + "step_14", "14 quiet days"),
  call2("14 quiet days", "Daisy checks in again", "A second try if they still haven\u2019t moved on " + area + "."),
  text(tx + "step_30", "30 quiet days"),
  mail("completed", "When they finish it", /autopilot_completed/)
];
var buttons = (key, main) => [[main], ...taxHelpButton(key) ? [[taxHelpButton(key)]] : []];
var helped = (area, tool, id, two, button) => {
  const [start, t7, c7, t14, c14, t30, done] = section(area, tool), pair = (d) => two.map(([k, who, b]) => mail(id + "-" + k + "-" + d, d + " quiet days", new RegExp(id + "-" + k + "-" + d + "$"), { about: who, buttons: buttons(id + "-" + k + "-" + d, b || button) }));
  return [start, ...pair(3), t7, c7, ...pair(10), t14, c14, ...pair(21), t30, mail(id + "-month", "Every month they stay quiet", new RegExp(id + "-month-"), { buttons: buttons(id + "-month", button) }), done];
};
var income = () => {
  const DTI = "If it\u2019s their income and debts", JOB = "If it\u2019s their work history", list = helped("income and debts", "(dti|job)", "income", [["dti", DTI], ["job", JOB, "Open my work history"]], "Open my calculator");
  return list.flatMap((s, i) => {
    if (i === 0) return [["dti", DTI, "Open my calculator"], ["job", JOB, "Open my work history"]].map(([k, about, b]) => mail("income-" + k + "-start", "When this is their next step", new RegExp("engaged-.+-" + k + "-"), { about, buttons: [["Watch the video"], [b]] }));
    const d = s.ch === "text" && /^\d+/.exec(s.when)?.[0];
    return d ? [["income", DTI], ["job", JOB]].map(([k, about]) => ({ ...text(k + "_step_" + d, s.when), about })) : [s];
  });
};
var taxes = () => [...helped("taxes", "taxes", "taxes", [["copy", "If they filed and need their copy"], ["file", "If they haven\u2019t filed both years"]], "Open my tax page"), mail("taxes-season", "Once a year, in late January", /taxes-season-/, { buttons: buttons("taxes-season", "Open my tax page") }), { when: "The moment they tap Help me file my taxes", ch: "text", subject: "Text", about: "To the client", body: helpText({ first: "{first_name}" }) }, { when: "The moment they tap Help me file my taxes", ch: "text", subject: "Text", about: "To your tax professional", body: partnerText({ name: "Maria Lopez", phone: "3055550100" }) }];
var welcomeEmail = () => renderWelcomeV2({ firstName: "Maria", score: 75, state: "FL", nextStep: "credit", bookUrl: "https://www.dpahelpcenter.com/", unsubscribeUrl: "https://www.dpahelpcenter.com/" }).text.split("\n\n").filter((l) => !/^Unsubscribe/.test(l)).map((l) => l.replace(/: https:\S+$/, " [their booking page]")).join("\n\n");
var first = (k, when) => mail(k, when, new RegExp("autopilot_" + k + "$"), { ...offersCreditCall(k, "credit") ? { body: templates[k][2] + "\n\nIf credit is their next step, it also says:\n" + creditCall[0] } : {}, buttons: [...k === "day-5" ? [["Watch the video"]] : [], startButton(k, "credit"), ...offersCreditCall(k, "credit") ? [[creditCall[1]]] : []] });
var starting = () => [
  { when: "Right after signup", ch: "text", subject: "Text", body: firstText("Maria", 75, "FL", "[their booking page]"), sent: /^prephub_sms_welcome$/ },
  { when: "Right after signup", ch: "email", subject: "Maria, your 75% PREPHUB plan is ready", body: welcomeEmail(), sent: /intake_(welcome|lets_talk)$/, buttons: [["Book your call"]] },
  call2("Right after signup", "Daisy\u2019s welcome call", "She welcomes them, tells them about PREPHUB and offers the link."),
  text("missed"),
  text("login_2", "Day 2, if they haven\u2019t logged in"),
  first("day-2", "Day 2"),
  call2("Day 3", "Daisy calls", "Second try, at a different time of day."),
  text("login_4", "Day 4, if they haven\u2019t logged in"),
  first("day-5", "Day 5"),
  text("login_7", "Day 7, if they haven\u2019t logged in"),
  call2("Day 10", "Daisy calls", "Third try."),
  first("day-14", "Day 14"),
  text("login_14", "Day 14, last login reminder"),
  first("day-21", "Day 21"),
  first("day-30", "Day 30"),
  mail("monthly", "Every month after that", /autopilot_month-email/)
];
var JOURNEY = { ready: "ready", unwatched: "workshop_unwatched_24h", watched: "workshop_watched", start4: "application_start_4d", start10: "application_start_10d", start21: "application_start_21d", day2: "application_open_2d", day5: "application_open_5d", day10: "application_open_10d", day21: "application_open_21d", month: "check_in_", submitted: "application_submitted" };
var letters = () => Object.entries(READY_LETTERS).flatMap(([k, l]) => {
  const w = letterWords(k, { firstName: "Maria", state: "FL" }), sent = new RegExp((k === "ready" ? "intake_dpa_welcome$|" : "") + "dpa_journey_" + JOURNEY[k]), when = l.label + " \xB7 " + l.when;
  return [
    { when, ch: "email", subject: w.subject, body: [w.greeting, ...w.paragraphs, "Doug Thompson\nDPA Help Center"].join("\n\n"), sent, one: true, buttons: w.buttons.map((b) => [b]) },
    ...l.text ? [{ when: ["ready", "submitted"].includes(k) ? when : l.label + " \xB7 a day after that email", ch: "text", subject: "Text", body: renderCompactDpaReadinessSms(k, { firstName: "Maria", bookUrl: "[their booking page]" }), sent, one: true }] : []
  ];
});
var TRACKS = [
  { id: "start", name: "Getting started", who: "New people, until they log in", people: (x) => !x.D && !x.lg, steps: () => starting() },
  { id: "credit", name: "Credit", who: "Logged in, and credit is what they need to work on", people: (x) => x.C && !x.D && x.lg, credit: true },
  { id: "taxes", name: "Taxes", who: "Missing one or both tax returns", people: (x) => x.T && !x.D, steps: () => taxes() },
  { id: "income", name: "Income", who: "Income, debts and job history", people: (x) => (x.I || x.J) && !x.D, steps: () => income() },
  { id: "ready", name: "DPA ready", who: "100% ready, until they apply", people: (x) => x.D, steps: () => letters() },
  { id: "event", name: "PREPHUB Live", who: "Everyone, every month, until they buy", people: () => true, event: true }
];
var next = Object.keys(TOPICS).filter((d) => Date.parse(d + "T23:59:00-05:00") > Date.now()).sort();
var long = (d) => d ? (/* @__PURE__ */ new Date(d + "T12:00:00")).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" }) : "the last Tuesday of the month";
var SAMPLE = { chosen_plan: "Credit Review + Plan", check_back_date: "January 30", readiness_score: "75", first: "Maria", first_name: "Maria", date: long(next[0]), next: long(next[1]), topic: TOPICS[next[0]] || "this month\u2019s topic", join: "[their link]", programs: PROGRAMS.FL, prephub_link: "[their link]", tax_link: "[their tax page]", tax_help_link: "[one tap for help]", income_link: "[their calculator link]", job_link: "[their work history link]", application_link: "[their link]", score: "75", section: "their next step", step_next: "your credit", next_step: "your credit", standing: "Your readiness score is 75%.", score_line: "your readiness score is 75%", step_link: "[their link]" };
var fill = (v) => String(v || "").replace(/\{\{?([a-z_]+)\}?\}/g, (m, k) => m.startsWith("{{") && SAMPLE["step_" + k] || (SAMPLE[k] ?? m));
var month = Date.now() - 30 * 864e5;
function nurture({ people, client, redraw }) {
  const openTracks = /* @__PURE__ */ new Set();
  let lane = "out", credit = null, asked = false, ev = null, evAt = 0;
  const L = () => people().filter((x) => !x.arc), sent = (s) => s.sent ? L().concat(people().filter((x) => x.arc)).reduce((n, x) => n + x.m.filter((q) => q.out && +q.t > month && s.sent.test(q.key) && (!s.one || q.ch === "email" === (s.ch === "email"))).length, 0) : null;
  const load = async () => {
    asked = true;
    const { data, error } = await client.from("prephub_credit_journey_templates").select("*").order("position");
    credit = error ? [] : data;
    redraw();
  };
  const loadEvent = async () => {
    evAt = Date.now();
    const { data, error } = await client.rpc("manager_event_track");
    if (!error) {
      ev = data;
      redraw();
    }
  };
  const said = (s) => ({ ...s, subject: ev?.edits?.[s.id]?.subject || s.subject, body: ev?.edits?.[s.id]?.body || s.body, edited: !!ev?.edits?.[s.id] });
  const editor = (s, words) => {
    const box = H("form", "nt-e"), sub = s.ch === "email" ? H("input") : null, body = H("textarea"), msg = H("p", "nt-s"), save = H("button", "", "Save"), stop = H("button", "n", "Cancel"), orig = s.edited ? H("button", "n", "Use the original") : null;
    if (sub) {
      sub.value = s.subject;
      sub.maxLength = 150;
      sub.setAttribute("aria-label", "Subject");
    }
    body.value = s.body;
    body.rows = s.ch === "text" ? 5 : 12;
    body.maxLength = 2500;
    body.setAttribute("aria-label", "Message");
    msg.setAttribute("role", "status");
    msg.textContent = "Leave {first}, {date} and {topic} as they are. They fill in for each person.";
    const send = async (b) => {
      [save, orig].forEach((q) => {
        if (q) q.disabled = true;
      });
      const { error } = await client.rpc("manager_event_track_edit", { p_step: s.id, p_subject: sub?.value || null, p_body: b });
      if (error) {
        msg.textContent = error.message;
        [save, orig].forEach((q) => {
          if (q) q.disabled = false;
        });
      } else {
        shut();
        await loadEvent();
      }
    };
    const shut = () => {
      box.remove();
      words.hidden = false;
    };
    stop.type = "button";
    stop.onclick = shut;
    if (orig) {
      orig.type = "button";
      orig.onclick = () => send(null);
    }
    box.onsubmit = (e) => {
      e.preventDefault();
      void send(body.value);
    };
    box.append(...[sub, body, msg, H("div", "nt-b2", save, stop, orig)].filter(Boolean));
    words.hidden = true;
    words.after(box);
    body.focus();
  };
  const creditSteps = () => (credit || []).filter((q) => q.channel !== "note" && rows[q.row_code] && q.state_variant !== "GA").map((q) => ({ path: q.row_code, when: q.day_label === "Any day" ? q.label : q.day_label.replace("Day 0 +3h", "3 hours after").replace("Later/Monthly", "Every month"), title: q.label, ch: q.channel, ...q.id === "a-day-3-text" ? { about: "Only when you have a credit partner" } : {}, subject: q.subject || (q.channel === "call" ? "Daisy calls" : "Text"), body: String(q.body || "").replace(/\*\*/g, "").replace(/\nQuestions\?/, () => q.channel === "text" && q.buttons?.[0] ? (/call_url/.test(q.buttons[0].url) ? "\n[their booking page]" : "\n[their link]") + "\n\nQuestions?" : "\nQuestions?"), ...q.channel === "email" ? { buttons: (q.buttons || []).map((z) => [z.label]) } : {}, sent: q.day_label && q.row_code ? new RegExp("prephub_credit_" + q.id + "$", "i") : null }));
  const stepsOf = (t) => t.credit ? creditSteps() : t.event ? EVENT.filter((s) => !s.once) : t.steps();
  const count = (s, ch) => s.filter((q) => q.ch === ch).length;
  const shown = /* @__PURE__ */ new Set();
  let where = "";
  const node = (raw) => {
    const event = "side" in raw, s = event ? said(raw) : raw, n = event ? ev ? ev.sent[s.id] || 0 : null : sent(s), id = where + (s.id || s.when + s.subject), b = H("button", "nt-t"), words = H("div", "nt-w", s.ch === "text" ? spaceText(fill(s.body)).replace(/(\[[^\]]*link\])/g, "\n$1").replace(/\n\n(\[)/g, "\n$1") : fill(s.body)), box = H("div", "nt-n", b, words);
    b.type = "button";
    const show = (on) => {
      words.hidden = !on;
      b.setAttribute("aria-expanded", on);
      shown[on ? "add" : "delete"](id);
    };
    show(shown.has(id));
    if (s.call) words.append("\n\n" + s.call);
    if (s.buttons) words.append(H("div", "nt-b", [...s.call ? [BOOK] : [], ...s.buttons].map(([t]) => H("span", "", t))));
    if (event && s.ch !== "call") {
      const e = H("button", "nt-x", "Edit the words");
      e.type = "button";
      e.onclick = () => editor(s, words);
      words.append(e);
    }
    b.append(H("span", "nt-c", NAME[s.ch] + (s.about ? " \xB7 " + s.about : "")), H("strong", "", s.ch === "text" && s.about ? s.about : s.ch === "text" ? s.title || "Text message" : fill(s.subject)), H("em", "", (n == null ? "Tap to read" : n ? n + (s.ch === "call" ? " called" : " sent") + " in the last 30 days" : "None " + (s.ch === "call" ? "called" : "sent") + " in the last 30 days") + (s.edited ? " \xB7 edited" : "")));
    b.onclick = () => show(words.hidden && !box.querySelector(".nt-e"));
    return box;
  };
  const arrow = () => H("div", "nt-a", "\u2193");
  const flow = (steps, live) => {
    const out = [];
    let last = null;
    steps.forEach((s) => {
      if (s.when !== last) {
        if (last !== null) out.push(arrow());
        out.push(H("div", "nt-d", s.when));
        last = s.when;
      }
      out.push(node(s));
    });
    return H("div", "nt-one", out);
  };
  const tabs = () => {
    const box = H("div", "nt-g nt-h"), pick = (k) => {
      lane = k;
      box.closest(".nt-ev").dataset.lane = k;
      [...box.children].forEach((b) => b.setAttribute("aria-pressed", b.dataset.k === k));
    };
    [["out", "Not signed up yet"], ["in", "Signed up"]].forEach(([k, t]) => {
      const b = H("button", "", t);
      b.type = "button";
      b.dataset.k = k;
      b.setAttribute("aria-pressed", k === lane);
      b.onclick = () => pick(k);
      box.append(b);
    });
    return box;
  };
  const eventFlow = () => {
    const STEPS = EVENT.filter((s) => !s.once || s.once === ev?.event), days = [...new Set(STEPS.filter((s) => !s.once).map((s) => s.when))], once = STEPS.filter((s) => s.once), out = once.length ? [H("div", "nt-d", once[0].when), H("div", "nt-one", once.map((s) => node(s))), arrow()] : [];
    let split = false;
    days.forEach((d, i) => {
      const S = STEPS.filter((s) => s.when === d), side = (k) => H("div", "nt-" + k, S.filter((s) => s.side === k).length ? S.filter((s) => s.side === k).map((s) => node(s)) : H("p", "nt-q", "Nothing here"));
      if (i) out.push(arrow());
      if (!split && /^(in|out)$/.test(S[0].side)) {
        split = true;
        out.push(tabs());
      }
      out.push(H("div", "nt-d", d), !/^(in|out)$/.test(S[0].side) ? H("div", "nt-one", S.map((s) => node(s))) : H("div", "nt-g", side("out"), side("in")));
    });
    const w = H("div", "nt-ev", H("p", "nt-s", "When someone signs up, they move to the Signed up side."), out, arrow(), H("div", "nt-k", H("strong", "", "PREPHUB Live \xB7 7 PM Eastern"), H("span", "", "Wins, motivation, teaching, questions")), arrow(), H("div", "nt-k nt-l", H("strong", "", "Back to the top next month"), H("span", "", "They stay on this track until they buy.")));
    w.dataset.lane = lane;
    return w;
  };
  const board = () => {
    if (!ev) return [];
    const row2 = (...k) => H("div", "nt-r", ...k), ph = (p) => {
      const d = String(p || "").replace(/\D/g, "").slice(-10), a = H("a", "", d.length === 10 ? "(" + d.slice(0, 3) + ") " + d.slice(3, 6) + "-" + d.slice(6) : "No phone");
      if (d.length === 10) a.href = "tel:+1" + d;
      return a;
    };
    const list = (id, name, note, rows2, empty) => {
      const d = H("details", "nt-p", H("summary", "", H("strong", "", name + " "), H("span", "", note)), rows2.length ? H("div", "nt-rows", rows2) : H("p", "nt-s", empty));
      d.open = shown.has(id);
      d.ontoggle = () => shown[d.open ? "add" : "delete"](id);
      return d;
    };
    return [list("signed", "Signed up for " + long(ev.event), ev.signed.length + (ev.signed.length === 1 ? " person" : " people"), ev.signed.map((p) => row2(H("strong", "", p.n), ph(p.ph), H("span", "", p.q ? "Asks: " + p.q : "No question yet"))), "Nobody yet.")];
  };
  const inside = (t) => {
    where = t.id;
    if (t.event) return [...board(), eventFlow()];
    if (t.id === "ready") return [...[["These come from you.", "Every email is a plain letter with your name and photo. Texts say it\u2019s you."], ["When they answer, you take over.", "A text or email back stops everything, and their reply goes straight to your phone."], ["Call on your calendar? It stays quiet.", "Nothing goes out until after the call. Then the count starts over."]].map(([h, w]) => H("div", "nt-k", H("strong", "", h), H("span", "", w))), arrow(), flow(t.steps())];
    if (!t.credit) return [.../^(taxes|income)$/.test(t.id) ? [H("div", "nt-k", H("strong", "", "Working on it? We leave them alone."), H("span", "", "Opening PREPHUB, finishing a step, or texting or calling us back starts the count over.")), H("div", "nt-k", H("strong", "", "640+ credit and $70K+ income? They get your calendar."), H("span", "", "Every email here adds \u201C" + strongCall[0] + "\u201D with a Book my call button.")), arrow()] : [], flow(t.steps())];
    if (!credit) return [H("p", "nt-s", "Loading\u2026")];
    const all = creditSteps();
    const note = (t2, w) => H("div", "nt-k", H("strong", "", t2), H("span", "", w));
    return [
      note("Nobody gets all of these.", "Each person only gets the set that fits where they are. Someone who goes quiet gets about 5 emails and 3 texts in their first month, and never more than 3 in a week."),
      note("Working on it, or call booked? We leave them alone.", "Opening PREPHUB, finishing a step, answering us, or booking a call with the credit team starts the count over. Once they are a credit repair client, it stops."),
      ...Object.entries(rows).map(([k, name]) => {
        const q = all.filter((z) => z.path === k);
        if (!q.length) return null;
        const d = H("details", "nt-p", H("summary", "", H("strong", "", name), H("span", "", q.length + (q.length === 1 ? " step" : " steps"))), flow(q));
        d.open = shown.has("path" + k);
        d.ontoggle = () => shown[d.open ? "add" : "delete"]("path" + k);
        return d;
      }).filter(Boolean)
    ];
  };
  const row = (t) => {
    const s = stepsOf(t), on = openTracks.has(t.id), n = L().filter(t.people).length, b = H("button", "nt-row"), body = H("div", "nt-in2"), box = H("div", "card nt-track" + (on ? " open" : ""), b, body);
    b.type = "button";
    b.setAttribute("aria-expanded", on);
    const num = (c, w) => H("span", "", H("b", "", t.credit && !credit ? "\u2013" : count(s, c)), " " + w), tag = t.event && ev ? ev.signed.length + " signed up" + (ev.on ? "" : " \xB7 sending is off") : t.thin ? "Only a few steps" : "";
    b.append(H("div", "nt-name", H("strong", "", t.name), H("span", "", t.who)), H("div", "nt-m", num("email", "emails"), num("text", "texts"), num("call", "calls")), H("div", "nt-f", H("span", "", n + (n === 1 ? " person" : " people")), tag ? H("i", "", tag) : null), H("span", "nt-v", "\u2304"));
    if (on) body.append(...inside(t));
    b.onclick = () => {
      openTracks[on ? "delete" : "add"](t.id);
      redraw();
    };
    return box;
  };
  return { close: () => openTracks.clear(), page() {
    if (!asked) void load();
    if (Date.now() - evAt > 6e4) void loadEvent();
    return [H("div", "card nt-top", H("h2", "cv-wm", "NURTURE ", H("span", "", "TRACKS")), H("p", "nt-s", "Tap a track to open it. Tap a step to read the words.")), ...TRACKS.map(row)];
  } };
}

// ../../../tmp/entry.mjs
async function preview(css) {
  const c = window.supabaseClient ?? supabaseClient, get = async (t, s, f = (q) => q) => {
    let o2 = [], n = 0;
    for (; ; ) {
      const { data, error } = await f(c.from(t).select(s)).range(n, n + 999);
      if (error) throw error;
      o2 = o2.concat(data);
      if (data.length < 1e3) return o2;
      n += 1e3;
    }
  };
  const [l, o, m] = await Promise.all([get("prephub_leads", "id,email,first_name,focus_areas,nurture_track,current_readiness_score,claimed_at,assessment"), get("lead_operations", "lead_id,archived_at,deleted_at"), get("lead_communications", "lead_id,channel,direction,occurred_at,template_key", (q) => q.eq("direction", "outbound"))]);
  const op = Object.fromEntries(o.map((q) => [q.lead_id, q])), cm = {};
  m.forEach((q) => (cm[q.lead_id] ||= []).push({ key: q.template_key || "", out: true, t: new Date(q.occurred_at) }));
  const P = l.filter((q) => !/drtglobal/i.test(q.email || "") && !q.assessment?.test_cohort && q.assessment?.is_test !== true && !op[q.id]?.deleted_at).map((q) => {
    const f = q.focus_areas || [];
    return { arc: !!op[q.id]?.archived_at, D: q.nurture_track === "dpa", C: f.includes("credit"), I: f.includes("dti"), J: f.some((z) => /^(job|employment)/.test(z)), T: f.some((z) => /^tax/.test(z)), lg: q.claimed_at, m: cm[q.id] || [] };
  });
  document.getElementById("ntPrev")?.remove();
  document.getElementById("ntCss")?.remove();
  const st = document.createElement("style");
  st.id = "ntCss";
  st.textContent = css;
  document.head.append(st);
  document.querySelectorAll(".view.active,.nav-btn.active").forEach((q) => q.classList.remove("active"));
  const v = document.createElement("section");
  v.id = "ntPrev";
  v.className = "view mbv active";
  const box = document.createElement("div");
  box.className = "mbx";
  v.append(box);
  document.querySelector(".content").append(v);
  document.querySelector("#topTitle").textContent = "Nurture tracks";
  document.querySelector("#topSub").textContent = "Preview. Not live yet.";
  document.querySelectorAll(".nav-btn").forEach((b) => b.addEventListener("click", () => v.remove(), { once: true }));
  let N2;
  const draw = () => box.replaceChildren(...N2.page());
  const reg = await c.from("webinar_registrations").select("first_name,phone,tracking,created_at").eq("source", "prephub-live").eq("session_at", "2026-12-30T00:00:00+00:00");
  const creditRows = async () => {
    const { data, error } = await c.from("prephub_credit_journey_templates").select("*").order("position");
    if (error) return { data, error };
    const m2 = new Map(data.map((q) => [q.id, q]));
    rowsOut.forEach((q, i) => m2.set(q.id, { position: 900 + i, state_variant: null, ...m2.get(q.id) || {}, ...q }));
    return { data: [...m2.values()].map((q) => ({ ...q, body: String(q.body || "").replace("Just reply \u2014 we answer fast", "Just reply. We answer fast") })).sort((x, y) => x.position - y.position), error: null };
  };
  const client = { from: (...k) => k[0] === "prephub_credit_journey_templates" ? { select: () => ({ order: creditRows }) } : c.from(...k), rpc: async (n, k) => n === "manager_event_track" ? { data: { event: "2026-12-29", on: false, signed: (reg.data || []).map((r) => ({ n: r.first_name, ph: r.phone, q: r.tracking?.question })), wins: [], sent: {}, edits: {} } } : { error: { message: "This is a preview. Editing works once it is live." } } };
  N2 = nurture({ people: () => P, client, redraw: draw });
  draw();
  window.ntDraw = draw;
  return P.length;
}
export {
  preview
};
