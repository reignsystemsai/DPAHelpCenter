// DPA Help Center first welcome email (v2, Dec 19 2026).
// One goal: book the call. Every link and button opens the lead's booking page.
import { dpaStateOffer } from "./dpa-state-offer.mjs";
import { nextWords } from "./next-step.mjs";
import { LIT_STYLE, lit } from "./specialist-signature.mjs";

const N = "#021124", R = "#D22630", M = "#52617c", LINE = "#DDE4F0";
const SANS = "Inter,'Helvetica Neue',Arial,sans-serif";
const CAL = "https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/dpa-email-assets/calendar.png";
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const safe = v => { try { const u = new URL(v); return u.protocol === "https:" && !u.username && !u.password ? u.href : ""; } catch { return ""; } };
const STATES = { FL: "Florida" };

<<<<<<< HEAD
export function renderWelcomeV2({ firstName, score, state, bookUrl, unsubscribeUrl, subject, nextStep, match, applyUrl }) {
=======
export function renderWelcomeV2({ firstName, score, state, bookUrl, unsubscribeUrl, subject, nextStep, match }) {
>>>>>>> origin/release/network-manager-live
  const book = safe(bookUrl), unsub = safe(unsubscribeUrl);
  if (!book || !unsub) throw new Error("Welcome v2 needs a booking link and an unsubscribe link");
  const pct = Math.max(0, Math.min(100, Number(score) || 0));
  const ready = pct >= 100;
  const name = /^[\p{L}\p{M}’' -]{1,40}$/u.test(firstName || "") ? String(firstName).trim() : "";
  const offer = dpaStateOffer(state);
  const where = STATES[String(state || "").toUpperCase()] || "";
  const sub = ready ? "On reaching 100% readiness." : "On taking your first step toward homeownership.";
  const next = ready ? "See your next step &rarr;" : "See what&rsquo;s left to reach 100% &rarr;";
  const bullets = ready
    ? ["The programs you may qualify for", "How much you could get", "Starting your application together"]
    : ["What you may qualify for", "What&rsquo;s holding your score back", "Your fastest path to 100%"];
  const a = (t, st = "") => `<a href="${esc(book)}" style="color:${R};font-weight:700;text-decoration:none;${st}">${t}</a>`;
  const button = t => `<a href="${esc(book)}" style="display:inline-block;background:${R} linear-gradient(${R},${R});color:#ffffff;text-decoration:none;font:800 15px/1 ${SANS};letter-spacing:.06em;padding:16px 26px;border-radius:4px;white-space:nowrap">${lit(t)}</a>`;
  const money = offer.amount ? `
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="stack"><tr>
   <td valign="middle" style="padding-right:16px">
    <div style="font:800 11px/1 ${SANS};letter-spacing:.2em;color:${R}">GET UP TO</div>
    <div class="money" style="font:900 52px/1 ${SANS};letter-spacing:-.04em;color:${N};margin:6px 0 8px">${esc(offer.amount)}</div>
    <div style="font:400 15px/1.5 ${SANS};color:${M}">toward your down payment / closing costs${where ? " in " + where : ""}. For those who qualify.</div>
   </td>
   <td valign="middle" align="right" class="pad-top">${a("Check your eligibility &rarr;", "font-size:15px;white-space:nowrap")}</td>
  </tr></table>
  <div style="height:1px;background:${LINE};margin:34px 0;font-size:0;line-height:0">&nbsp;</div>` : "";

  // Their PREPHUB score isn't the whole story. Other programs have other rules, and they may be ready for one now.
  const num = (v, top) => { const n = Math.floor(Number(v)); return n > 0 && n <= top ? n : 0; };
  const now = ready ? 0 : num(match?.now, 3), close = ready ? 0 : num(match?.close, 3), cash = now ? num(match?.cash, 50000) : 0;
  const nowWords = now ? `You could be ready for ${now === 1 ? "another program" : now + " other programs"} right now.${cash ? ` That could be up to $${cash.toLocaleString("en-US")} toward your down payment / closing costs.` : ""}` : "";
  const closeWords = close ? `You&rsquo;re close to ${close === 1 ? "1" : close}${now ? " more" : ""} program${close === 1 ? "" : "s"}. We&rsquo;ll show you what&rsquo;s left.` : "";
<<<<<<< HEAD
  const apply = now ? safe(applyUrl) : "";
=======
>>>>>>> origin/release/network-manager-live
  const other = nowWords || closeWords ? `
 <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:26px;background:${N};border-radius:6px"><tr><td style="padding:22px 24px">
  <div style="font:800 11px/1 ${SANS};letter-spacing:.2em;color:#ffffff">THERE&rsquo;S ANOTHER WAY IN</div>
  ${nowWords ? `<div style="font:800 30px/1.15 ${SANS};letter-spacing:-.02em;color:#ffffff;margin:12px 0 6px">100% <span style="font-size:17px;letter-spacing:0">Other program readiness</span></div><div style="font:400 16px/1.5 ${SANS};color:#DCE5F5">${nowWords}</div>` : ""}
  ${closeWords ? `<div style="font:400 16px/1.5 ${SANS};color:#DCE5F5;margin-top:${nowWords ? 10 : 12}px">${closeWords}</div>` : ""}
<<<<<<< HEAD
  ${apply ? `<div style="margin-top:18px"><a href="${esc(apply)}" style="display:inline-block;background:${R} linear-gradient(${R},${R});color:#ffffff;text-decoration:none;font:800 15px/1 ${SANS};letter-spacing:.06em;padding:16px 26px;border-radius:4px;white-space:nowrap">${lit("START MY APPLICATION")}</a></div>` : ""}
=======
  <a href="${esc(book)}" style="display:inline-block;margin-top:14px;color:#ffffff;font:700 15px/1.4 ${SANS};text-decoration:underline">Ask about ${now + close === 1 ? "it" : "them"} on your call &rarr;</a>
>>>>>>> origin/release/network-manager-live
 </td></tr></table>` : "";
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><title>${esc(subject || "DPA Help Center")}</title>
<style>
@media only screen and (max-width:480px){
 .wrap{padding:0!important}.card{border-radius:0!important}.in{padding:28px 22px!important}
 .stack td{display:block!important;width:100%!important;text-align:left!important;padding-right:0!important}
 .pad-top{padding-top:16px!important}
 .pct{font-size:64px!important}.pct-label{display:block!important;padding:8px 0 0!important}
 .big{font-size:32px!important}.why-line{font-size:17px!important;white-space:normal!important}.br{display:inline!important}
 .why{font-size:64px!important;margin-top:22px!important}.money{font-size:44px!important}
 .cal{width:84px!important;height:auto!important}
}
</style>${LIT_STYLE}</head>
<body class="body" style="margin:0;padding:0;background:#EFF5FF">
<div style="display:none;max-height:0;overflow:hidden">You&rsquo;re closer to homeownership than you think. Book your call.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#EFF5FF"><tr><td class="wrap" align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="card" style="max-width:600px;background:#ffffff;border-radius:6px"><tr><td class="in" style="padding:36px 40px;font-family:${SANS};color:${N}">

 <img src="https://www.dpahelpcenter.com/assets/logo/dpa-help-center-email.png" alt="DPA HELP CENTER" width="143" height="87" style="display:block;border:0;color:#021124;font:800 16px/1.2 Arial,sans-serif">
 <div style="height:3px;width:56px;background:${R};margin:14px 0 30px;font-size:0;line-height:0">&nbsp;</div>

 <h1 class="big" style="margin:0;font:800 40px/1.1 ${SANS};letter-spacing:-.025em;color:${N}">Congratulations${name ? ", " + esc(name) : ""} &#127881;</h1>
 <p style="margin:8px 0 28px;font:400 16px/1.45 ${SANS};color:${M}">${sub}</p>

 <table role="presentation" cellpadding="0" cellspacing="0" class="stack"><tr>
  <td valign="middle" style="padding-right:18px"><div class="pct" style="font:900 72px/1 ${SANS};letter-spacing:-.04em;color:${N}">${pct}%</div></td>
  <td valign="middle" class="pct-label">
   <div style="font:700 17px/1.3 ${SANS};color:${N}">Your Readiness Score</div>
   ${!ready && nextStep ? `<div style="font:400 15px/1.4 ${SANS};color:${M};margin:3px 0 4px">Your next step: ${esc(nextWords(nextStep))}</div>` : ""}
   ${a(next, "font-size:14px")}
  </td></tr></table>${other}

 <div style="height:1px;background:${LINE};margin:30px 0 14px;font-size:0;line-height:0">&nbsp;</div>

 <div style="text-align:center;padding:14px 0">
  <div class="why-line" style="font:700 22px/1.3 ${SANS};letter-spacing:-.01em;color:${N}">You&rsquo;re closer to homeownership<span class="br" style="display:none"><br></span> than you think.</div>
  <div class="why-line" style="font:700 22px/1.3 ${SANS};letter-spacing:-.01em;color:${N};margin-top:4px">And we want to tell you</div>
  <div class="why" style="font:900 76px/1 ${SANS};letter-spacing:-.04em;color:${N};margin-top:28px">${a("why", `color:${N};font-weight:900`)}</div>
  <div style="font:700 28px/1 ${SANS};color:${R};margin:6px 0 20px">&darr;</div>
  ${button("BOOK YOUR CALL")}
 </div>

 <div style="height:34px;font-size:0;line-height:0">&nbsp;</div>
 ${money}

 <a href="${esc(book)}" style="float:right;margin:0 0 10px 18px"><img class="cal" src="${CAL}" width="110" height="103" alt="Pick a time" style="display:block;border:0"></a>
 <div style="font:800 11px/1 ${SANS};letter-spacing:.2em;color:${R};margin:2px 0 8px">YOUR CALL</div>
 <div style="font:800 22px/1.25 ${SANS};letter-spacing:-.025em;color:${N};margin:0 0 10px">Fifteen minutes with a DPA specialist</div>
 <table role="presentation" cellpadding="0" cellspacing="0" style="margin-bottom:16px">${bullets.map(t => `<tr><td style="padding:3px 10px 3px 0;color:${R};font-weight:900;vertical-align:top;font-family:${SANS}">&#10003;</td><td style="padding:3px 0;font:400 15px/1.5 ${SANS};color:${N}">${t}</td></tr>`).join("")}</table>
 <div style="font:400 16px/1.5 ${SANS};color:${N};clear:both"><b>Let&rsquo;s talk now.</b> ${a("Pick a time that works for you &rarr;", "white-space:nowrap")}</div>

 <p style="font:400 12px/1.5 ${SANS};color:#7A86A3;margin:28px 0 0">Your readiness score is based on your responses and is not a loan approval. Program availability and qualification requirements vary. Program rules apply.</p>
</td></tr></table>
<div style="padding:18px 22px;font:11px/1.6 ${SANS};color:#5B6A8E;text-align:center">
 <a href="${esc(unsub)}" style="color:#5B6A8E">Unsubscribe</a> &middot; <a href="https://www.dpahelpcenter.com/privacy/" style="color:#5B6A8E">Privacy</a> &middot; <a href="https://www.dpahelpcenter.com/sms-terms/" style="color:#5B6A8E">SMS terms</a>
</div>
</td></tr></table></body></html>`;

  const text = [
    `Congratulations${name ? ", " + name : ""}!`, sub.replace(/&rsquo;/g, "’"),
    `Your Readiness Score: ${pct}%`,
    !ready && nextStep ? "Your next step: " + nextWords(nextStep) : "",
    [nowWords, closeWords].filter(Boolean).join(" ").replace(/&rsquo;/g, "’"),
<<<<<<< HEAD
    apply ? "Start my application: " + apply : "",
=======
>>>>>>> origin/release/network-manager-live
    "You’re closer to homeownership than you think. And we want to tell you why.",
    "Book your call: " + book,
    offer.amount ? `Get up to ${offer.amount} toward your down payment / closing costs${where ? " in " + where : ""}. For those who qualify.` : "",
    "Your call: fifteen minutes with a DPA specialist.",
    ...bullets.map(b => "- " + b.replace(/&rsquo;/g, "’")),
    "Let’s talk now. Pick a time that works for you: " + book,
    "Your readiness score is based on your responses and is not a loan approval. Program availability and qualification requirements vary. Program rules apply.",
    "Unsubscribe: " + unsub
  ].filter(Boolean).join("\n\n");
  return { html, text };
}
