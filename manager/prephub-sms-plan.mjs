import { nextWords, nextPage, scoreText } from "./next-step.mjs";
const host = "https://www.dpahelpcenter.com";
export const smsLinks = {
  prephub: host + "/prephub/",
  application: host + "/application/",
  registration: host + "/webinar/prephub-live/",
};
export const smsSteps = [
  ["welcome","new","Right after signup", "Hi {first_name}, welcome to PREPHUB. Get prepared to be matched to a program: {prephub_link}"],
  ["missed","new","10 minutes after Daisy gets no answer or voicemail", "Hi {first_name}, Daisy from Doug's team just tried you. Your match plan is waiting: {prephub_link}. Call 1-833-302-8953 or text back anytime."],
  ["login_2","new","Day 2 · only before first login", "Hi {first_name}, {score_line}. See what's left: {prephub_link}"],
  ["login_4","new","Day 4 · only before first login", "Hi {first_name}, your next step to being matched is {next_step}. PREPHUB shows you what to do first: {step_link}"],
  ["login_7","new","Day 7 · only before first login", "Hi {first_name}, down payment money runs out, and it goes to the people who are prepared. Open your match plan today: {prephub_link}"],
  ["login_14","new","Day 14 · last login reminder", "Hi {first_name}, still want to buy a home? Your match plan is saved. Pick up here: {prephub_link}"],
  ...[7,14,30].map(day=>["step_"+day,"engaged","Day "+day+" on the same step", "Hi {first_name}, you're {score}% prepared to be matched. Next: {section}. Pick up here: {prephub_link}"]),
  ["ready","ready","When a PREPHUB lead reaches 100%", "Hi {first_name}, you're at 100% and ready to be matched! Next: your documents, then your fees: {prephub_link}"],
  ["dpa_start","ready","Signup at 100% or entry to the DPA track", "Hi {first_name}, you're prepared to be matched. Start your application here: {application_link}"],
  ["dpa_resume","applied","Application saved and unfinished after 3 days", "Hi {first_name}, your application is saved. Finish it here: {application_link}"],
  ["callback","callback","After a callback from the verified voice number is scheduled", "Hi {first_name}, you asked for a callback. Doug's team will call you {day_time} from 689-268-1400."],
  ["transfer","callback","Transfer did not connect and a same-day Doug callback is assigned", "Hi {first_name}, sorry we missed each other. Doug will call you back today."],
  ["live_registered","live","At registration", "You're registered for PREPHUB Live with Doug, Tue {date} at 7 PM ET. Link: {live_link}"],
  ["live_day","live","Day before", "PREPHUB Live with Doug is tomorrow at 7 PM ET. Bring your questions: {live_link}"],
  ["live_hour","live","1 hour before", "PREPHUB Live starts in 1 hour (7 PM ET): {live_link}"],
  ["live_start","live","At start", "We're live now! Join here: {live_link}"],
  ["live_replay","live","Next day if they didn’t attend and a replay is available", "Missed PREPHUB Live? Watch the replay: {replay_link}"],
];
// People whose next step is taxes get these in place of the general day 7, 14 and 30 texts.
export const taxSmsSteps = [
  ["tax_step_7","engaged","7 quiet days", "Hi {first_name}, taxes is your next step. Put your last two tax returns in PREPHUB here: {tax_link}"],
  ["tax_step_14","engaged","14 quiet days", "Hi {first_name}, still need to file your taxes? Tap here and we'll connect you with one of our preferred tax professionals: {tax_help_link}"],
  ["tax_step_30","engaged","30 quiet days", "Hi {first_name}, down payment money runs out. Don't let your taxes hold up your match. Pick up where you left off: {tax_link}"],
];
// The same for people working on their income and debts, or their work history.
export const incomeSmsSteps = [
  ["income_step_7","engaged","7 quiet days", "Hi {first_name}, a lender will ask what you make and what you owe. Put your numbers in the calculator and see where you stand: {income_link}"],
  ["income_step_14","engaged","14 quiet days", "Hi {first_name}, want to know how much house fits your budget? If you're buying with somebody, add their income too: {income_link}"],
  ["income_step_30","engaged","30 quiet days", "Hi {first_name}, the last Hometown Heroes round was gone in about six months. Get your income done now, so you can be matched in the next one: {income_link}"],
  ["job_step_7","engaged","7 quiet days", "Hi {first_name}, your work history is next. Start with the job you have today. It takes a few minutes: {job_link}"],
  ["job_step_14","engaged","14 quiet days", "Hi {first_name}, changed jobs or went 1099? That doesn't automatically stop you. Put your dates in here: {job_link}"],
  ["job_step_30","engaged","30 quiet days", "Hi {first_name}, the last Hometown Heroes round was gone in about six months. Get your work history done now, so you can be matched in the next one: {job_link}"],
];
const STEP_SETS = { taxes: "tax_", dti: "income_", income: "income_", job: "job_", employment: "job_" };
export const stepTextKey = (kind, section) => /^step_(?:7|14|30)$/.test(kind) && STEP_SETS[section] ? STEP_SETS[section]+kind : kind;
const byKey=new Map([...smsSteps,...taxSmsSteps,...incomeSmsSteps].map(step=>[step[0],step[3]]));
export const approvedSmsFormat = body => "DPA Help Center: "+String(body).trim()+" Reply STOP to opt out.";
export function renderSmsStep(key,context={}) {
  const copy=byKey.get(key);
  if(!copy)throw Error("Unknown PREPHUB SMS step");
  const values={prephub_link:smsLinks.prephub,tax_link:smsLinks.prephub+"?view=taxes",income_link:smsLinks.prephub+"?view=income",job_link:smsLinks.prephub+"?view=employment",tax_help_link:smsLinks.prephub+"?view=taxes&tax_help=1",application_link:smsLinks.application,
    step_link:smsLinks.prephub+"?view="+nextPage(context.step_key),next_step:nextWords(context.step_key),score_line:scoreText(context.score),...context};
  return approvedSmsFormat(copy.replace(/\{([a-z_]+)\}/g,(match,token)=>{
    const value=values[token];
    if(value==null||value==="")return match;
    if(token.endsWith("_link")){
      const url=new URL(value);
      if(url.origin!==host||url.username||url.password)throw Error("Invalid PREPHUB SMS link");
    }
    return String(value);
  }));
}
