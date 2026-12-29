import {dpaStateOffer,dpaOfferSummary,resolveDpaOfferState} from "./dpa-state-offer.mjs";
import { nextWords, nextPage, scoreLine } from "./next-step.mjs";
import { renderDpaEmail, dpaEmailButton } from "./dpa-email-brand.mjs";
export const INSTAGRAM = "https://www.instagram.com/douglasrthompson/";
const highlight = id => "https://www.instagram.com/stories/highlights/" + id + "/";
const PREPHUB = highlight("17928578454446765");
const FL = highlight("18122212864960887");
const TESTIMONIES = highlight("18056056084730321");
export const FIRST_TIME_HOMEBUYER_WEBINAR = "https://www.dpahelpcenter.com/webinar/0016b202-fa65-4d48-ba26-7dbbc2344bde";
const APPLICATION_URL = "https://www.dpahelpcenter.com/application/";

// Preserve any URLs in saved copy while normalizing the brand in the surrounding text.
export function brandPrepHub(value) {
  return String(value ?? "").replace(/https?:\/\/[^\s<]+|\bprep[ -]?hub\b/gi,
    match => /^https?:/i.test(match) ? match : "PREPHUB");
}
export const REEL_01_URL = "https://www.instagram.com/reel/Dgbp_4iRogS/";
export const REEL_01_LABEL = "01 · Learn about down payment assistance";
const reel01Intro = "Haven’t watched my first video yet?";
const reel01Disclosure = "For those who qualify, program rules apply.";
export const reel01EmailHtml = `<p>${reel01Intro} <a href="${REEL_01_URL}">Watch it here.</a><br><small>${reel01Disclosure}</small></p>`;
export const reel01EmailText = `${reel01Intro} Watch it here: ${REEL_01_URL}\n${reel01Disclosure}`;
const documentList = "photo ID, last 30 days of pay stubs, last 2 years of W-2s, last 2 years of tax returns, and last 2 months of bank statements";
const PREPHUB_REEL = "https://www.instagram.com/reel/DgbuMNQxFR2/";
const DPA_REEL = "https://www.instagram.com/reel/Dgb3AwNxzg7/";
const SECTION_NAMES = new Map([
  ["credit","Credit"],["dti","Income & Debts"],["job","Work History"],["taxes","Taxes"],
  ["documents","My Documents"],["savings","Savings & Fees"]
]);

export function nurtureLeadContext(lead) {
  return {
    first:lead.first_name?.trim(), state:resolveDpaOfferState(lead),
    score:lead.current_readiness_score,
    section:SECTION_NAMES.get(lead.next_section)||"your PREPHUB checklist",
    sectionKey:lead.next_section
  };
}

const TRUST = highlight("18022468886254249");
const BUYER_WIN_22K = ["How one first-time buyer received down payment assistance", "https://www.instagram.com/reel/DCguL8lxQ-a/"];
const BUYER_WIN_40K = ["How one buyer used down payment assistance", "https://www.instagram.com/reel/DBkxbygODR2/"];
const BUYER_STORIES = ["Watch stories from first-time buyers", TESTIMONIES];
const testimonials = {
  "day-14": BUYER_WIN_22K,
  "almost-ready": BUYER_WIN_40K,
  "dpa-welcome": BUYER_WIN_22K,
  "webinar-live-1d": BUYER_STORIES,
  monthly: BUYER_WIN_40K
};


export const templates = {
  "manychat-welcome": ["Welcome to the DPA Help Center", "Here are your next steps after our Instagram conversation.", "I’m Douglas Thompson. Thanks for connecting with me on Instagram. If you’re at 100%, use the button below to open your application. If you’re not there yet, PREPHUB prepares you to be matched to a program."],
  welcome: ["Welcome to PREPHUB", "Watch my two-minute video and see where to start.", "I’m Douglas Thompson. PREPHUB prepares you to be matched to a program that works for you. I made a short video to show you how. Watch it, then log in and find your first step. If you’re new to down payment / closing costs assistance, my Instagram highlights are a good place to learn what to look for."],
  "day-2": ["Here’s your next step: {{next}}", "It’s waiting for you in PREPHUB.", "{{standing}} Your next step is {{next}}.\n\nPREPHUB shows you what to do first, so you’re prepared to be matched to a program that works for you.\n\nTap the button and you’re in. No password needed."],
  "day-5": ["You don’t need any paperwork today", "Two minutes to see how this works.", "I made a two-minute video that shows you how PREPHUB prepares you to be matched to a program, and where to start.\n\nYou don’t need any paperwork today. Just watch it, open your plan and see what’s next.\n\nMost people are closer than they think."],
  "day-14": ["$50 million, gone in about six months", "Get matched before the next round.", "The last round of Florida Hometown Heroes had $50 million for down payment / closing costs. It was gone in about six months.\n\nThe money goes to the people who are prepared to be matched. Everybody else waits for the next round.\n\nSo now is the time to get prepared. Your next step is {{next}}. Open your plan and get it moving this week."],
  "day-21": ["Got a pay stub handy?", "One picture, and one thing is off your list.", "Here’s an easy one. Take a picture of your newest pay stub and add it to PREPHUB.\n\nLenders will ask for it, so that’s one thing already done. If you’re 1099, use your last tax return.\n\nThe rest can wait. Just start with one."],
  "day-30": ["Still want to buy a home?", "Your plan is saved. Pick up where you left off.", "It’s been about a month, so I wanted to check on you.\n\nYour match plan is still saved, and your next step is {{next}}. If you’re still thinking about buying, tap the button and pick up where you left off.\n\nIf now isn’t the time, that’s okay. It’ll be here when you’re ready. Want to talk it through? Call 1-833-302-8953."],
  monthly: ["How’s your homebuying plan coming along?", "Take a fresh look at your next step in PREPHUB.", "A lot can change in a month. If your income, savings, or timeline changed, take a look at your plan and update anything that’s new. I’ve included a short video to help you get back into it."],
  "welcome-back": ["Your PREPHUB plan is still here", "Watch a quick refresher and pick up where you left off.", "I wanted to check in and leave you with something useful. My short video shows how to get back into PREPHUB. Your plan is ready for you whenever you have time to pick it up."],
  engaged: ["Here’s your next step in PREPHUB", "Use the tools in your next section to keep moving.", "You’re {{score}}% prepared to be matched to a program. Open {{section}} and work on the first item that’s still waiting. Watch the video if you’d like me to walk you through it."],
  // Income track. "dti" is income and debts, "job" is work history. Sent only while that is still their next step.
  "income-dti-start": ["Next up: your income and debts", "This is how you find out what you can afford.", "Your next step in PREPHUB is your income and debts.\n\nIt’s one of the first things a lender will ask about, and it tells you how much house fits your budget.\n\nOpen your calculator and put in what you make before taxes and what you pay on your debts each month. An estimate is fine. If you’re 1099, use your profit after write-offs.\n\nBuying with somebody? Add their income too. Two incomes can change your numbers fast."],
  "income-job-start": ["Next up: your work history", "Start with the job you have today.", "Your next step in PREPHUB is your work history.\n\nLenders usually want to see two years of it. That can be one job, a few jobs, or your own business.\n\nStart with the job you have today and the month you started. Then add the one before it. If you’re 1099, pick “1099 / Self-Employed.”\n\nIt takes a few minutes, and you only have to do it once."],
  "income-dti-3": ["Let’s look at your income and debts", "The calculator in PREPHUB does the math for you.", "A lender looks at two things together: what you make each month before taxes, and what you already pay on your debts each month.\n\nThere’s a calculator in PREPHUB that does the math for you. Put in your income and your monthly payments: car, credit cards, student loans. Use the minimum payment for each card. An estimate is fine to start.\n\nIf you’re 1099 or work for yourself, pick “1099 / Self-Employed” and use your profit for the year, after your business write-offs. That’s closer to what a lender looks at than the total you were paid.\n\nYou’ll see your debt-to-income number right away, so you’ll know how close you are to being matched."],
  "income-dti-10": ["One payment can make a difference", "Less going out each month leaves more room for a house payment.", "When less of your income goes to debt every month, there’s more room for a house payment.\n\nTry this. Open your calculator and pick the debt you could pay off first. Take it out and watch your number change. Then put it back until it’s really paid off.\n\nAnd while you’re preparing to be matched, try not to finance a car or open a new card. If you’re thinking about it, reply and ask us first."],
  "income-dti-21": ["$50 million, gone in about six months", "That’s how fast the last Hometown Heroes round went.", "The last round of Florida Hometown Heroes opened in August 2025 with $50 million for down payment / closing costs. By February it was all spoken for. That’s about six months.\n\nMore than 3,000 families got that help. When the money runs out, everybody else waits for the next round.\n\nSo now is the time to get started. Open your calculator and put in your income and your debts. If you’re 1099, use your profit after write-offs. An estimate is fine.\n\nNot sure which program fits you? Matching you is our job. Your job is to be prepared."],
  "income-job-3": ["Let’s get your work history in order", "Start with the last two years.", "Lenders usually want to see your last two years of work.\n\nOpen PREPHUB and list each job, with the month you started and the month you left. If you get a W-2, find your pay stubs from the last 30 days and your W-2s from the last two years. If you’re 1099 or work for yourself, pick “1099 / Self-Employed” and find your last two years of tax returns, all pages.\n\nYou don’t have to do it all today. Start with the job you have now. Every job you add gets you closer to being matched to a program."],
  "income-job-10": ["Changed jobs? That’s okay", "A new job or a gap doesn’t automatically stop you.", "A new job or a gap in work doesn’t automatically stop you from buying a home. It just has to be explained.\n\nWrite down the dates and what happened. School, a new baby, a layoff, a better offer. Put it in PREPHUB so it’s ready when somebody asks.\n\nWent from a W-2 job to 1099? Put down the month you made the switch. Lenders usually want to see two years of working for yourself, but some programs accept less. If that’s you, reply and tell us how long it’s been."],
  "income-job-21": ["The money goes to people who are prepared", "Get your work history done before the next round is gone.", "A lot of down payment assistance is first come, first served. The last Hometown Heroes round had $50 million, and it was gone in about six months.\n\nYou don’t want to be looking for an old W-2 or a tax return while somebody else gets the money.\n\nNow is the time to get prepared to be matched. Put in the job you have today, or your business if you’re 1099. Then add the one before it.\n\nIf you get stuck, reply and we’ll help you."],
  "income-month": ["Don’t wait until the money is gone", "Some down payment programs run out. Get matched before they do.", "Some of the biggest down payment programs don’t stay open all year. In 2025, Florida Hometown Heroes opened with $50 million, and it was gone in about six months.\n\nWe can’t control when the money runs out. We can control how prepared you are to be matched.\n\nYou’re {{score}}% there right now. Your next step is {{section}}. Open PREPHUB and get it done today."],
  "taxes-copy-3": ["Find your last two tax returns", "Your W-2 isn’t your tax return.", "Lenders usually want your last two years of tax returns. Not just the W-2 or the 1099. The return itself, with every page.\n\nIf you filed online, you can most likely log in to that website and download it. If somebody did your taxes, call and ask for a copy.\n\nThen put both years in PREPHUB. That’s one more step to being matched to a program. The page tells you which two years.\n\nNeed help filing your taxes? Tap “Help me file my taxes” and we’ll connect you with one of our preferred tax professionals."],
  "taxes-file-3": ["Haven’t filed yet? Start with one year", "You don’t have to fix everything today.", "Lenders usually want your last two years of tax returns. If one is missing, it can hold up your match even when everything else is done.\n\nOpen PREPHUB and mark which years you filed and which ones you didn’t. Then start with one. Get your W-2s or 1099s for that year together.\n\nNeed help? Tap “Help me file my taxes” and we’ll connect you with one of our preferred tax professionals."],
  "taxes-copy-10": ["Can’t find your tax return?", "The IRS can help, and one way is free.", "If you lost your copy, you can still get your records.\n\nGo to IRS.gov and look for “Get Transcript.” It’s free. A transcript shows most of what was on your return, and many lenders will take it. If a lender wants the full return, you can ask the IRS for a copy. There’s a fee, and it takes longer.\n\nOnce you have it, put it in PREPHUB. If you get stuck, reply and tell us which year you’re missing."],
  "taxes-file-10": ["You don’t have to do your taxes alone", "We work with tax professionals who can get you filed.", "A lot of people put off their taxes because they don’t know where to start. You don’t have to figure it out by yourself.\n\nTap “Help me file my taxes” and we’ll connect you with one of our preferred tax professionals. Get your W-2s or 1099s together for the years you’re missing.\n\nIf you’re 1099, tell them you’re getting ready to buy a house before you file. Write-offs lower your taxes, but they also lower the income a lender counts.\n\nIf you owe, still file. The IRS has payment plans."],
  "taxes-copy-21": ["Two papers could be holding up your house", "You already did the hard part.", "You already filed. That’s the hard part. All that’s left is getting both returns into PREPHUB.\n\nDown payment money doesn’t wait. The last Hometown Heroes round had $50 million, and it was gone in about six months. The people who got it had their paperwork ready.\n\nGet them in so you can be matched. Open your tax page and add the first one today."],
  "taxes-file-21": ["Don’t let a tax return cost you the money", "Down payment help runs out. Get filed before the next round is gone.", "Down payment money doesn’t wait for anybody. The last Hometown Heroes round had $50 million, and it was gone in about six months.\n\nIf your taxes aren’t filed when the money is there, somebody else gets matched to it.\n\nNow is the time to get started. Tap “Help me file my taxes” and we’ll connect you with one of our preferred tax professionals."],
  "taxes-month": ["Are your taxes ready for a lender?", "A quick check before the next round of money.", "You’re {{score}}% prepared to be matched, and taxes is your next step.\n\nWe can’t control when the down payment money runs out. We can control how prepared you are to be matched.\n\nOpen your tax page. If you filed, add your return. If you haven’t, tap “Help me file my taxes” and we’ll connect you with one of our preferred tax professionals."],
  "taxes-season": ["It’s tax season. Let’s get this done", "The best time of year to get your returns ready for a lender.", "This is the best time of the year to get your taxes ready for a lender.\n\nFile this year’s return and save a copy. If you’re missing an older year, do that one at the same time.\n\nGetting a refund? It can go toward your down payment / closing costs.\n\nThe deadline is in the middle of April, and tax offices get busy. Tap “Help me file my taxes” and we’ll connect you with one of our preferred tax professionals."],
  completed: ["You moved up in PREPHUB", "You’re closer to being matched.", "You finished a section. You’re now {{score}}% prepared to be matched to a program. Take a minute to look at {{section}}, then pick the next item you can finish."],
  "almost-ready": ["You’re almost there", "You’re close to being matched to a program.", "You’ve put real work into your plan. At 100%, you’re prepared to be matched to a program. Watch my video to see what happens then, and go back to PREPHUB and finish the last few items."],
  "webinar-live-7d": ["I’m going live next week", "Join my monthly live PREPHUB webinar.", "I’ll be live in the PREPHUB room on {{webinarDate}}. Bring your questions about buying your first home and getting down payment / closing costs assistance."],
  "webinar-live-1d": ["See you tomorrow in the PREPHUB live room", "Bring your questions to my live webinar.", "Our monthly live PREPHUB webinar is tomorrow, {{webinarDate}}. I’ll answer questions and help you plan your next step."],
  "webinar-live-1h": ["I’m going live in one hour", "Open the PREPHUB live room to join me.", "I go live at {{webinarDate}}. Come as you are, bring a question, and I’ll help you work through the next step."],
  "dpa-welcome": ["Welcome to the DPA Help Center", "See what comes next with DPA and watch my video about down payment assistance.", "I’m Douglas Thompson. You’re prepared to be matched to a program that works for you. Use the button below to open your application."],
  ready: ["Your next step with the DPA Help Center", "Watch my video and see what happens after you start.", "When you’re ready, sign in to start or resume your application. My team can help you understand what to prepare and how we review down payment / closing costs assistance."],
  application: ["You started your application", "Pick up where you left off and stay connected.", "I’m glad you’re working on your application. Use the link below to pick up where you left off. You can also follow me on Instagram for the next homebuying walkthrough."]
};

const monthlyCopy = [
  ["Your next PREPHUB step is {{section}}", "Your plan has a place to start this month.", "You’re {{score}}% prepared to be matched. Open {{section}} and choose one item you can work on this week."],
  ["Make a little time for {{section}}", "Use one short session to make progress.", "You’re {{score}}% prepared to be matched. Give yourself 15 minutes to open {{section}}, review what you’ve already entered, and finish one item."],
  ["Has anything changed in your homebuying plan?", "Update your plan so your next step reflects where you are.", "You’re {{score}}% prepared to be matched, and {{section}} is your next section. If your situation has changed, update your answers and review the new result."],
  ["Is something holding up {{section}}?", "Write down one question for the team.", "You’re {{score}}% prepared to be matched. Open {{section}} and look for the item that’s holding you up. If you need help, use the support option in your plan and tell us which item it is."],
  ["Pick one thing to finish in {{section}}", "Choose a step you can complete this week.", "You’re {{score}}% prepared to be matched. Open {{section}}, choose an unfinished item, and set aside time to complete it this week."],
  ["Check where you are in PREPHUB", "See how close you are to being matched.", "You’re {{score}}% prepared to be matched. Open {{section}} to check what’s finished and what’s waiting. Your plan will show the next open item when you return."],
];
const monthlyActions = {
  credit:"Check which credit preparation task is still open.",
  dti:"Review the income and monthly debt entries you’ve recorded.",
  job:"Check which work-history details are still missing.",
  taxes:"Check which tax record your plan is asking you to prepare.",
  documents:"Review your checklist for the next missing document.",
  savings:"Review the savings or upfront-cost item still open in your plan.",
};

export function templateKey(step) {
  const live = /^webinar-live-(7d|1d|1h)(?:-|$)/.exec(step);
  if (live) return "webinar-live-"+live[1];
  if (step.startsWith("month-email-")) return "monthly";
  if (step.startsWith("completed-")) return "completed";
  const starts = /^engaged-.+-(dti|job)-\d+$/.exec(step);
  if (starts) return "income-"+starts[1]+"-start";
  if (step.startsWith("engaged-")) return "engaged";
  const income = /^(?:income-(?:(?:dti|job)-(?:3|10|21)|month)|taxes-(?:(?:copy|file)-(?:3|10|21)|month|season))(?=-|$)/.exec(step);
  if (income) return income[0];
  return step;
}

const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[char]);
// Before the first login: one button that signs them in and opens their next step. Day 5 also carries the short video.
export const startButton = (key, section) => ({ "day-2": ["See my next step", nextPage(section)], "day-5": ["Open my plan", "overview"], "day-14": ["Open my plan", nextPage(section)], "day-21": ["Add my pay stub", "documents"], "day-30": ["Pick up where I left off", nextPage(section)] })[key] || null;
// People whose next step is credit also get the way to the credit team, no login needed.
export const creditCall = ["Want help with your credit? A 640 score could open the door to up to $35,000 toward your down payment / closing costs, if you qualify. Book a free 15-minute call and our credit team will show you what’s holding your score back.", "Book my credit call"];
export const offersCreditCall = (key, section) => section === "credit" && ["day-2", "day-14", "day-30"].includes(key);
// 640+ credit and $70K or more, but not at 100% yet: they get Doug's own calendar on every income, tax and getting started email.
export const strongBuyer = lead => Number(lead?.credit_score) >= 640 && Number(lead?.household_income) >= 70000;
export const strongCall = ["From what you told us, your credit and your income are in good shape. You may be closer than you think. Book a free call with me and we’ll go over what’s left.", "Book my call"];
export const callOffer = (key, section, strong) => strong && /^(?:income-|taxes-|day-(?:2|14|30)$)/.test(key) ? strongCall : offersCreditCall(key, section) ? creditCall : null;
// Income and tax emails open right on the page they talk about, already signed in.
export const incomeButton = (key, section) => key.startsWith("taxes-") ? ["Open my tax page", "taxes"] : !key.startsWith("income-") ? null : key.startsWith("income-job") || key === "income-month" && section === "job" ? ["Open my work history", "employment"] : ["Open my calculator", "income"];
// Tax emails that offer help carry a second button. It opens the tax page with the request ready to send.
export const taxHelpButton = key => /^taxes-(?:copy-3|file-|month|season)/.test(key) ? "Help me file my taxes" : null;
const at = (url, view, ask) => { const safe = httpsUrl(url); if (!safe) return ""; const to = new URL(safe); to.searchParams.set("view", view); if (ask) to.searchParams.set("tax_help", "1"); return to.href; };
export function httpsUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : "";
  } catch { return ""; }
}

export function renderNurtureEmail(key, context, override = {}) {
  const cycle=Number(context.monthlyCycle);
  const monthly=key==="monthly" && Number.isInteger(cycle) && cycle>=1;
  const defaults = monthly ? monthlyCopy[(cycle-1)%monthlyCopy.length] : templates[key];
  if (!defaults) throw Error("Unknown nurture template");
  const fill = value => brandPrepHub(value.replace(/{{(first|score|section|webinarDate|next|standing)}}/g,(_,token)=>String(token==="next"?nextWords(context.sectionKey):token==="standing"?scoreLine(context.score):context[token] ?? "")));
  const state = context.state === "FL" ? "FL" : "neutral";
  const offer = dpaStateOffer(state);
  const assistance = ["welcome","welcome-back","dpa-welcome","ready","manychat-welcome"].includes(key) ? dpaOfferSummary(offer) : "";
  const subject = fill(override.subject || defaults[0]);
  const preheader = fill(override.preheader || defaults[1]);
  const detail=monthly && monthlyActions[context.sectionKey];
  const baseBody=fill(override.body || defaults[2]);
  const body=detail ? baseBody+" "+detail : baseBody;
  const action = (label,url) => httpsUrl(url) ? `<a href="${esc(httpsUrl(url))}">${esc(label)}</a>` : "";
  const stageLinks = [];
  if (["new","engaged"].includes(context.stage)) stageLinks.push(action("Watch the PREPHUB highlight", PREPHUB));
  if (state === "FL") stageLinks.push(action("Florida highlight",FL));
  if (key === "welcome") stageLinks.push(action("Scam v. Real highlight",TRUST));
  if (key === "ready") stageLinks.push(action("Read buyer stories",TESTIMONIES));
  const linksReel01 = ["welcome","welcome-back","dpa-welcome","manychat-welcome"].includes(key);
  const dpa = ["dpa-welcome","ready","application"].includes(key);
  const reel = dpa ? ["03 · WATCH. WORK. WIN.",DPA_REEL] : ["02 · INVITED TO PREPHUB?",PREPHUB_REEL];
  const testimonial = testimonials[key];
  const socialProof = testimonial ? `
    <p><strong>Real buyers, real results</strong><br>${action(...testimonial)}<br>
    <small>Results vary. For those who qualify, program rules apply.</small></p>` : "";
  const reminder = key.startsWith("webinar-live-"), start = startButton(key, context.sectionKey), income = start || incomeButton(key, context.sectionKey);
  const offer1 = callOffer(key, context.sectionKey, context.strong);
  const main = (!start || key === "day-5") && (key === "dpa-welcome" || httpsUrl(context.video));

  const comment = dpa
    ? `<p>Started your application? ${action("Comment STARTED on this video",reel[1])}. My team will see it, welcome you into the community, and make sure you've got what you need for your next step.</p>`
    : `<p>Working on your plan? ${action("Comment PREPHUB on this video",reel[1])} so we know you're in. You'll also get an invite to our monthly live PREPHUB webinar, where I go live, answer your questions, and help you along your journey to your first home and down payment assistance.</p>`;
  return {subject,preheader,body,html:renderDpaEmail({
    title:subject,preheader,business:context.business,address:context.address,
    unsubscribeUrl:context.unsubscribe,nmls:context.nmls,
    bodyHtml:`
    <p>Hi ${esc(context.first || "there")},</p><p>${esc(body).replace(/\n/g,"<br>")}</p>
    ${income ? `<div>${dpaEmailButton(income[0],at(context.login,income[1]))}${taxHelpButton(key) ? dpaEmailButton(taxHelpButton(key),at(context.login,"taxes",true),{secondary:true}) : ""}</div>` : ""}
    ${offer1 && httpsUrl(context.callUrl) ? `<p>${esc(offer1[0])}</p><div>${dpaEmailButton(offer1[1],context.callUrl,{secondary:true})}</div>` : ""}
    ${assistance ? `<p>${esc(assistance)}</p>` : ""}
    ${main ? `<div>${dpaEmailButton(key === "dpa-welcome" ? offer.headline : (reminder ? "Join the PREPHUB live room" : "Watch the video"),
      key === "dpa-welcome" ? httpsUrl(context.video)||FIRST_TIME_HOMEBUYER_WEBINAR : context.video)}</div>` : ""}
    ${socialProof}
    ${start ? "" : linksReel01 ? reel01EmailHtml : `<p>${action(reel[0],reel[1])}</p>${comment}`}
    <p>${dpa || key==="manychat-welcome"
      ? dpaEmailButton("Start or resume your application",httpsUrl(context.applicationURL)||APPLICATION_URL,{secondary:true})
      : income ? "" : dpaEmailButton("Log in to PREPHUB",context.login,{secondary:true})}</p>
    ${key==="manychat-welcome" && context.login ? `<p>${dpaEmailButton("Log in to PREPHUB",context.login,{secondary:true})}</p>` : ""}
    <p>Douglas Thompson<br>DPA Help Center</p>
    <p>${[action("Follow me on Instagram",INSTAGRAM),...(start ? [] : stageLinks)].filter(Boolean).join(" · ")}</p>
    `
  })};
}
