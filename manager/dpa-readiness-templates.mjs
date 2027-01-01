// The 100% ready track. These are the best people, so every email here is a letter, not a flyer, signed by their DPA specialist:
// a plain page, one thing to do, and a question they can answer. A reply stops the track until someone has answered it.
import { dpaStateOffer } from "./dpa-state-offer.mjs";
import { COMPANY_LEGAL, COMPANY_LICENSE, SPECIALIST_CARD, SPECIALIST_TEXT, LIT_STYLE, lit } from "./specialist-signature.mjs";

export const DPA_READINESS_REEL_URL = "https://www.instagram.com/reel/Dgb3AwNxzg7/";
const APPLY = "Start my application", FINISH = "Finish my application", CALL = "Book my call", VIDEO = "Watch the video", SAVE = "See Savings & Fees", PLAN = "Open my PREPHUB";

// subject, letter, buttons (first one is the main one), and the text that follows it. {money} is filled in for Florida only.
export const READY_LETTERS = Object.freeze({
  ready: { label: "They reach 100%", when: "Right away", subject: "Welcome, {first}! You’re 100% ready 🎉", preheader: "Your next step takes about 5 to 10 minutes.",
    body: "Welcome to DPA Help Center!\n\nCongratulations! Your readiness score is 100%. That means you’re ready to finalize your PREPHUB journey and get pre-approved with the lender. A lot of people work for months to get where you are right now.\n\nYour next step is your application. It takes about 5 to 10 minutes. You don’t need a house picked out.\n\n{money}{headsup}You won’t do this alone. You apply, and we’re a phone call away if you get stuck. We review it with you: a DPA specialist goes over your numbers and what comes next. Then a lender matches you, and you start looking at homes.\n\nWhy start today? {runsout}Questions? Reply to this email or call (833) 302-8953.\n\nThis is not an approval. Programs are subject to availability, change and lender qualification.",
    buttons: [APPLY],
    text: "Hi {first} 👋, welcome to DPA Help Center!\n\nCongratulations, you're 100% ready to get pre-approved with the lender 🎉\n\nYour next step is your application. It takes about 5 to 10 minutes. Start here:\n{apply}\n\nCheck your email for more details.\n\nReply STOP to opt out." },
  nosave: { label: "They reach 100% but have $0 saved, or are $5,000 or more short", when: "Right away, then once a month until they have it", subject: "{first}, you’re 100% ready, except for one thing",
    body: "You made it to 100%. That’s how ready you are to get pre-approved with the lender. Your credit, your income, your taxes and your work history are where they need to be.\n\nThe one thing that could hold you back is your savings. You told us you have {saved} set aside.\n\nEven with down payment assistance, you’ll need money for your escrow deposit, your appraisal and your inspection. Those come up before closing, so it’s good to start now.\n\n{plan}Savings & Fees in PREPHUB breaks it down. That money may be a gift. If you’re getting one, reply and tell me before any money moves.\n\nAnd depending on how your contract is negotiated, you could get all, some or none of it back at closing.",
    buttons: [SAVE],
    text: "Hi {first}, it's DPA Help Center. You're at 100%. The one thing that could hold you back is savings. You'll need a deposit, appraisal and inspection. See how much: {save} Reply STOP to opt out." },
  unwatched: { label: "No call, no application", when: "The next day", subject: "Before you apply",
    body: "I have a short video for people who are right where you are, ready to buy and wondering what comes next. Give it a couple of minutes before you apply.\n\nThen, if you’d rather talk it through, pick a time and ask me anything. That’s what the call is for.",
    buttons: [VIDEO, CALL] },
  watched: { label: "They watched the video", when: "After they watch it", subject: "What questions do you have?",
    body: "Thanks for watching the video.\n\nWhat questions did it bring up for you? Reply and tell me, or pick a time and we’ll talk it through.\n\nIf you’re good to go, start your application. It helps to have your last two tax returns, your recent pay stubs and your bank statements close by.",
    buttons: [APPLY, CALL] },
  start4: { label: "Still no application", when: "Day 4", subject: "Is there anything holding you back?",
    body: "Is there anything that’s holding you back?\n\nIf you haven’t found a house yet, that’s okay. You don’t need one picked out to apply. Applying first shows you what you can afford, so you know where to look.\n\nIf it’s something else, just reply and let me know. We’re here to help.",
    buttons: [APPLY, CALL],
    text: "Hi {first}, it's DPA Help Center. We haven't seen your application yet. Is there anything holding you back? Text us back and let us know." },
  start10: { label: "Still no application", when: "Day 10", subject: "Let’s do it together",
    body: "If the application feels like a lot, let’s do it together.\n\nPick a time and have your pay stubs and tax returns close by. We’ll go through it on the phone, one question at a time.",
    buttons: [CALL, APPLY],
    text: "Hi {first}, it's DPA Help Center. If the application feels like a lot, we can do it together on the phone. Pick a time: {book}" },
  start21: { label: "Still no application", when: "Day 21", subject: "The money doesn’t wait",
    body: "{runsout}You already did the hard part. I don’t want you to miss it because of an application.\n\nStart it today, or pick a time and we’ll get it done together.",
    buttons: [APPLY, CALL] },
  day2: { label: "Opened it, didn’t finish", when: "2 days after they open it", subject: "Did you get stuck on something?",
    body: "You opened your application, but I haven’t received it yet. Did you get stuck on something?\n\nIf a question stopped you, reply and tell me which one. I’ll help you with it.\n\nIf you just ran out of time, you can pick it back up here.",
    buttons: [FINISH, CALL],
    text: "Hi {first}, it's DPA Help Center. You opened your application but we haven't received it yet. Did you get stuck on something? Text us back and we'll help." },
  day5: { label: "Opened it, didn’t finish", when: "Day 5", subject: "Want to finish it together?",
    body: "Your application is still open. Want to finish it together?\n\nPick a time and we’ll go through what’s left on the phone. If you’d rather do it yourself, it’s right here waiting for you.",
    buttons: [CALL, FINISH],
    text: "Hi {first}, it's DPA Help Center. Your application is still open. Want to finish it together on the phone? Pick a time: {book}" },
  day10: { label: "Opened it, didn’t finish", when: "Day 10", subject: "Is it the paperwork?",
    body: "When an application stops halfway, it’s usually the paperwork. So here’s what to pull together:\n\nYour last two tax returns. Your last 30 days of pay stubs. Your last two months of bank statements. A photo ID.\n\nMissing one of those? Reply and tell me which one, and we’ll figure it out.",
    buttons: [FINISH, CALL],
    text: "Hi {first}, it's DPA Help Center. Is it the paperwork that's holding up your application? Tell us what you're missing and we'll figure it out." },
  day21: { label: "Opened it, didn’t finish", when: "Day 21", subject: "The money doesn’t wait",
    body: "{runsout}You’re already at 100% and your application is started. Let’s not leave it there.\n\nFinish it today, or pick a time and we’ll get it done together.",
    buttons: [FINISH, CALL] },
  month: { label: "Checking in", when: "Once a month, until they apply", subject: "Are you still looking to buy?",
    body: "I’m checking in to see where things stand. Are you still looking to buy a home?\n\nIf something changed, like your job, your income or your timing, reply and tell me. We’ll update your plan around it.\n\nIf now isn’t the time, tell me when I should check back. And if you’re ready, pick a time and let’s talk.",
    buttons: [CALL, APPLY],
    text: "Hi {first}, it's DPA Help Center. Are you still looking to buy a home? If your timing changed, just text us back and let us know. Reply STOP to opt out." },
  submitted: { label: "They apply", when: "Right away", subject: "{first}, we got your application! 🎉",
    // The last paragraph goes under the button. {next} is the call they booked, or the ask to book one.
    body: "Congratulations! Your application is in.\n\n{next}\n\nUntil you close, please don’t open new credit, finance a car or change jobs. Any of those can change your numbers. If one is about to happen, reply and tell us first.", under: 1,
    buttons: [CALL] }
});
// The first 3 days after someone reaches 100%, by where their application is. {stop} and {tip} are the page they stopped on and the help for it.
export const FIRST_DAYS = Object.freeze({
  d2new: { subject: "{first}, your application is ready when you are", body: "Your application is ready when you are. It takes about 5 to 10 minutes, and it saves as you go.\n\nStuck on something? Reply and tell me.", buttons: [APPLY],
    text: "Hi {first}, your application is ready when you are. It takes about 5 to 10 minutes, and it saves as you go:\n{apply}\n\nStuck on something? Text me back." },
  d2open: { subject: "{first}, pick up where you left off", body: "{cheer} {stop}{tip}\n\nPick up right where you left off.\n\nNeed help? Reply and tell me.", buttons: [FINISH],
    text: "Hi {first}, {cheer} {stop}{tip}\n\nPick up right where you left off:\n{apply}\n\nNeed help? Text me back." },
  d3new: { subject: "Is there anything holding you back?", body: "Is there anything that’s holding you back?\n\nIf you haven’t found a house yet, that’s okay. You don’t need one picked out to apply.\n\nIf it’s something else, just reply and let me know. We’re here to help.", buttons: [APPLY] },
  d3open: { subject: "Did you get stuck on something?", body: "Did you get stuck on something?\n\n{stop}{tip}\n\nIf a question stopped you, reply and tell us which one. We’ll help you with it.", buttons: [FINISH] },
  missed: { text: "Hi {first}, it's Daisy with DPA Help Center. I just tried to call you about your application.\n\nIt takes about 5 to 10 minutes. Start here:\n{apply}\n\nIs there a better time to call? Text me a day and time." },
  missedopen: { text: "Hi {first}, it's Daisy with DPA Help Center. I just tried to call you about your application. {stop}\n\nPick up right where you left off:\n{apply}\n\nIs there a better time to call? Text me a day and time." },
  back: { text: "Hi {first}, it's Daisy with DPA Help Center. I called like we said, but I missed you.\n\nYour application is right here:\n{apply}\n\nWhat's a better time? Text me back." },
  done: { text: "Hi {first}, we got your application. Congratulations! 🎉\n\nYour next step is a call with a DPA specialist to go over your numbers. Pick your time:\n{book}" },
  donebooked: { text: "Hi {first}, we got your application. Congratulations! 🎉\n\nYour next step is your call with a DPA specialist, {booked}." }
});
const tidy = t => t.replace(/ +\n/g, "\n").replace(/ {2,}/g, " ").trim();
const placed = (t, { stop, booked = "" }) => tidy(t.replace("{cheer}", stop && stop.n >= 8 ? "you're almost there!" : "you're off to a great start!").replace("{stop}", stop ? "You stopped at " + stop.page + ". " : "").replace("{tip}", stop ? stop.tip : "").replace("{booked}", booked));
export function firstDaysText(key, { firstName, applicationUrl = "", bookUrl = "", stop = null, booked = "" } = {}) {
  const words = FIRST_DAYS[key]?.text; if (!words) throw new RangeError("Unknown first days text: " + key);
  if (words.includes("{apply}") && !applicationUrl || words.includes("{book}") && !bookUrl || words.includes("{booked}") && !booked) throw Error("The text is missing its link");
  const first = cleanName(firstName);
  return placed(words, { stop, booked }).replace(/ \{first\}/g, first ? " " + first : "").replace("{apply}", applicationUrl).replace("{book}", bookUrl);
}
// The first email for people the website matched to a loan instead of down payment assistance. It says what they just saw.
const EXAMPLE = "This is a bare minimum example. Your numbers will vary based on your lender’s approval and your real estate contract negotiations.", DISCLAIMER = "This is not an approval. Programs are subject to availability, change, lender qualification and real estate contract negotiations.";
export const MATCH_LETTERS = Object.freeze({
  fha: { label: "580 to 599, matched to FHA", when: "Right after signup", subject: "{first}, you may qualify for an FHA home loan",
    body: "From what you told us, you may qualify for an FHA home loan now.\n\nFHA loans start at 3.5% down. On a {price} home, that’s {down}, plus about $1,000 for your appraisal and inspection. Plan for at least {need}.\n\n{near}Closing costs could be another {low} to {high}. The seller may cover them, depending on how your contract is negotiated. Your down payment may be a gift. You won’t get it back at closing, because it goes toward your home.\n\n" + EXAMPLE + "\n\nYou don’t have to wait on us. Start your application now, and a DPA specialist will be in contact with you shortly.\n\n" + DISCLAIMER,
    buttons: [APPLY, PLAN] },
  fhasave: { label: "580 to 599, FHA, and $5,000 or more short", when: "Right after signup", subject: "{first}, you may qualify for an FHA home loan, except for one thing",
    body: "From what you told us, you may qualify for an FHA home loan. The one thing that could hold you back is your savings.\n\nFHA loans start at 3.5% down. On a {price} home, that’s {down}, plus about $1,000 for your appraisal and inspection. Plan for at least {need}. You told us you have {said} saved.\n\nClosing costs could be another {low} to {high}. The seller may cover them, depending on how your contract is negotiated.\n\nYour down payment may be a gift. If you’re getting one, reply and tell me before any money moves. A lower home price would also bring these numbers down.\n\n" + EXAMPLE + "\n\nSavings & Fees in PREPHUB breaks it all down.\n\n" + DISCLAIMER,
    buttons: [SAVE] },
  bank: { label: "1099 without two filed tax returns, matched on bank statements", when: "Right after signup", subject: "{first}, you may qualify using your bank statements",
    body: "You told us you’re 1099 and don’t have your last two tax returns filed. You may still qualify for a home loan using 12 months of bank statements to show your income.\n\nThis loan starts at 10% down. On a {price} home, that’s {down}, plus about $1,000 for your appraisal and inspection. Plan for at least {need}.\n\n{near}You’ll also need closing costs and about six months of house payments in savings. This loan is separate from down payment assistance.\n\n" + EXAMPLE + "\n\nStart pulling your last 12 months of bank statements now. Every page, even the blank ones.\n\nYou don’t have to wait on us. Start your application now, and a DPA specialist will be in contact with you shortly.\n\n" + DISCLAIMER,
    buttons: [APPLY, PLAN] },
  price: { label: "100% ready, but the home price is over 4.5 times their income", when: "In place of the ready email and text", subject: "{first}, you’re 100% ready, except for one thing",
    body: "You made it to 100%. That’s how ready you are to get pre-approved with the lender. Your credit, your income, your taxes and your work history are where they need to be.\n\nThe one thing in your way is the home price. You picked a {price} home. On a {income} income, homes up to about {fit} are a better fit.\n\nThis is an estimate. Your lender sets the final number, based on your income, your debts and your interest rate.\n\nIf homes around {fit} work for you, start your application now.\n\n" + DISCLAIMER,
    buttons: [APPLY],
    text: "Hi {first}, it's DPA Help Center. You're at 100%. The home price you picked is high for your income. Homes up to about {fit} are a better fit. Check your email for your next step. Reply STOP to opt out." }
});
export const DPA_READINESS_STAGES = Object.freeze(Object.fromEntries(Object.entries(READY_LETTERS).map(([k, l]) => [k, { label: l.label, preheader: l.preheader || l.body.split("\n\n")[0].replace(/\{\w+\}/g, "") || l.subject }])));

const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const cleanName = value => { const n = String(value || "").replace(/\s+/g, " ").trim(); return /^[\p{L}\p{M}’' -]{1,40}$/u.test(n) ? n : ""; };
function safeUrl(value) {
  try { const url = new URL(value); return url.protocol === "https:" && !url.username && !url.password ? url.href : ""; } catch { return ""; }
}
function stageOf(stage) {
  if (Object.hasOwn(FIRST_DAYS, stage) && FIRST_DAYS[stage].body) return FIRST_DAYS[stage];
  if (Object.hasOwn(MATCH_LETTERS, stage)) return MATCH_LETTERS[stage];
  if (!Object.hasOwn(READY_LETTERS, stage)) throw new RangeError(`Unknown DPA readiness stage: ${stage}`);
  return READY_LETTERS[stage];
}
// What they said they have saved, and the most that answer could mean. Same rule as the website: short means even the most
// isn't enough for a 1% deposit, a $600 appraisal and a $400 inspection on the home price they picked.
const SAID = { 0: ["$0", 0], "1-2500": ["under $2,500", 2500], "2500-5000": ["$2,500 to $5,000", 5000], "5000-10000": ["$5,000 to $10,000", 10000], "10000-15000": ["$10,000 to $15,000", 15000], "15000-20000": ["$15,000 to $20,000", 20000], "20000-30000": ["$20,000 to $30,000", 30000], "30000-50000": ["$30,000 to $50,000", 50000], "50000+": ["more than $50,000", Infinity] };
const saidOf = a => { const n = a?.savings_amount; return a?.savings_range && Number.isFinite(n) && n < 50000 ? ["$" + n.toLocaleString("en-US"), n] : SAID[String(a?.savings_range ?? "")]; };
export function savingsShort(assessment) {
  const said = saidOf(assessment), price = Number(assessment?.home_price) || 0;
  const gap = said ? price * 0.01 + 1000 - said[1] : 0;
  // hold: $0, or $5,000 or more away. Savings comes first. Closer than that is a heads up in the regular letter, and they keep moving.
  return gap > 0 ? { said: said[0], price, gap, hold: said[1] === 0 || gap >= 5000 } : null;
}
/** The home price they picked is over 4.5 times their income: what fits instead. Same rule as the website and Program Tracks. */
export function priceHigh(assessment) {
  const price = Number(assessment?.home_price) || 0, income = Number(assessment?.household_income) || 0, fit = Math.floor(income * 4.5 / 10000) * 10000;
  return fit > 0 && price > income * 4.5 ? { price, income, fit } : null;
}
/** The loan the website matched them to, with the numbers it showed them. Null when it was down payment assistance or nothing. */
export function loanMatch(assessment) {
  const track = assessment?.program_match?.track, said = saidOf(assessment), price = Number(assessment?.home_price) || 0;
  if (!(track === "fha" || track === "bank") || !said || !price) return null;
  const down = price * (track === "fha" ? 0.035 : 0.1), gap = Math.max(0, down + 1000 - said[1]);
  return { letter: track === "bank" ? "bank" : gap >= 5000 ? "fhasave" : "fha", price, down, said: said[0], gap };
}
const usd = n => "$" + Math.round(n).toLocaleString("en-US");
export function letterWords(stage, { firstName, state, short, loan, high, booked = "", stop = null } = {}) {
  const letter = stageOf(stage), first = cleanName(firstName), offer = dpaStateOffer(state);
  const words = {
    ...(loan ? { price: usd(loan.price), down: usd(loan.down), need: usd(loan.down + 1000), low: usd(loan.price * 0.035), high: usd(loan.price * 0.04), said: loan.said,
      near: loan.gap ? `One heads up on savings. You told us you have ${loan.said} saved, so you may need at least ${usd(loan.gap)} more.\n\n` : "" } : {}),
    ...(high ? { price: usd(high.price), income: usd(high.income), fit: usd(high.fit) } : {}),
    next: booked ? `Your next step is your call with a DPA specialist, ${booked}. Have your questions ready.` : "Your next step is a call with a DPA specialist. We’ll go over your numbers and the papers your lender will need.\n\nPick the time that works best for you.",
    saved: short?.said || "$0",
    plan: short?.price ? `On a ${usd(short.price)} home, plan for about ${usd(short.price * 0.01 + 1000)} to ${usd(short.price * 0.02 + 1000)}. This is a bare minimum example. Your numbers will vary based on your lender’s approval and your real estate contract negotiations.\n\n` : "",
    headsup: short && !short.hold ? `One heads up on savings. You told us you have ${short.said} saved. On a ${usd(short.price)} home, plan for about ${usd(short.price * 0.01 + 1000)} to ${usd(short.price * 0.02 + 1000)} for your escrow deposit, your appraisal and your inspection. You may need at least ${usd(short.gap)} more, and it may be a gift. This is a bare minimum example. Your numbers will vary based on your lender’s approval and your real estate contract negotiations.\n\n` : "",
    money: offer.amount ? `In Florida, you could get up to ${offer.amount} toward your down payment / closing costs through ${offer.program}. That’s for those who qualify, and program rules apply.\n\n` : "",
    runsout: offer.amount ? "The last round of Hometown Heroes money was gone in about six months. When it runs out, everybody waits for the next one.\n\n" : "Down payment help is limited. When it runs out, everybody waits for the next round.\n\n"
  };
  if (Object.hasOwn(FIRST_DAYS, stage)) { const curly = t => t.replace(/'/g, "’"), body = placed(letter.body, { stop }); return { subject: first ? letter.subject.replace("{first}", first) : letter.subject.replace(/^\{first\}, (.)/, (_, c) => c.toUpperCase()), greeting: first ? `Hey ${first},` : "Hey there,", paragraphs: curly(body).split("\n\n").filter(Boolean).map(t => t[0].toUpperCase() + t.slice(1)), buttons: letter.buttons }; }
  const fill = t => t.replace(/\{(\w+)\}/g, (_, k) => words[k] ?? "");
  const subject = first ? letter.subject.replace("{first}", first) : letter.subject.replace(/^\{first\}, (.)/, (_, c) => c.toUpperCase()).replace(", {first}!", "!");
  return { subject, greeting: first ? `Hi ${first},` : "Hi,", paragraphs: fill(letter.body).split("\n\n").filter(Boolean), buttons: booked ? letter.buttons.filter(b => b !== CALL) : letter.buttons, under: letter.under || 0 };
}

// The welcome for someone who is 100% ready: one goal, start the application. Goes out with the welcome text.
function renderReadyWelcome(context) {
  const { subject, greeting, paragraphs, buttons } = letterWords("ready", context);
  const unsubscribe = safeUrl(context.unsubscribeUrl), url = safeUrl(context.applicationUrl);
  if (!context.address?.trim() || !unsubscribe) throw new Error("DPA email requires a publisher address and unsubscribe link");
  if (!url) throw new Error("The welcome email needs an application link");
  const first = cleanName(context.firstName), offer = dpaStateOffer(context.state), preheader = READY_LETTERS.ready.preheader;
  const site = "https://www.dpahelpcenter.com";
  const F = "font-family:Inter,Arial,sans-serif", N = "#021124", R = "#D22630", M = "#52617C";
  const p = (t, more = "") => `<p style="margin:0 0 18px;${F};font-size:17px;line-height:1.55;color:${N};${more}">${t}</p>`;
  const h2 = t => `<h2 style="margin:0 0 12px;${F};font-size:21px;line-height:1.3;font-weight:800;color:${N}">${t}</h2>`;
  const line = `<div style="height:1px;background:#E1E7F2;margin:26px 0;font-size:0;line-height:0">&nbsp;</div>`;
  const button = `<a href="${esc(url)}" style="display:inline-block;background:${R} linear-gradient(${R},${R});color:#FFFFFF;text-decoration:none;${F};font-weight:700;font-size:17px;line-height:1.2;padding:16px 24px;border-radius:8px">${lit(esc(buttons[0]))}</a>`;
  const headsup = paragraphs.find(t => t.startsWith("One heads up on savings."));
  const step = (n, title, words) => `<tr><td style="vertical-align:top;padding:0 14px 16px 0"><div style="width:30px;height:30px;border-radius:15px;background:${N};color:#FFFFFF;text-align:center;${F};font-size:15px;font-weight:800;line-height:30px">${n}</div></td><td style="vertical-align:top;padding:2px 0 16px;${F};font-size:17px;line-height:1.5;color:${N}"><strong>${title}</strong> ${words}</td></tr>`;
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(subject)}</title>
${LIT_STYLE}</head>
<body class="body" style="margin:0;padding:0;background:#FFFFFF">
<div style="display:none;max-height:0;overflow:hidden">${esc(preheader)}</div>
<div style="max-width:560px;margin:0 auto;padding:28px 22px;box-sizing:border-box;${F};color:${N}">
<img src="${site}/assets/logo/dpa-help-center-email.png" width="143" height="87" alt="DPA Help Center" style="display:block;width:143px;height:87px;border:0">
<div style="height:3px;width:56px;background:${R};margin:14px 0 26px;font-size:0;line-height:0">&nbsp;</div>
<h1 style="margin:0 0 14px;${F};font-size:32px;line-height:1.15;font-weight:800;letter-spacing:-.02em;color:${N}">Welcome to DPA Help Center${first ? ", " + esc(first) : ""} 🎉</h1>
${p("Congratulations! Your readiness score is <strong>100%</strong>. That means you’re ready to finalize your PREPHUB journey and get pre-approved with the lender. A lot of people work for months to get where you are right now.")}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td bgcolor="${N}" style="background:${N} linear-gradient(${N},${N});border-radius:14px;padding:24px 22px">
<div style="${F};font-size:21px;line-height:1.3;font-weight:800;color:#FFFFFF;margin:0 0 6px">${lit("Your next step: your application")}</div>
<div style="${F};font-size:16px;line-height:1.5;color:#D5DEEE;margin:0 0 18px">${lit("It takes about 5 to 10 minutes. You don’t need a house picked out.")}</div>
${button}</td></tr></table>
${headsup ? `<div style="height:22px;font-size:0;line-height:0">&nbsp;</div>${p(esc(headsup), "margin-bottom:0")}` : ""}
${line}
${offer.amount ? `<div style="${F};font-size:16px;line-height:1.5;color:${M}">In Florida, you could get up to</div>
<div style="${F};font-size:46px;line-height:1.15;font-weight:800;letter-spacing:-.03em;color:${N}">${esc(offer.amount)}</div>
<div style="${F};font-size:16px;line-height:1.5;color:${M}">toward your down payment / closing costs. For those who qualify.</div>
${line}` : ""}
${h2("You won’t do this alone")}
<table role="presentation" cellpadding="0" cellspacing="0">${step(1, "You apply.", "We’re a phone call away if you get stuck.")}${step(2, "We review it with you.", "A DPA specialist goes over your numbers and what comes next.")}${step(3, "A lender matches you.", "Then you start looking at homes.")}</table>
${line}
${h2("Why start today?")}
${p(offer.amount ? "The last round of Hometown Heroes money was gone in about six months. When it runs out, everybody waits for the next one." : "Down payment help is limited. When it runs out, everybody waits for the next round.")}
<div style="margin:6px 0 24px">${button}</div>
${p(`<strong>Questions?</strong><br>Reply to this email or call <a href="tel:+18333028953" style="color:${N};font-weight:700;text-decoration:none;white-space:nowrap">(833)&nbsp;302-8953</a>.`)}
<p style="margin:0;${F};font-size:16px;line-height:1.5;color:${N}"><strong>Your DPA Specialist</strong><br>Down Payment Assistance Help Center</p>
<p style="margin:30px 0 0;${F};font-size:12px;line-height:1.6;color:#5B6A8E">This is not an approval. Programs are subject to availability, change and lender qualification.<br>${COMPANY_LEGAL}<br>${COMPANY_LICENSE}<br>${esc(context.address)} · <a href="${esc(unsubscribe)}" style="color:#5B6A8E">Unsubscribe</a> · <a href="${site}/privacy/" style="color:#5B6A8E">Privacy</a></p>
</div></body></html>`;
  const ctas = [[buttons[0], url]];
  const text = [greeting, ...paragraphs, `${buttons[0]}: ${url}`, SPECIALIST_TEXT, COMPANY_LEGAL + "\n" + COMPANY_LICENSE, context.address, `Unsubscribe: ${unsubscribe}`].join("\n\n");
  return { subject, preheader, body: paragraphs.join("\n\n"), html, text, ctas };
}

export function renderDpaReadinessEmail(stage, context = {}) {
  if (stage === "ready") return renderReadyWelcome(context);
  const { subject, greeting, paragraphs, buttons, under = 0 } = letterWords(stage, context), above = paragraphs.length - under;
  const unsubscribe = safeUrl(context.unsubscribeUrl);
  if (!context.address?.trim() || !unsubscribe) throw new Error("DPA email requires a publisher address and unsubscribe link");
  const links = { [APPLY]: safeUrl(context.applicationUrl), [FINISH]: safeUrl(context.applicationUrl), [CALL]: safeUrl(context.bookUrl), [PLAN]: safeUrl(context.planUrl), [VIDEO]: safeUrl(context.workshopUrl), [SAVE]: safeUrl(context.savingsUrl) };
  const ctas = buttons.map(label => [label, links[label]]).filter(([, url]) => url);
  const preheader = paragraphs[0];
  const site = "https://www.dpahelpcenter.com", font = "font-family:Inter,Arial,sans-serif";
  const button = ([label, url], i) => i === 0
    ? `<a href="${esc(url)}" style="display:inline-block;margin:0 18px 12px 0;background:#D22630 linear-gradient(#D22630,#D22630);color:#FFFFFF;text-decoration:none;font-weight:700;font-size:16px;padding:14px 24px;border-radius:6px">${lit(esc(label))}</a>`
    : `<a href="${esc(url)}" style="display:inline-block;margin:0 0 12px;padding:14px 0;color:#021124;font-weight:700;font-size:16px;text-decoration:underline">${esc(label)}</a>`;
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(subject)}</title>${LIT_STYLE}</head>
<body class="body" style="margin:0;padding:0;background:#FFFFFF">
<div style="display:none;max-height:0;overflow:hidden">${esc(preheader)}</div>
<div style="max-width:560px;margin:0 auto;padding:28px 22px;box-sizing:border-box;${font};font-size:17px;line-height:1.6;color:#021124">
<p style="margin:0 0 18px">${esc(greeting)}</p>
${paragraphs.slice(0, above).filter(p => p !== DISCLAIMER).map(p => `<p style="margin:0 0 18px">${esc(p)}</p>`).join("\n")}
${ctas.length ? `<div style="margin:26px 0 14px">${ctas.map(button).join("")}</div>` : ""}
${paragraphs.slice(above).map(p => `<p style="margin:0 0 18px">${esc(p)}</p>`).join("\n")}
${SPECIALIST_CARD}
${paragraphs.includes(DISCLAIMER) ? `<p style="margin:28px 0 0;font-size:14px;line-height:1.5;color:#5B6A8E">${esc(DISCLAIMER)}</p>` : ""}
<p style="margin:34px 0 0;font-size:12px;line-height:1.6;color:#5B6A8E">${COMPANY_LEGAL}<br>${COMPANY_LICENSE}<br>${esc(context.address)} · <a href="${esc(unsubscribe)}" style="color:#5B6A8E">Unsubscribe</a> · <a href="${site}/privacy/" style="color:#5B6A8E">Privacy</a></p>
</div></body></html>`;
  const text = [greeting, ...paragraphs.slice(0, above), ...ctas.map(([label, url]) => `${label}: ${url}`), ...paragraphs.slice(above), SPECIALIST_TEXT,
    COMPANY_LEGAL + "\n" + COMPANY_LICENSE, context.address, `Unsubscribe: ${unsubscribe}`].join("\n\n");
  return { subject, preheader, body: paragraphs.join("\n\n"), html, text, ctas };
}

export const hasReadyText = stage => Boolean(stageOf(stage).text);
export function renderCompactDpaReadinessSms(stage, { firstName, bookUrl = "", savingsUrl = "", applicationUrl = "", high } = {}) {
  const words = stageOf(stage).text;
  if (!words) throw Error("No text goes with this DPA readiness milestone");
  if (words.includes("{book}") && !bookUrl) throw Error("DPA booking link unavailable");
  if (words.includes("{save}") && !savingsUrl) throw Error("Savings link unavailable");
  if (words.includes("{apply}") && !applicationUrl) throw Error("Application link unavailable");
  if (words.includes("{fit}") && !high) throw Error("Home price that fits unavailable");
  const first = cleanName(firstName);
  return words.replace(/ \{first\}/g, first ? " " + first : "").replace("{apply}", applicationUrl).replace("{book}", bookUrl).replace("{save}", savingsUrl).replace("{fit}", high ? usd(high.fit) : "");
}

const gsmBasic = new Set(Array.from("@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà"));
const gsmExtended = new Set(Array.from("^{}\\[~]|€\f"));

export function dpaReadinessSmsSegments(body) {
  const chars = Array.from(body);
  const unicode = chars.some(char => !gsmBasic.has(char) && !gsmExtended.has(char));
  const units = unicode ? body.length : chars.reduce((count, char) => count + (gsmExtended.has(char) ? 2 : 1), 0);
  const limit = unicode ? 70 : 160;
  return { encoding: unicode ? "UCS-2" : "GSM-7", units, segments: units <= limit ? 1 : Math.ceil(units / (unicode ? 67 : 153)) };
}
