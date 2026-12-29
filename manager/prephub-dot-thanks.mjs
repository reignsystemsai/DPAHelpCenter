import { SPECIALIST_TEXT } from "./specialist-signature.mjs";
import { dpaEmailParagraphs, renderDpaEmail } from "./dpa-email-brand.mjs";
import { nextPrepHubWebinar, PREPHUB_TIME_ZONE } from "./prephub-webinar-schedule.mjs";

const liveDay = new Intl.DateTimeFormat("en-US", {
  timeZone: PREPHUB_TIME_ZONE, weekday: "long", month: "long", day: "numeric",
});
const instagram = "https://www.instagram.com/douglasrthompson/";

export function renderPrepHubDotThanks({firstName, callerId, login, register, now = Date.now(), ...publisher}) {
  const phone = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(callerId ?? "");
  if (!phone || !login || !register) throw Error("Verified Daisy caller ID or required PREPHUB link unavailable");
  const name = String(firstName ?? "").replace(/[\r\n]+/g, " ").trim().slice(0, 100) || "there";
  const caller = phone.slice(1).join("-");
  const date = liveDay.format(nextPrepHubWebinar(now));
  const subject = "Thanks for chatting on Instagram, " + name;
  const message = [
    "Hey " + name + ",",
    "Thanks for taking a minute to chat with us on Instagram. I’m glad we connected. Buying a home can feel like a lot at first, but you can take it one step at a time.",
    "Keep an eye out for emails from DPA Help Center. If Daisy calls, her number will show up as " + caller + ".",
    "Come hang out with us at the next PREPHUB Live on " + date + " at 7:00 PM ET. Bring your questions. You can log in to PREPHUB anytime to pick up where you left off.",
    "And if we’re not already connected, follow us on Instagram.",
    "Talk soon,\n" + SPECIALIST_TEXT,
  ].join("\n\n");
  const actions = [
    {label:"Save my live spot",url:register},
    {label:"Log in to PREPHUB",url:login},
    {label:"Follow us on Instagram",url:instagram},
  ];
  const html = renderDpaEmail({...publisher,title:subject,preheader:"I’m glad we connected. Come hang out at the next PREPHUB Live.",
    eyebrow:"LET’S STAY IN TOUCH",bodyHtml:dpaEmailParagraphs(message),actions});
  const text = message + "\n\n" + actions.map(({label,url})=>label + ": " + url).join("\n") +
    "\n\nUnsubscribe: " + publisher.unsubscribeUrl;
  return {subject,html,text};
}
