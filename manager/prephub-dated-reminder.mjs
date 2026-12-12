import { dpaEmailParagraphs, renderDpaEmail } from "./dpa-email-brand.mjs";
import { nextPrepHubWebinar, PREPHUB_TIME_ZONE } from "./prephub-webinar-schedule.mjs";

const liveDay = new Intl.DateTimeFormat("en-US", {
  timeZone: PREPHUB_TIME_ZONE, weekday: "long", month: "long", day: "numeric",
});
const questions = [
  [/\b(?:tax|taxes)\b/i, "How’s the tax filing going?"],
  [/\bcredit\b/i, "How’s the credit plan going?"],
  [/\b(?:job|work|employment)\b/i, "How’s the work history coming along?"],
  [/\b(?:income|debt|debts)\b/i, "How’s it going with your income and debts?"],
];

export function reminderTopic(value) {
  return questions.find(([match]) => match.test(String(value ?? "")))?.[1] ?? null;
}

export function renderDatedPrepHubReminder(script, {firstName, followUpSubject, login, register, interest, now = Date.now(), ...publisher}) {
  const question = reminderTopic(followUpSubject);
  if (!question || script?.style !== "dpa_email_brand" || !script?.subject || !script?.body || !login || !register || !interest) {
    throw Error("Reviewed PREPHUB reminder, topic, or required link unavailable");
  }
  const fields = {
    first_name: String(firstName || "there").replace(/[\r\n]+/g, " ").trim().slice(0, 100) || "there",
    follow_up_subject: question,
    next_prephub_live: liveDay.format(nextPrepHubWebinar(now)) + " at 7:00 PM ET",
  };
  const fill = (value) => value.replace(/\{([a-z_]+)\}/g, (_, field) => {
    if (!Object.hasOwn(fields, field)) throw Error("Unknown PREPHUB reminder field");
    return fields[field];
  });
  const subject = fill(script.subject);
  const message = fill(script.body);
  const bodyHtml = dpaEmailParagraphs(message).replace("1-833-302-8953", '<a href="tel:+18333028953">1-833-302-8953</a>');
  const html = renderDpaEmail({...publisher,title:subject,preheader:question,eyebrow:"YOUR NEXT STEP",bodyHtml,actions:[
    {label:"Log in to PREPHUB",url:login},
    {label:"Save my live spot",url:register},
    {label:"I’m interested",url:interest},
  ]});
  const text = message + "\n\nLog in to PREPHUB: " + login + "\nSave my live spot: " + register +
    "\nI’m interested: " + interest + "\n\nUnsubscribe: " + publisher.unsubscribeUrl;
  return {subject,html,text};
}
