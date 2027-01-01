// "You have 6 things left." The friendly reminder for anyone who stopped with questions in their PREPHUB.
import { SPECIALIST_LINES } from "./specialist-signature.mjs";
import { renderDpaEmail, dpaEmailButton, dpaEmailParagraphs } from "./dpa-email-brand.mjs";
const things = n => n === 1 ? "1 thing left" : n + " things left", each = n => n === 1 ? "Finishing it helps you get closer to your pre-approval." : "Each one you finish helps you get closer to your pre-approval.";
export const reminderSubject = ({ n }) => "You have " + things(n) + " in PREPHUB";
export const reminderEmail = ({ first, n, link, address, business, nmls, unsubscribeUrl }) => renderDpaEmail({
  title: reminderSubject({ n }), preheader: "Pick up where you left off.", business, address, nmls, unsubscribeUrl,
  bodyHtml: dpaEmailParagraphs("Hi " + (first || "there") + ",\n\nJust a friendly reminder from DPA Help Center. You have " + things(n) + " to work on in PREPHUB.\n\n" + each(n) + " Pick up where you left off, and we’ll help you along the way.") + "<div>" + dpaEmailButton("Finish my questions", link) + "</div><p>" + SPECIALIST_LINES + "</p>" });
export const reminderText = ({ first, n, link }) => "DPA Help Center: Hi " + (first || "there") + ", just a friendly reminder. You have " + things(n) + " to work on in PREPHUB. " + each(n) + " Pick up where you left off: " + link + " Reply STOP to opt out.";
