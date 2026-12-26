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

// manager/nurture-templates.mjs?v=12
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
    if (/^https?:\S+$/.test(block) && parts.length && !/https?:/.test(parts.at(-1))) {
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

// manager/prephub-sms-plan.mjs?v=3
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
var byKey = new Map([...smsSteps, ...taxSmsSteps].map((step) => [step[0], step[3]]));

// manager/credit-journey-model.mjs
var rows = {
  All: "Welcome",
  N: "Never logged in",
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

// manager/dpa-readiness-templates.mjs
var editorialSubline = "You\u2019re closer than you think. Here\u2019s your next step.";
var DPA_READINESS_STAGES = Object.freeze({
  ready: { label: "100% reached", preheader: editorialSubline },
  watched: { label: "Workshop watched", preheader: "Open your personal application to get started." },
  unwatched: { label: "Workshop not watched", preheader: "Get my assistance and watch Reel 03." },
  day2: { label: "Application reminder \xB7 Day 2", preheader: "Pick up your application where you left off." },
  day5: { label: "Application reminder \xB7 Day 5", preheader: "Return to your application and watch Reel 03." },
  submitted: { label: "Application submitted", preheader: "Doug will reach out about next steps." }
});
var gsmBasic = new Set(Array.from(`@\xA3$\xA5\xE8\xE9\xF9\xEC\xF2\xC7
\xD8\xF8\r\xC5\xE5\u0394_\u03A6\u0393\u039B\u03A9\u03A0\u03A8\u03A3\u0398\u039E\xC6\xE6\xDF\xC9 !"#\xA4%&'()*+,-./0123456789:;<=>?\xA1ABCDEFGHIJKLMNOPQRSTUVWXYZ\xC4\xD6\xD1\xDC\xA7\xBFabcdefghijklmnopqrstuvwxyz\xE4\xF6\xF1\xFC\xE0`));
var gsmExtended = new Set(Array.from("^{}\\[~]|\u20AC\f"));

// manager/event-track.mjs?v=4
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
  }
];
var PROGRAMS = { FL: "state programs like Florida Hometown Heroes and the Florida bond program, county programs, and lender programs" };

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
  const s = [...smsSteps, ...taxSmsSteps].find((q) => q[0] === k);
  return { when: when || s[2], ch: "text", subject: "Text", body: "DPA Help Center: " + s[3] + " Reply STOP to opt out.", sent: new RegExp("^prephub_sms_" + k.replace("tax_", "") + "$") };
};
var call = (when, subject, body) => ({ when, ch: "call", subject, body });
var section = (area, tool, tx = tool === "taxes" ? "tax_" : "") => [
  mail("engaged", "When this is their next step", new RegExp("engaged-start-" + tool)),
  text(tx + "step_7", "7 quiet days"),
  call("7 quiet days", "Daisy checks in", "She asks what\u2019s holding them up on " + area + " and helps them take the next step."),
  text(tx + "step_14", "14 quiet days"),
  call("14 quiet days", "Daisy checks in again", "A second try if they still haven\u2019t moved on " + area + "."),
  text(tx + "step_30", "30 quiet days"),
  mail("completed", "When they finish it", /autopilot_completed/)
];
var buttons = (key, main) => [[main], ...taxHelpButton(key) ? [[taxHelpButton(key)]] : []];
var helped = (area, tool, id, two, button) => {
  const [start, t7, c7, t14, c14, t30, done] = section(area, tool), pair = (d) => two.map(([k, who, b]) => mail(id + "-" + k + "-" + d, d + " quiet days", new RegExp(id + "-" + k + "-" + d + "$"), { about: who, buttons: buttons(id + "-" + k + "-" + d, b || button) }));
  return [start, ...pair(3), t7, c7, ...pair(10), t14, c14, ...pair(21), t30, mail(id + "-month", "Every month they stay quiet", new RegExp(id + "-month-"), { buttons: buttons(id + "-month", button) }), done];
};
var income = () => helped("income and debts", "(dti|job)", "income", [["dti", "If it\u2019s their income and debts"], ["job", "If it\u2019s their work history", "Open my work history"]], "Open my calculator");
var taxes = () => [...helped("taxes", "taxes", "taxes", [["copy", "If they filed and need their copy"], ["file", "If they haven\u2019t filed both years"]], "Open my tax page"), mail("taxes-season", "Once a year, in late January", /taxes-season-/, { buttons: buttons("taxes-season", "Open my tax page") }), { when: "The moment they tap Help me file my taxes", ch: "text", subject: "Text", about: "To the client", body: helpText({ first: "{first_name}" }) }, { when: "The moment they tap Help me file my taxes", ch: "text", subject: "Text", about: "To your tax professional", body: partnerText({ name: "Maria Lopez", phone: "3055550100" }) }];
var welcomeEmail = () => renderWelcomeV2({ firstName: "Maria", score: 75, state: "FL", nextStep: "credit", bookUrl: "https://www.dpahelpcenter.com/", unsubscribeUrl: "https://www.dpahelpcenter.com/" }).text.split("\n\n").filter((l) => !/^Unsubscribe/.test(l)).map((l) => l.replace(/: https:\S+$/, " [their booking page]")).join("\n\n");
var first = (k, when) => mail(k, when, new RegExp("autopilot_" + k + "$"), { buttons: [...k === "day-5" ? [["Watch the video"]] : [], startButton(k, "credit")] });
var starting = () => [
  { when: "Right after signup", ch: "text", subject: "Text", body: firstText("Maria", 75, "FL", "[their booking page]"), sent: /^prephub_sms_welcome$/ },
  { when: "Right after signup", ch: "email", subject: "Maria, your 75% PREPHUB plan is ready", body: welcomeEmail(), sent: /intake_(welcome|lets_talk)$/, buttons: [["Book your call"]] },
  call("Right after signup", "Daisy\u2019s welcome call", "She welcomes them, tells them about PREPHUB and offers the link."),
  text("missed"),
  text("login_2", "Day 2, if they haven\u2019t logged in"),
  first("day-2", "Day 2"),
  call("Day 3", "Daisy calls", "Second try, at a different time of day."),
  text("login_4", "Day 4, if they haven\u2019t logged in"),
  first("day-5", "Day 5"),
  text("login_7", "Day 7, if they haven\u2019t logged in"),
  call("Day 10", "Daisy calls", "Third try."),
  first("day-14", "Day 14"),
  text("login_14", "Day 14, last login reminder"),
  first("day-21", "Day 21"),
  first("day-30", "Day 30"),
  mail("monthly", "Every month after that", /autopilot_month-email/)
];
var TRACKS = [
  { id: "start", name: "Getting started", who: "New people, until they log in", people: (x) => !x.D && !x.lg, steps: () => starting() },
  { id: "credit", name: "Credit", who: "Credit is what they need to work on", people: (x) => x.C && !x.D, credit: true },
  { id: "taxes", name: "Taxes", who: "Missing one or both tax returns", people: (x) => x.T && !x.D, steps: () => taxes() },
  { id: "income", name: "Income", who: "Income, debts and job history", people: (x) => (x.I || x.J) && !x.D, steps: () => income() },
  { id: "ready", name: "DPA ready", who: "100% ready, until they apply", people: (x) => x.D, steps: () => [text("dpa_start", "When they reach 100%"), ...[["ready", "When they reach 100%"], ["unwatched", "24 hours, workshop not watched"], ["watched", "After they watch the workshop"], ["day2", "Day 2 of an open application"], ["day5", "Day 5 of an open application"], ["submitted", "When they submit"]].map(([k, when]) => ({ when, ch: "email", subject: DPA_READINESS_STAGES[k].label, body: DPA_READINESS_STAGES[k].preheader + "\n\nThe full email is built for each person, with their own links.", sent: new RegExp("dpa_journey_" + { ready: "ready", unwatched: "workshop_unwatched_24h", watched: "workshop_watched", day2: "application_open_2d", day5: "application_open_5d", submitted: "application_submitted" }[k]) })), text("dpa_resume", "Day 3 of an unfinished application")] },
  { id: "event", name: "PREPHUB Live", who: "Everyone, every month, until they buy", people: () => true, event: true }
];
var next = Object.keys(TOPICS).filter((d) => Date.parse(d + "T23:59:00-05:00") > Date.now()).sort();
var long = (d) => d ? (/* @__PURE__ */ new Date(d + "T12:00:00")).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" }) : "the last Tuesday of the month";
var SAMPLE = { first: "Maria", first_name: "Maria", date: long(next[0]), next: long(next[1]), topic: TOPICS[next[0]] || "this month\u2019s topic", join: "[their link]", programs: PROGRAMS.FL, prephub_link: "[their link]", tax_link: "[their tax page]", tax_help_link: "[one tap for help]", application_link: "[their link]", score: "75", section: "their next step", next: "your credit", next_step: "your credit", standing: "Your readiness score is 75%.", score_line: "your readiness score is 75%", step_link: "[their link]" };
var fill = (v) => String(v || "").replace(/\{\{?([a-z_]+)\}?\}/g, (m, k) => SAMPLE[k] ?? m);
var month = Date.now() - 30 * 864e5;
function nurture({ people, client, redraw }) {
  const openTracks = /* @__PURE__ */ new Set();
  let lane = "out", credit = null, asked = false, ev = null, evAt = 0;
  const L = () => people().filter((x) => !x.arc), sent = (s) => s.sent ? L().concat(people().filter((x) => x.arc)).reduce((n, x) => n + x.m.filter((q) => q.out && +q.t > month && s.sent.test(q.key)).length, 0) : null;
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
  const creditSteps = () => (credit || []).filter((q) => q.channel !== "note" && q.state_variant !== "GA").map((q) => ({ path: q.row_code, when: q.day_label === "Any day" ? q.label : q.day_label.replace("Day 0 +3h", "3 hours after").replace("Later/Monthly", "Every month"), title: q.label, ch: q.channel, subject: q.subject || (q.channel === "call" ? "Daisy calls" : "Text"), body: q.body, sent: q.day_label && q.row_code ? new RegExp("prephub_credit_" + q.id + "$", "i") : null }));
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
    if (s.buttons) words.append(H("div", "nt-b", s.buttons.map(([t]) => H("span", "", t))));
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
    if (!t.credit) return [.../^(taxes|income)$/.test(t.id) ? [H("div", "nt-k", H("strong", "", "Working on it? We leave them alone."), H("span", "", "Opening PREPHUB, finishing a step, or texting or calling us back starts the count over.")), arrow()] : [], flow(t.steps())];
    if (!credit) return [H("p", "nt-s", "Loading\u2026")];
    const all = creditSteps();
    return Object.entries(rows).map(([k, name]) => {
      const q = all.filter((z) => z.path === k);
      if (!q.length) return null;
      const d = H("details", "nt-p", H("summary", "", H("strong", "", name), H("span", "", q.length + (q.length === 1 ? " step" : " steps"))), flow(q));
      d.open = shown.has("path" + k);
      d.ontoggle = () => shown[d.open ? "add" : "delete"]("path" + k);
      return d;
    }).filter(Boolean);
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
  const client = { from: (...k) => c.from(...k), rpc: async (n, k) => n === "manager_event_track" ? { data: { event: "2026-12-29", on: false, signed: (reg.data || []).map((r) => ({ n: r.first_name, ph: r.phone, q: r.tracking?.question })), wins: [], sent: {}, edits: {} } } : { error: { message: "This is a preview. Editing works once it is live." } } };
  N2 = nurture({ people: () => P, client, redraw: draw });
  draw();
  window.ntDraw = draw;
  return P.length;
}
export {
  preview
};
