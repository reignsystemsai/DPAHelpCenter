// The same letter look as every other DPA email: company logo and card, no person's name.
import { SPECIALIST_CARD, SPECIALIST_TEXT, COMPANY_LEGAL, COMPANY_LICENSE, LIT_STYLE, lit } from "../../../manager/specialist-signature.mjs";
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const web = u => { const x = new URL(/^https:/.test(u) ? u : "https://" + u); if (x.protocol !== "https:" || !/(^|\.)dpahelpcenter\.com$/.test(x.hostname)) throw Error("Only our own links go in a letter"); return x.href; };
export function renderTrackEmail({ subject, greeting, paragraphs, buttons }, { address, unsubscribeUrl }) {
  if (!address?.trim() || !/^https:/.test(unsubscribeUrl || "")) throw Error("The email needs our address and an unsubscribe link");
  const p = t => `<p style="margin:0 0 18px;white-space:pre-line">${esc(t)}</p>`, links = buttons.map(([l, u]) => [l, web(u)]);
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(subject)}</title>${LIT_STYLE}</head>
<body class="body" style="margin:0;padding:0;background:#FFFFFF"><div style="display:none;max-height:0;overflow:hidden">${esc(paragraphs[0])}</div>
<div style="max-width:560px;margin:0 auto;padding:28px 22px;box-sizing:border-box;font-family:Inter,Arial,sans-serif;font-size:17px;line-height:1.6;color:#021124">
${p(greeting)}${paragraphs.map(p).join("\n")}
${links.length ? `<div style="margin:26px 0 14px">${links.map(([l, u]) => `<a href="${esc(u)}" style="display:inline-block;margin:0 18px 12px 0;background:#D22630 linear-gradient(#D22630,#D22630);color:#FFFFFF;text-decoration:none;font-weight:700;font-size:16px;padding:14px 24px;border-radius:6px">${lit(esc(l))}</a>`).join("")}</div>` : ""}
${SPECIALIST_CARD}
<p style="margin:34px 0 0;font-size:12px;line-height:1.6;color:#5B6A8E">${COMPANY_LEGAL}<br>${COMPANY_LICENSE}<br>${esc(address)} · <a href="${esc(unsubscribeUrl)}" style="color:#5B6A8E">Unsubscribe</a> · <a href="https://www.dpahelpcenter.com/privacy/" style="color:#5B6A8E">Privacy</a></p>
</div></body></html>`;
  return { subject, html, body: paragraphs.join("\n\n"), text: [greeting, ...paragraphs, ...links.map(([l, u]) => `${l}: ${u}`), SPECIALIST_TEXT, COMPANY_LEGAL + "\n" + COMPANY_LICENSE, address, "Unsubscribe: " + unsubscribeUrl].join("\n\n") };
}
