// The one-time "Need help filing your taxes?" message. One tap sends the request, the same as the button in the tax emails.
import { SPECIALIST_LINES } from "./specialist-signature.mjs";
import { renderDpaEmail, dpaEmailButton, dpaEmailParagraphs } from "./dpa-email-brand.mjs";
export const blastSubject = "Need help filing your taxes?";
const before = "Lenders usually want your last two years of tax returns. A missing return can hold up your loan, even when everything else is ready.\n\nIf you’re behind on a year, or you want help with your next return, we can connect you with one of our preferred affiliate tax professionals.\n\nTap the button once. We’ll share your name and number, and they’ll reach out to you.";
export const blastEmail = ({ first, link, address, business, nmls, unsubscribeUrl }) => renderDpaEmail({
  title: blastSubject, preheader: "One tap and we’ll connect you.", business, address, nmls, unsubscribeUrl,
  bodyHtml: dpaEmailParagraphs("Hi " + (first || "there") + ",\n\n" + before) + "<div>" + dpaEmailButton("Help me file my taxes", link) + "</div><p>" + SPECIALIST_LINES + "</p>" });
export const blastText = ({ first, link }) => "DPA Help Center: Hi " + (first || "there") + ", need help filing your taxes? Lenders usually want your last two years. Tap once and one of our preferred affiliate tax professionals will reach out to you: " + link + " Reply STOP to opt out.";
