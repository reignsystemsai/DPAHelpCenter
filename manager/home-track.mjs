// From a finished application to the keys: every text, email and call, word for word.
// The database decides who gets one and when (20261230260000_home_track.sql). Daisy, the texts, the emails and the Manager all read from here.
export const ROAD = [null, ["New client", "client"], ["Application", "client"], ["Your call", "client"], ["Papers", "client"], ["Lender pre-approval", "lender"], ["Realtor", "realtor"], ["Showings", "client"], ["Contract", "realtor"], ["Escrow deposit", "client"], ["Home inspector", "client"], ["Title company", "title"], ["Home insurance", "client"], ["Appraisal", "lender"], ["Underwriting", "lender"], ["Clear to close", "lender"], ["Closed", "you"]];
// Why someone may be on hold at each step, and what they are asked on the day we check back. The first line is the question for any other reason.
export const HOLDS = [null,
  { ask: "Is now a good time to start your application?", why: { "Asked us to check back": "", "Out of town": "", "Saving up": "How are your savings coming along?" } },
  { ask: "Are you ready to finish your application?", why: { "Getting their paperwork": "Do you have your paperwork now?", "Waiting on a co-borrower": "Is your co-borrower ready?", "Asked us to check back": "" } },
  { ask: "Is this a good week for your call?", why: { "Work schedule": "", "Out of town": "", "Asked us to check back": "" } },
  { ask: "Do you have the rest of your papers now?", why: { "Waiting on a pay stub": "Did your new pay stub come in?", "Waiting on a bank statement": "Did your new bank statement come in?", "Waiting on a W-2 or tax copy": "Did your tax papers come in?" } },
  { ask: "", why: { "Lender is reviewing": "", "Credit score going up": "", "Paying off a debt": "", "Lender asked for more": "" } },
  { ask: "Are you ready to meet your realtor and see homes?", why: { "Lease isn’t up yet": "", "Out of town": "", "Asked us to check back": "" } },
  { ask: "Do you want to see homes this week?", why: { "Lease isn’t up yet": "", "Changed their area or price": "", "Asked us to check back": "" } },
  { ask: "", why: { "Seller is reviewing": "", "Negotiating terms": "" } },
  { ask: "Did you send your escrow deposit?", why: { "Moving money between accounts": "Did the money come through for your deposit?", "Waiting on a gift": "Did the gift money come through for your deposit?" } },
  { ask: "Did your inspection report come in?", why: { "Inspection is booked": "How did your home inspection go?", "Waiting on the report": "" } },
  { ask: "", why: { "Title is searching": "", "Clearing a lien": "", "Waiting on the seller": "" } },
  { ask: "Did you pick your home insurance?", why: { "Comparing quotes": "", "Waiting on the inspection": "" } },
  { ask: "", why: { "Appraiser is scheduled": "", "Waiting on the report": "" } },
  { ask: "Do you have what the lender asked for now?", why: { "Waiting on a document": "", "Lender is reviewing": "" } },
  { ask: "", why: { "Closing date moved": "", "Fixing a number": "" } }, null];
const asked = d => HOLDS[d.step]?.why[d.reason] || HOLDS[d.step]?.ask || "Is now a good time to pick this back up?";
const WAITING = "Waiting on something? Text me what it is and when to check back, and I’ll hold everything until then.";
const day = v => v ? new Date(String(v).slice(0, 10) + "T12:00:00Z").toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric" }) : "";
const et = (v, o) => new Date(v).toLocaleString("en-US", { timeZone: "America/New_York", ...o });
const hour = v => et(v, { hour: "numeric", minute: "2-digit" }).replace(":00", "");
const when = d => d?.at ? et(d.at, { weekday: "long", month: "long", day: "numeric" }) + " at " + hour(d.at) : day(d?.day);
const realtor = x => x.in_house || !x.realtor ? "" : String(x.realtor).trim().split(/\s+/)[0], your = x => "your realtor" + (realtor(x) ? ", " + realtor(x) : ""), who = x => realtor(x) || "your realtor", Who = x => realtor(x) || "Your realtor";
const phone = p => String(p || "").replace(/^(\d{3})(\d{3})(\d{4})$/, "($1) $2-$3");
const list = a => a.length < 3 ? a.join(" and ") : a.slice(0, -1).join(", ") + " and " + a.at(-1);
const left = x => (x.papers || []).filter(p => !p.done).map(p => /^(W-|\d)/.test(p.label) ? p.label : p.label[0].toLowerCase() + p.label.slice(1)), page = x => x.home ? "\n\nEverything is on your page:\n" + x.home : "";
const HOLD = "Until you close, please don’t open new credit, finance a car or change jobs.";
const WIRE = "Before you send money, call the title company at a number you know is theirs. Never use wire instructions from an email or text.";
// Client texts. x is the client's file, d is what this message is about, and links are filled in by the sender.
export const TEXTS = {
  book2: x => ["Your call is the next step", `Your application is in. The only thing left before we send it to a lender is your call.\n\nPick your time:\n${x.book}`],
  papers1: x => ["What your lender needs", `Good talking with you! Here’s what your lender needs:\n\n${left(x).map(p => "• " + p).join("\n")}\n\nA clear phone photo works. Add them here:\n${x.docs}`],
  papers2: x => ["Your papers", `${left(x).length === (x.papers || []).length ? "We’re ready for your papers" : `We have ${x.papers.length - left(x).length} of your ${x.papers.length} papers`}. We still need your ${list(left(x))}.\n\nAdd them here:\n${x.docs}`],
  papers6: x => ["Your papers", `We still need your ${list(left(x))}. ${WAITING}\n\nAdd them here:\n${x.docs}`],
  papersin: () => ["We have everything", `We have everything we need. Your file is getting ready for the lender.\n\n${HOLD}`],
  approved: x => [null, `Congratulations {first}, you’re pre-approved! 🎉\n\n${x.emails === false ? "" : "Your letter is in your email.\n\n"}${x.meet ? `Your next step is meeting ${your(x)}. Pick your time:\n${x.meet}` : `${realtor(x) ? realtor(x) + ", your realtor," : "Your realtor"} will call you to set up your first showings.`}`],
  meet2: x => ["Time to see homes", x.meet ? `${Who(x)} is ready to show you homes. When can you meet?\n\nPick your time:\n${x.meet}` : `${Who(x)} is ready to show you homes. What day and time work for you? Text me back.`],
  meet4: x => ["Your realtor is ready", `${Who(x)} is ready when you are. ${WAITING}`],
  meetday: (x, d) => ["You’re meeting your realtor today", `You’re meeting ${realtor(x) ? realtor(x) + ", your realtor," : "your realtor"} today at ${hour(d.at)}. See you there!`],
  homes: () => ["How were the homes?", "How were the homes today? Did one stand out? Text me back and let me know."],
  quiet: x => ["Want to see homes this week?", `Want to see homes this week? Text me a day and ${who(x)} will set it up.`],
  contract: x => ["Your offer was accepted!", `Congratulations {first}, your offer was accepted! 🎉${page(x) || "\n\nYour first step is your escrow deposit. We’ll walk you through every step."}`],
  deposit: (x, d) => ["Your escrow deposit", `Your escrow deposit is due ${d.due ? day(d.due) : "soon. Your realtor has the exact date"}.\n\n${WIRE}${page(x)}`],
  deposit2: x => ["Your escrow deposit", `Did you send your escrow deposit?${x.home ? ` If you did, add the receipt here:\n${x.home}` : " Text me back and let me know."}`],
  depositin: () => ["We got your deposit", "Your escrow deposit was received. Next is your home inspection."],
  inspect: (x, d) => ["This week", `${d.insp || d.ins ? `Next up: ${d.insp ? "your home insurance quotes" : "your home inspection"}.` : "Two things to set up this week: your home inspection and your home insurance quotes."}${!d.insp && d.due ? `\n\nYour inspection deadline is ${day(d.due)}.` : ""}${page(x)}`],
  report: (x, d) => ["Your inspection report is in", `Your inspection report is in. Go over it with ${who(x)}${d.due ? ` before ${day(d.due)}` : ""}.`],
  title: () => ["The title company has your contract", "The title company has your contract. They check that the home is free of liens and get your closing papers ready.\n\nThey may call or email you with a few questions. Before you send money, call them at a number you know is theirs. Never use wire instructions from an email or text."],
  title2: () => ["The title company is waiting on you", "The title company is still waiting to hear from you. Give them a call today so your closing stays on time.\n\nNot sure what they need? Text me back."],
  insured: () => ["We got your home insurance", "We got your home insurance. That’s one more thing done!"],
  insure2: () => ["Your home insurance", "How are your home insurance quotes coming? The lender needs your policy before closing.\n\nNeed help finding a company? Text me back."],
  ordered: () => ["Your appraisal is ordered", "Your appraisal is ordered. The lender uses it to confirm what the home is worth. You don’t need to be there."],
  good: () => ["Your appraisal is in", "Good news, your appraisal is in! Your file is going to final review."],
  need: (x, d) => ["The lender needs one thing", `The lender needs one more thing from you: ${d.needs}.\n\nAdd it here:\n${x.docs}`],
  review: () => ["Your file is in final review", "Your file is in final review. There’s nothing you need to do today."],
  clear: (x, d) => ["You’re clear to close!", `{first}, you’re clear to close! 🎉\n\n${when(d) ? `Closing is ${when(d)}.` : "We’ll text you your closing date."}${page(x)}`],
  sign2: () => ["Your Closing Disclosure needs your signature", "Your Closing Disclosure still needs your signature. Please sign it today so your closing date stays on track."],
  wire: () => ["Before you wire your closing funds", `Closing is almost here. ${WIRE}\n\nWe’ll never text or email you new wire instructions.`],
  closed: () => ["Welcome home!", "Welcome home, {first}! 🎉🔑\n\nCongratulations from all of us at DPA Help Center."],
  // Someone who went quiet, someone coming off a hold, and someone who just told us why.
  again: (x, d) => ["Your application", `${d.step === 1 ? "Your application is ready when you are" : "Your application is still open, right where you left it"}. ${WAITING}${x.app ? `\n\n${d.step === 1 ? "Start here" : "Finish here"}:\n${x.app}` : ""}`],
  back: (x, d) => { const l = { 1: x.app, 2: x.app, 3: x.book, 4: x.docs, 9: x.home, 10: x.home, 12: x.home, 14: x.docs }[d.step]; return ["Checking back like we said", `Checking back like we said. ${asked(d)}\n\nYou’re right where you left off${l ? ":\n" + l : "."}`]; },
  held: (x, d) => ["We’ll check back", `Got it. I’ll check back ${day(d.day)}. If anything changes before then, text me.`],
  checkin: () => ["Are you still looking to buy?", "Are you still looking to buy a home? Text me back and we’ll pick up right where you left off."],
  month1: () => ["How’s the new home?", "How’s the new home? Know someone who’s ready to buy? Send them our way:\ndpahelpcenter.com"],
};
export function trackText(key, x, d = {}) {
  const made = TEXTS[key]?.(x, d); if (!made) throw new RangeError("Unknown text: " + key);
  const first = String(x.first || "").trim().split(/\s+/)[0], words = made[1], named = words.includes("{first}");
  return { subject: made[0], body: (named ? words.replace(/(?:^|, | )\{first\}(,?)/g, (m, c) => first ? m.replace("{first}", first) : /^\{/.test(m) ? "" : c) : `Hi${first ? " " + first : ""}, ${/^(Your|You’re|The|We|Good|Two|Next|Closing|How|Want|Time|Did|Do|Are|Is|Checking|Got)\b/.test(words) ? words[0].toLowerCase() + words.slice(1) : words}`).replace(/^\s*(\p{Ll})/u, (m, c) => c.toUpperCase()) };
}
// Letters. A client who never agreed to texts gets the text's own words here.
const LETTERS = {
  book5: x => ["Your application is waiting on one call", ["Your application is in, and it’s waiting on one thing: your call with a DPA specialist.", "On the call, we go over your numbers and what your lender will need. Then your file goes to the lender.", "Pick a time that works for you."], [["Pick my time", x.book]]],
  approved: x => ["{first}, you’re pre-approved! 🎉", ["Congratulations! You’re pre-approved, and your letter is attached. Keep it handy, because your realtor will need it when you make an offer.", x.meet ? `Your next step is meeting ${your(x)}. Pick a time that works for you.` : `Your next step is seeing homes. ${realtor(x) ? realtor(x) + ", your realtor," : "Your realtor"} will call you to set up your first showings.`, HOLD], x.meet ? [["Meet my realtor", x.meet]] : []],
  disclosure: (x, d) => ["Your Closing Disclosure is ready", ["Your Closing Disclosure is ready to look over. It shows your final loan terms, your monthly payment and what you’ll bring to closing. Read it and tell us right away if anything looks different from what you expected.", when(d) ? `Closing is ${when(d)}. Bring your photo ID.` : "Bring your photo ID to closing.", WIRE], x.home ? [["Open my home purchase", x.home]] : []],
  week1: () => ["How’s your first week?", ["You did it. How’s your first week in the new home?", "Reply and tell us how it went, start to finish. We read every one, and it helps us help the next family."], []],
  homestead: () => ["Your homestead exemption is due March 1", ["If this home is your primary residence, you can apply for Florida’s homestead exemption. It can lower your property taxes.", "You apply once, with your county property appraiser. The deadline is March 1.", "It’s free to apply. You’ll need your Florida ID and proof that you live there."], []],
};
const LINKS = { app: "Open my application", book: "Pick my time", docs: "Add my papers", meet: "Meet my realtor", home: "Open my home purchase" };
export function trackLetter(key, x, d = {}) {
  const first = String(x.first || "").trim().split(/\s+/)[0]; let made = LETTERS[key]?.(x, d);
  if (!made) { const t = TEXTS[key]?.(x, d); if (!t) throw new RangeError("Unknown letter: " + key); const urls = Object.keys(LINKS).filter(k => x[k] && t[1].includes(x[k]));
    made = [t[0], urls.reduce((w, k) => w.replace(x[k], ""), t[1]).replace(/Text me what/g, "Reply with what").replace(/, text me\./g, ", reply here.").replace(/left off:\s*(?=\n|$)/g, "left off.").replace(/(?:Start|Finish) here:|If you did, add the receipt here:/g, "").replace(/Text me back/g, "Reply").replace(/Text me a day/g, "Reply with a day").replace(/We’ll text you/g, "We’ll send you").replace(/[^\n.!?]*(?:on your page|here):\s*(?=\n|$)/g, "").split(/\n\n+/).map(p => p.trim()).filter(Boolean), urls.map(k => [LINKS[k], x[k]])]; }
  const name = w => w.replace(/\{first\},? ?/g, (m, at) => first ? m.replace("{first}", first) : "").replace(/^\p{Ll}/u, c => c.toUpperCase());
  return { subject: name(made[0]), greeting: first ? `Hey ${first},` : "Hey there,", paragraphs: made[1].map(name), buttons: made[2] };
}
// To the realtor and to the team. These never go to a client.
export const STAFF = {
  realtor: {
    approved: x => `DPA Help Center: ${x.first} ${x.last || ""} is pre-approved and ready to see homes.\n\n${phone(x.phone)}\n${[x.city, x.price ? "around $" + Number(x.price).toLocaleString("en-US") : ""].filter(Boolean).join(", ")}\n\nCall them within the hour, then tap here:\n${x.called}`,
    called1: x => `DPA Help Center: ${x.first} is still waiting for your call.\n\n${phone(x.phone)}\n\nAlready talked? Tap here:\n${x.called}`,
    time: (x, d) => `DPA Help Center: ${x.first} told Daisy when they can talk or meet: ${d.said}\n\n${phone(x.phone)}`,
    decide: (x, d) => `DPA Help Center: ${x.first}'s inspection deadline is ${day(d.due)}. We don't have their decision yet.\n\n${phone(x.phone)}` },
  owner: {
    calledeod: x => `DPA Help Center: ${x.in_house ? `${x.first} is pre-approved and nobody has marked a call yet.` : `${x.realtor} hasn't called ${x.first} yet.`}\n\n${phone(x.phone)}\n\nCall them${x.in_house ? "" : " or switch realtors"} in the Manager.`,
    stucklender: x => `DPA Help Center: ${x.first} ${x.last || ""} has been with the lender for 2 days with no answer.\n\nCheck on the file, or put it on hold with a date in the Manager.`,
    stuckcontract: x => `DPA Help Center: ${x.first} ${x.last || ""}'s offer was accepted 2 days ago and the signed contract isn't in yet.\n\nCheck with ${x.in_house || !x.realtor ? "the other side" : x.realtor}.`,
    stucktitle: x => `DPA Help Center: Title is still waiting on ${x.first} ${x.last || ""}.\n\n${phone(x.phone)}\n\nCall them or title today.`,
    stuckappraisal: x => `DPA Help Center: ${x.first} ${x.last || ""}'s appraisal was ordered 5 days ago with no results.\n\nCheck with the lender.`,
    stuckneed: (x, d) => `DPA Help Center: The lender still needs this from ${x.first} ${x.last || ""}: ${d.needs}.\n\n${phone(x.phone)}\n\nCall them today.`,
    stucksign: x => `DPA Help Center: ${x.first} ${x.last || ""} hasn't signed the Closing Disclosure. This can move the closing date.\n\n${phone(x.phone)}\n\nCall them now.`,
    back: (x, d) => `DPA Help Center: ${x.first} ${x.last || ""} was on hold until today: ${d.reason}.\n\nStep: ${ROAD[d.step][0]}. Check on it, or set a new date in the Manager.`,
    held: (x, d) => `DPA Help Center: ${x.first} ${x.last || ""} is on hold until ${day(d.day)}: ${d.reason}.\n\nThey told us by text. Change it anytime in the Manager.`,
    expires: (x, d) => `DPA Help Center: ${x.first}'s pre-approval letter is good until ${day(d.day)}. Time to refresh it.`,
    decide: (x, d) => `DPA Help Center: ${x.first}'s inspection deadline is ${day(d.due)} and there's no decision yet.\n\n${phone(x.phone)}` },
};
// Daisy's calls. say: her opening after they answer. goal: what she's there to get done. mail: what she leaves on a voicemail.
export const CALLS = {
  book3: () => ({ say: "Congratulations on finishing your application! Your next step is a call with a DPA specialist to go over your numbers. Can I text you the link to pick your time?", goal: "Get them to pick a time for their call with a DPA specialist. Yes: call text_booking_link. If it says sent: \"It's on its way. Pick the time that works best for you.\" If it can't be sent: ask what day and time work for them, save it with save_note, and say \"I'll have our team set that up and call you.\" Not now: \"No problem. What's a good day and time to call you back?\"", about: "your application", mail: "Congratulations on finishing your application! Your next step is a call with a DPA specialist to go over your numbers. We sent you the link to pick your time." }),
  papers4: x => ({ say: `We're almost ready to send your file to the lender. We're only missing your ${list(left(x))}. Can you add them now? A clear phone photo works.`, goal: "Get the missing papers added. They open PREPHUB, then My Documents, or tap the link in our last text. If now isn't good, get a day and time to call back with save_callback.", about: "the papers for your lender", mail: `We're only missing your ${list(left(x))}. A clear phone photo works. The link is in your texts.` }),
  approvedcall: x => ({ say: `Congratulations, you're pre-approved! Your letter is in your email. Your next step is ${realtor(x) ? `meeting your realtor, ${realtor(x)}` : "meeting your realtor"}. What day and time work for you?`, goal: "Congratulate them, then get a day and time that works to talk with or meet their realtor. Save it with save_realtor_time, and say the realtor will confirm it.", about: "good news on your application", mail: "I have good news about your application. Check your email and your texts." }),
  meet3: x => ({ say: `You're pre-approved, and ${who(x)} is ready to show you homes. What's a good day to meet?`, goal: "Get a day and time that works to meet their realtor. Save it with save_realtor_time, and say the realtor will confirm it.", about: "seeing homes", mail: "You're pre-approved, and your realtor is ready to show you homes. Text us a day and time that work for you." }),
  homecall: x => ({ say: "I'm checking in on your home search. Do you want to see homes this week, or is there a better time?", goal: `Find out if they want to see homes this week. Yes: get a day and time, and save it with save_note for ${who(x)}.`, about: "your home search", mail: "I'm checking in on your home search. Text us a day that works for you, and we'll set up your showings." }),
  contractcall: (x, d) => ({ say: `Congratulations, your offer was accepted! Your first step is your escrow deposit${d.due ? `, and it's due ${day(d.due)}` : ""}. Do you know how to send it?`, goal: "Congratulate them and make sure they know the escrow deposit is first. They call the title company at a number they know is theirs, never one from an email or text, and ask how to send it.", about: "your offer", mail: "Congratulations on your offer! Your first step is your escrow deposit. Check your texts for what to do." }),
  depositcall: (x, d) => ({ say: `Your escrow deposit is due ${d.due ? "tomorrow, " + day(d.due) : "tomorrow"}, and we don't have the receipt yet. Did you send it?`, goal: "Find out if the deposit was sent. Sent: ask them to add the receipt to their page, and save_note that they said it was sent. Not sent: they should call the title company today, at a number they know is theirs. If something is wrong, offer to connect them with someone right now.", about: "a date on your home purchase", mail: "I'm calling about a date on your home purchase that's coming up tomorrow. Please call us back today." }),
  inspectcall: (x, d) => ({ say: `I'm calling about your home inspection.${d.due ? ` Your deadline is ${day(d.due)}.` : ""} Do you have an inspector set up?`, goal: "Get the inspection set up. They can use any licensed inspector, or ask their realtor for names. Has one: ask what day it is and save_note.", about: "your home inspection", mail: "I'm calling about your home inspection. It has a deadline, so please set it up this week." }),
  insurecall: () => ({ say: "I'm calling about your home insurance. The lender needs it before you can close. Do you have a company picked out?", goal: "Get the home insurance moving. Has a company: ask what day the policy will be ready and save_note. Doesn't: they can use any licensed company, and we can help them find one. save_note if they want help.", about: "your home insurance", mail: "I'm calling about your home insurance. The lender needs it before you can close, so please get it set up this week." }),
  needcall: (x, d) => ({ say: `The lender needs one more thing for your final approval: ${d.needs}. Can you add it today?`, goal: "Get that one item added. They tap the link in our last text. Never read out or ask for numbers from it.", about: "your loan", mail: "The lender needs one more thing for your final approval. The details are in your texts." }),
  lastcall: (x, d) => ({ say: `Closing is ${d.at ? "tomorrow at " + hour(d.at) : "tomorrow"}! Did you do your walk-through, and do you have your photo ID ready?`, goal: "Make sure the walk-through is done and they have their photo ID. Remind them to call the title company, at a number they know is theirs, before they wire any money.", about: "your closing tomorrow", mail: "Closing is tomorrow! Have your photo ID ready, and call the title company at a number you know before you wire any money." }),
};
