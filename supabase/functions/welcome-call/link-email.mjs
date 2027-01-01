// The application link Daisy sends while someone is on the phone with her. Short, so it is easy to spot at the top of their email.
import { COMPANY_LEGAL, COMPANY_LICENSE, SPECIALIST_CARD, SPECIALIST_TEXT, LIT_STYLE, lit } from "../../../manager/specialist-signature.mjs";
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const safe = v => { try { const u = new URL(v); return u.protocol === "https:" && !u.username && !u.password ? u.href : ""; } catch { return ""; } };
export function linkEmail({ firstName, url, address, unsubscribeUrl, now = new Date() }) {
  const link = safe(url), off = safe(unsubscribeUrl), name = /^[\p{L}\p{M}’' -]{1,40}$/u.test(firstName || "") ? String(firstName).trim() : "";
  if (!link || !off || !address?.trim()) throw new Error("The application link email needs a link, an address and an unsubscribe link");
  // The time keeps each one its own email, on top, instead of stacked under an older link.
  const at = now.toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" }).replace(/\s/g, " "), subject = (name ? `${name}, here’s your application link` : "Here’s your application link") + ` (${at})`, foot = COMPANY_LEGAL + "\n" + COMPANY_LICENSE, F = "font-family:Inter,Arial,sans-serif";
  const words = ["Here’s the link we talked about. Your application takes about 5 to 10 minutes, and you don’t need a house picked out.", "If you get stuck, reply to this email or call (833)\u00a0302-8953."], note = "This is not an approval. Programs are subject to availability, change and lender qualification.";
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(subject)}</title>${LIT_STYLE}</head>
<body class="body" style="margin:0;padding:0;background:#FFFFFF"><div style="display:none;max-height:0;overflow:hidden">It takes about 5 to 10 minutes.</div>
<div style="max-width:560px;margin:0 auto;padding:28px 22px;box-sizing:border-box;${F};font-size:17px;line-height:1.6;color:#021124">
<p style="margin:0 0 18px">Hi${name ? " " + esc(name) : ""},</p><p style="margin:0 0 22px">${words[0]}</p>
<div style="margin:0 0 24px"><a href="${esc(link)}" style="display:inline-block;background:#D22630 linear-gradient(#D22630,#D22630);color:#FFFFFF;text-decoration:none;font-weight:700;font-size:17px;padding:16px 24px;border-radius:8px">${lit("Start my application")}</a></div>
<p style="margin:0 0 18px">${words[1]}</p>${SPECIALIST_CARD}
<p style="margin:30px 0 0;font-size:12px;line-height:1.6;color:#5B6A8E">${note}<br>${COMPANY_LEGAL}<br>${COMPANY_LICENSE}<br>${esc(address)} · <a href="${esc(off)}" style="color:#5B6A8E">Unsubscribe</a></p></div></body></html>`;
  return { subject, html, text: [`Hi${name ? " " + name : ""},`, words[0], "Start my application: " + link, words[1], SPECIALIST_TEXT, note, foot, address, "Unsubscribe: " + off].join("\n\n") };
}
