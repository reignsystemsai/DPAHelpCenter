export const INSTAGRAM = "https://www.instagram.com/douglasrthompson/";
const highlight = id => "https://www.instagram.com/stories/highlights/" + id + "/";
const PREPHUB = highlight("17928578454446765");
const FL = highlight("18122212864960887");
const GA = highlight("18142789264523778");
const TESTIMONIES = highlight("18056056084730321");
const FINISH_REEL = "https://www.instagram.com/reel/DgbuMNQxFR2/";
const APPLICATION_REEL = "https://www.instagram.com/reel/Dgb3AwNxzg7/";
const ASSISTANCE = {
  FL: "up to $35,000 toward your down payment / closing costs",
  GA: "up to $12,500 toward your down payment / closing costs",
  neutral: "up to $35,000 in Florida and up to $12,500 in Georgia"
};
const SECTION_NAMES = new Map([
  ["credit","Credit"],["dti","Income & Debts"],["job","Work History"],["taxes","Taxes"],
  ["documents","My Documents"],["savings","Savings & Fees"]
]);

export function nurtureLeadContext(lead) {
  return {
    first:lead.first_name?.trim(), state:lead.nurture_state,
    score:lead.current_readiness_score,
    section:SECTION_NAMES.get(lead.next_section)||"your next section"
  };
}

const TRUST = highlight("18022468886254249");

export const templates = {
  welcome: ["Welcome to PrepHub", "Watch my two-minute video and see where to start.", "I’m Doug Thompson. I made a short video to show you how PrepHub works. Watch it, then log in and find your first step. If you’re new to down payment / closing costs assistance, my Instagram highlights are a good place to learn what to look for."],
  "day-2": ["Got two minutes for your homebuying plan?", "Here’s the short PrepHub video I sent.", "If you haven’t had a chance to watch the video, here it is again. It shows where to find your plan and what to do first. Start with one item you can get done today."],
  "day-5": ["I’ll show you where to start in PrepHub", "Find your first task and see how to work through it.", "Open your plan, look for the first unfinished section, and use the tools there. Have a document ready? Upload it directly in PrepHub so it’s there when you need it."],
  "day-14": ["One step closer to buying a home", "Open your plan and pick one task for this week.", "I know life gets busy. Give yourself a few minutes this week to open PrepHub and pick one thing you can finish. My short video will help you get started again."],
  "day-21": ["Your documents have a home in PrepHub", "Start with one document you already have.", "Open My Documents and start with the item you already have handy. You can come back for the rest. If a task is holding you up, tap Get help with my plan and tell my team where you’re stuck."],
  "day-30": ["Still planning to buy? I’m here to help", "Your PrepHub plan is there when you’re ready.", "If buying is still on your list, open your plan and see what’s next. Watch the video for a quick refresher, or tap Get help with my plan if you want my team to walk through it with you."],
  monthly: ["How’s your homebuying plan coming along?", "Take a fresh look at your next step in PrepHub.", "A lot can change in a month. If your income, savings, or timeline changed, take a look at your plan and update anything that’s new. I’ve included a short video to help you get back into it."],
  "welcome-back": ["Your PrepHub plan is still here", "Watch a quick refresher and pick up where you left off.", "I wanted to check in and leave you with something useful. My short video shows how to get back into PrepHub. Your plan is ready for you whenever you have time to pick it up."],
  engaged: ["Here’s your next step in PrepHub", "Use the tools in your next section to keep moving.", "Your PrepHub score is {{score}}%. Open {{section}} and work on the first item that’s still waiting. Watch the video if you’d like me to walk you through it."],
  completed: ["You moved up in PrepHub", "See your updated score and the next section to work on.", "You finished a section. Your PrepHub score is now {{score}}%. Take a minute to look at {{section}}, then pick the next item you can finish."],
  "almost-ready": ["You’re almost there", "See what happens when you reach 100% in PrepHub.", "You’ve put real work into your plan. Watch my video to see what happens at 100%, then go back to PrepHub and finish the last few items."],
  ready: ["You reached 100% in PrepHub", "Watch my down payment assistance webinar and see what’s next.", "You reached 100% on your PrepHub checklist. Now watch my DPA webinar. I’ll show you how we talk through down payment / closing costs assistance and what to have handy when we connect."],
  application: ["You started your application", "Pick up where you left off and stay connected.", "I’m glad you got started. You can return to your application when you’re ready. If you’d like, follow me on Instagram for the next homebuying walkthrough."]
};

export function templateKey(step) {
  if (step.startsWith("month-email-")) return "monthly";
  if (step.startsWith("completed-")) return "completed";
  if (step.startsWith("engaged-")) return "engaged";
  return step;
}

const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[char]);
export function httpsUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : "";
  } catch { return ""; }
}

export function renderNurtureEmail(key, context, override = {}) {
  const defaults = templates[key];
  if (!defaults) throw Error("Unknown nurture template");
  const fill = value => value.replace(/{{(first|score|section)}}/g,(_,token)=>String(context[token] ?? ""));
  const state = context.state === "FL" || context.state === "GA" ? context.state : "neutral";
  const assistance = ["welcome","ready"].includes(key) ? `Available assistance: ${ASSISTANCE[state]}, for those who qualify, program rules apply.` : "";
  const subject = fill(override.subject || defaults[0]);
  const preheader = fill(override.preheader || defaults[1]);
  const body = fill(override.body || defaults[2]);
  const action = (label,url) => httpsUrl(url) ? `<a href="${esc(httpsUrl(url))}">${esc(label)}</a>` : "";
  const stageLinks = [];
  if (["new","engaged"].includes(context.stage)) stageLinks.push(action("Watch the PrepHub highlight", PREPHUB));
  if (state !== "GA") stageLinks.push(action("Florida highlight",FL));
  if (state !== "FL") stageLinks.push(action("Georgia highlight",GA));
  if (key === "welcome") stageLinks.push(action("Scam v. Real highlight",TRUST));
  if (key === "ready") stageLinks.push(action("Read buyer stories",TESTIMONIES));
  const main = action("Watch the video",context.video);
  const milestone = ["completed","almost-ready","ready"].includes(key);
  return {subject, preheader, body, html:`
    <div style="font-family:Arial,sans-serif;max-width:580px;margin:0 auto;padding:24px;color:#16264d;line-height:1.55">
    <div style="display:none;max-height:0;overflow:hidden">${esc(preheader)}</div>
    <div style="font-size:12px;letter-spacing:2px;font-weight:bold">DPA HELP CENTER</div>
    <p>Hi ${esc(context.first || "there")},</p><p>${esc(body).replace(/\n/g,"<br>")}</p>
    ${assistance ? `<p>${esc(assistance)}</p>` : ""}
    ${main ? `<p style="background:#edf2fb;padding:16px;font-weight:bold">${main}</p>` : ""}
    ${key === "application" ? `<p>If you’d like, ${action("comment APPLICATION on my pinned Reel 03 · Watch. Work. Win.",APPLICATION_REEL)}</p>` : ""}
    ${milestone ? `<p>${key === "ready" ? "You finished PrepHub." : "Done?"} ${action("Comment FINISH on my pinned Reel 02 · Invited to PrepHub?",FINISH_REEL)}</p>` : ""}
    ${milestone && main ? "<p>Share this video with a friend who wants to buy a home.</p>" : ""}
    <p>${action(key === "application" ? "Return to your application" : "Log in to PrepHub",context.login)}</p>
    <p>Doug Thompson<br>DPA Help Center</p>
    <p>${[action("Follow me on Instagram",INSTAGRAM),...stageLinks,action("Pinned video",context.pinned)].filter(Boolean).join(" · ")}</p>
    <p style="font-size:12px">${esc(context.business || "DPA Help Center")} · NMLS #1577487 · Equal Housing Opportunity<br>${esc(context.address)}</p>
    <p style="font-size:12px">${action("Unsubscribe",context.unsubscribe)}</p></div>`};
}
