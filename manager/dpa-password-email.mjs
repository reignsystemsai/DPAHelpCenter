// The "create your password" email. It gets them back in, and reminds them what they're coming back for.
import { COMPANY_LEGAL, COMPANY_LICENSE, LIT_STYLE, lit } from "./specialist-signature.mjs";
const N = "#021124", R = "#D22630", M = "#52617c", S = "Inter,'Helvetica Neue',Arial,sans-serif";
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const safe = v => { try { const u = new URL(v); return u.protocol === "https:" && !u.username && !u.password ? u.href : ""; } catch { return ""; } };
export function renderPasswordEmail({ firstName, florida, url, address, unsubscribeUrl, photo = "https://www.dpahelpcenter.com/assets/florida-home-email.jpg" }) {
  const go = safe(url), unsub = safe(unsubscribeUrl);
  if (!go || !unsub || !address?.trim()) throw new Error("Password email needs a link, an address and an unsubscribe link");
  const name = /^[\p{L}\p{M}’' -]{1,40}$/u.test(firstName || "") ? String(firstName).trim() : "";
  const subject = `${name ? name + ", your" : "Your"} future front door is waiting. Create your password`;
  const title = `${name ? name + ", picture" : "Picture"} the day you get your keys.`;
  const why = ["You started this for a reason. A place that’s yours. Your own front door. No more paying someone else’s mortgage.", "You’re closer than you think. Create your password and pick up right where you left off."];
  const get = [florida ? "Get up to $35K DPA" : "Get DPA help", "Get pre-approved", "See my home price", "Join community"];
  const button = t => `<a class="go" href="${esc(go)}" style="display:inline-block;background:${R} linear-gradient(${R},${R});color:#ffffff;text-decoration:none;font:800 18px/1 ${S};padding:20px 32px;border-radius:8px">${lit(t)}</a>`;
  const cell = t => `<td style="padding:7px 0;font:700 17px/1.3 ${S};color:#ffffff"><span style="display:inline-block;width:20px;height:20px;border-radius:50%;background:${R};color:#ffffff;font:800 12px/20px ${S};text-align:center;margin-right:8px">&#10003;</span>${esc(t)}</td>`;
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(subject)}</title>
<style>.go{transition:background .2s,box-shadow .2s}.go:hover{background:#B81E27!important;box-shadow:0 10px 26px rgba(210,38,48,.4)!important}@media only screen and (max-width:480px){.wrap{padding:0!important}.card{border-radius:0!important}.in{padding:26px 22px!important}.top{padding-top:${florida ? 8 : 26}px!important}.big{font-size:32px!important}}</style>${LIT_STYLE}</head>
<body class="body" style="margin:0;padding:0;background:#EFF5FF">
<div style="display:none;max-height:0;overflow:hidden">Create your password and pick up right where you left off.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#EFF5FF"><tr><td class="wrap" align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="card" style="max-width:600px;background:#ffffff;border-radius:10px;overflow:hidden">
<tr><td style="background:${N};padding:20px 26px"><img src="https://www.dpahelpcenter.com/assets/logo/dpa-help-center-navy-tile.png" alt="DPA HELP CENTER" width="112" height="63" style="display:block;border:0;color:#ffffff;font:800 16px/1.2 Arial,sans-serif"></td></tr>
${florida ? `<tr><td><img src="${esc(photo)}" alt="A Florida home with palm trees" width="600" style="display:block;width:100%;height:auto;border:0"></td></tr>` : ""}
<tr><td class="in top" style="padding:${florida ? 10 : 34}px 40px 30px;font-family:${S};color:${N}">
 <h1 class="big" style="margin:0 0 16px;font:800 38px/1.1 ${S};letter-spacing:-.03em;color:${N}">${esc(title)}</h1>
 ${why.map(p => `<p style="margin:0 0 14px;font:400 17px/1.55 ${S};color:${N}">${esc(p)}</p>`).join("")}
 <div style="padding:12px 0 6px">${button("Create my password &rarr;")}</div>
</td></tr>
<tr><td class="in" style="background:${N};padding:28px 40px;font-family:${S}">
 <div style="font:800 21px/1.25 ${S};letter-spacing:-.02em;color:#ffffff;margin-bottom:10px">Here&rsquo;s what&rsquo;s waiting inside.</div>
 <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${get.map(t => `<tr>${cell(t)}</tr>`).join("")}</table>
</td></tr>
<tr><td class="in" style="padding:30px 40px;font-family:${S};text-align:center">
 <div style="font:800 24px/1.25 ${S};letter-spacing:-.02em;color:${N}">It&rsquo;s not where you start.<br><span style="color:${R}">It&rsquo;s how you finish.</span></div>
 <p style="margin:12px 0 0;font:400 16px/1.5 ${S};color:${M}">And we&rsquo;re with you every step of the way.<br>Questions? Call <a href="tel:+18333028953" style="color:${N};font-weight:700;text-decoration:none">1-833-302-8953</a></p>
</td></tr></table>
<div style="max-width:560px;padding:18px 22px;font:12px/1.6 ${S};color:#5B6A8E;text-align:center">This link works once. Didn&rsquo;t ask for it? You can ignore this email, and nothing changes.<br>Not an approval. Amounts are for those who qualify.<br>${COMPANY_LEGAL}<br>${COMPANY_LICENSE}<br>${esc(address)} &middot; <a href="${esc(unsub)}" style="color:#5B6A8E">Unsubscribe</a> &middot; <a href="https://www.dpahelpcenter.com/privacy/" style="color:#5B6A8E">Privacy</a></div>
</td></tr></table></body></html>`;
  const text = [title, ...why, "Create my password: " + go, "Here’s what’s waiting inside:\n" + get.map(t => "- " + t).join("\n"), "It’s not where you start. It’s how you finish. And we’re with you every step of the way.", "Questions? Call 1-833-302-8953.",
    "This link works once. Didn’t ask for it? You can ignore this email, and nothing changes. Not an approval. Amounts are for those who qualify.", COMPANY_LEGAL + "\n" + COMPANY_LICENSE, address, "Unsubscribe: " + unsub].join("\n\n");
  return { subject, html, text };
}
