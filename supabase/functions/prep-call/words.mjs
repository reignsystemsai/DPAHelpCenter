// The links Daisy sends during a PREPHUB call, and the one-tap permission email. The sender and the tests read them from here.
import { COMPANY_LEGAL, COMPANY_LICENSE, SPECIALIST_CARD, SPECIALIST_TEXT, LIT_STYLE, lit } from "../../../manager/specialist-signature.mjs";
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const safe = v => { try { const u = new URL(v); return u.protocol === "https:" && !u.username && !u.password ? u.href : ""; } catch { return ""; } };
const clean = v => /^[\p{L}\p{M}’' -]{1,40}$/u.test(v || "") ? String(v).trim().split(/\s+/)[0] : "";
export const PAGES = {
  credit: { view: "credit", text: "here's where to upload your credit reports and see what's holding you back", button: "Open my credit", say: "Here’s where to upload your credit reports and see what’s holding your score back." },
  income: { view: "income", text: "here's the DTI calculator we talked about", button: "Open the DTI calculator", say: "Here’s the DTI calculator we talked about. Add your income and your monthly payments, and it shows you where you stand." },
  taxes: { view: "taxes", text: "here's where to upload your tax returns", button: "Open my taxes", say: "Here’s where to upload your tax returns once they’re filed." },
  savings: { view: "savings", text: "here's what to set aside before we take a house off the market", button: "Open Savings & Fees", say: "Here’s what to set aside for your escrow deposit, inspection and appraisal." },
  signin: { view: "", text: "here's PREPHUB", button: "Open PREPHUB", say: "Here’s your own link to PREPHUB. It signs you in, so there’s no password to type." },
  start: { url: "https://www.dpahelpcenter.com/", text: "here's where to start. It takes about 2 minutes", button: "Get started", say: "Here’s where to start. It takes about 2 minutes and shows you where you stand." },
  live: { url: "https://www.dpahelpcenter.com/prephub-live/", text: "here's your link to PREPHUB Live, our free monthly event", button: "Save my seat", say: "Here’s your link to PREPHUB Live, our free monthly event. Bring your questions." },
};
export const linkText = ({ name, page, url }) => `DPA Help Center: Hi ${clean(name) || "there"}, ${PAGES[page].text}: ${url} Reply STOP to opt out.`;
function letter({ subject, preview, name, lines, button, url, address, unsubscribeUrl, small = "" }) {
  const link = safe(url), off = safe(unsubscribeUrl); if (!link || !off || !address?.trim()) throw new Error("This email needs a link, an address and an unsubscribe link");
  const p = t => `<p style="margin:0 0 18px">${esc(t)}</p>`;
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(subject)}</title>${LIT_STYLE}</head>
<body class="body" style="margin:0;padding:0;background:#FFFFFF"><div style="display:none;max-height:0;overflow:hidden">${esc(preview)}</div>
<div style="max-width:560px;margin:0 auto;padding:28px 22px;box-sizing:border-box;font-family:Inter,Arial,sans-serif;font-size:17px;line-height:1.6;color:#021124">
${p("Hi" + (name ? " " + name : "") + ",")}${lines.map(p).join("")}<div style="margin:0 0 24px"><a href="${esc(link)}" style="display:inline-block;background:#D22630 linear-gradient(#D22630,#D22630);color:#FFFFFF;text-decoration:none;font-weight:700;font-size:17px;padding:16px 24px;border-radius:8px">${lit(esc(button))}</a></div>
${small ? p(small) : ""}${SPECIALIST_CARD}
<p style="margin:30px 0 0;font-size:12px;line-height:1.6;color:#5B6A8E">${COMPANY_LEGAL}<br>${COMPANY_LICENSE}<br>${esc(address)} · <a href="${esc(off)}" style="color:#5B6A8E">Unsubscribe</a></p></div></body></html>`;
  return { subject, html, text: ["Hi" + (name ? " " + name : "") + ",", ...lines, button + ": " + link, small, SPECIALIST_TEXT, COMPANY_LEGAL, COMPANY_LICENSE, address, "Unsubscribe: " + off].filter(Boolean).join("\n\n") };
}
export const pageEmail = ({ firstName, page, now = new Date(), ...o }) => { const g = PAGES[page], name = clean(firstName), at = now.toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" }).replace(/\s/g, " ");
  return letter({ ...o, name, subject: `${name ? name + ", your" : "Your"} link from our call (${at})`, preview: g.say, lines: [g.say], button: g.button, small: "Questions? Reply to this email or call (833)\u00a0302-8953." }); };
export const when = at => { const f = o => new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", ...o }).format(new Date(at)); return f({ weekday: "long", month: "long", day: "numeric" }) + " at " + f({ hour: "numeric", minute: "2-digit" }).replace(":00", "").replace(/\s/g, " ") + " Eastern"; };
export const askEmail = ({ firstName, at, ...o }) => { const name = clean(firstName);
  return letter({ ...o, name, subject: `${name ? name + ", c" : "C"}an Daisy make your call?`, preview: "One tap and you're set for " + when(at) + ".", lines: [`Your call with us is set for ${when(at)}.`, "Daisy, our virtual assistant, can call you right on time. She’ll go over what’s holding you back and your next step. We just need your okay first."], button: "Yes, Daisy can call me",
    small: "Prefer a person? No problem. Reply to this email and we’ll set it up." }); };
