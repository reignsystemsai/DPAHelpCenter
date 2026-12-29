// Every word sent to someone who started the home form and left before their results.
import { SPECIALIST_TEXT } from "../../../manager/specialist-signature.mjs";
import { dpaEmailParagraphs, renderDpaEmail } from "../../../manager/dpa-email-brand.mjs";
export const SITE = "https://www.dpahelpcenter.com";
export const first = (s) => { const n = String(s || "").trim().split(/\s+/)[0].replace(/[^\p{L}'’-]/gu, "").slice(0, 30); return !n ? "there" : n[0].toUpperCase() + (n.length > 2 && n === n.toUpperCase() ? n.slice(1).toLowerCase() : n.slice(1)); };
export const link = (token, texts) => `${SITE}/?finish=${encodeURIComponent(token)}${texts ? "&texts=1" : ""}`;
export const text = (p) => `Hi ${first(p.first)}, it's Doug with DPA Help Center. You're a few questions away from your home buying results. Finish here: ${link(p.token)} Reply STOP to opt out.`;
export function email(p, publisher) {
  const n = first(p.first), next = p.kind === "email_next_day", finish = { label: "Finish my results", url: link(p.token) };
  const actions = next && !p.may_contact ? [finish, { label: "Turn on calls and texts", url: link(p.token, true) }] : [finish];
  const words = next
    ? `Hi ${n},\n\nYour results are still waiting. It's four quick questions, there's no credit check, and you'll see where you stand and what to work on first.\n\nIf now isn't the right time to buy, that's okay too. Your results can still show you what to get ready.${actions[1] ? "\n\nWould a call or text be easier? You can turn those on below." : ""}`
    : `Hi ${n},\n\nYou started your home buying results and you're only a few questions away.\n\nThere's no credit check. Once you finish, you'll see how ready you are and what to work on first.`;
  const title = next ? "Your results are still waiting." : "You're a few questions away.", subject = next ? `${n}, your results are still waiting` : `${n}, you're a few questions away`;
  return { subject, html: renderDpaEmail({ ...publisher, title, preheader: "Four quick questions. No credit check.", eyebrow: "YOUR RESULTS", bodyHtml: dpaEmailParagraphs(words), actions, closing: true }),
    text: `${words}\n\n${actions.map((a) => `${a.label}: ${a.url}`).join("\n")}\n\n${SPECIALIST_TEXT}\n${publisher.address}\nUnsubscribe: ${publisher.unsubscribeUrl}` };
}
