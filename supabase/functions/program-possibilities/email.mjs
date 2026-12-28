import { renderDpaEmail, escapeDpaEmail as esc } from "../../../manager/dpa-email-brand.mjs";
// "Programs you may qualify for": sent from the Scenario Desk to a client at 100% ("ready") a 640+ client who is not there yet ("almost"), or a 600 to 639 client ("credit").
const money = n => "$" + Math.round(Number(n)).toLocaleString("en-US");
const day = d => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
export const DISCLAIMER = "These are possibilities, not an approval or a promise of money. Every program is subject to available funds and to you being fully qualified by a lender. Programs, amounts and rules are subject to change at any time.";

/** What we show a client: up to 6 programs with money available, then up to 3 that are closed for now. */
export function pick(programs) {
  return [...programs.filter(p => !p.later).slice(0, 6), ...programs.filter(p => p.later && !programs.some(q => !q.later && q.slug === p.slug)).slice(0, 3)];
}
const HOLD = { dti: "your debt and income", taxes: "your tax returns", job: "your work history", credit: "your credit" };
export function holdingBack(route) {
  const w = String(route || "").split("|").map(r => HOLD[r.replace("_review", "")]).filter(Boolean);
  return w.length > 1 ? w.slice(0, -1).join(", ") + " and " + w.at(-1) : w[0] || "";
}
const note = p => [p.later ? (p.opens_on ? "Expected to open " + day(p.opens_on) : "Closed right now. No opening date yet") : p.funding === "limited" ? "Limited funds" : "",
  p.job ? "For eligible full-time Florida jobs and military or veterans" : "", p.conventional ? "With a conventional loan" : ""].filter(Boolean).join(". ");

export function possibilitiesEmail({ firstName, bucket, score, city, route, programs, stacks = [], at640 = [], applyUrl, bookUrl, prephubUrl, ...publisher }) {
  const list = pick(programs), first = firstName || "there", ready = bucket === "ready", credit = bucket === "credit", hold = holdingBack(route), where = city ? ` in ${city}` : "";
  if (!list.length) throw new Error("No programs to send");
  const subject = credit ? `${first}, your score may already work` : ready ? `${first}, programs you may qualify for` : `${first}, what 100% could open up for you`;
  const intro = credit ? [`Hi ${first},`, `A lot of people think they need a 640 score to get help buying a home. Some programs go down to 600, so I ran your information again.`, `These are down payment / closing costs programs you may qualify for${where} with the score you have now.`]
    : ready
    ? [`Hi ${first},`, `You’re at 100%, so I ran your information against the programs we follow in Florida. These are down payment / closing costs programs you may qualify for${where}.`]
    : [`Hi ${first},`, `You’re at ${score}%, and your credit score is already in the range many programs ask for. ${hold ? `What’s left is ${hold}.` : "There’s a little left to finish."}`,
      `Getting to 100% could be the difference between having access to programs like these${where} and missing them.`];
  const stack = stacks.length ? "Some of these may be used together, which can mean more help. We’ll go over which ones." : "";
  const next = credit ? `${at640.length ? `Getting to 640 could open up more, like ${at640.slice(0, 2).join(" and ")}. ` : ""}Talk with your DPA specialist about whether to move now or raise your score first.`
    : ready ? "The next step is your application. That’s how a lender confirms which of these fit you."
    : "Work with your DPA specialist to get your readiness score up to 100%. That’s the step that puts you in position for these.";
  const actions = credit ? [{ label: "Talk to my DPA specialist", url: bookUrl }, { label: "Work on my score", url: prephubUrl }] : ready ? [{ label: "Finish my application", url: applyUrl }, { label: "Talk to Doug first", url: bookUrl }] : [{ label: "Get me to 100%", url: prephubUrl }, { label: "Talk to my DPA specialist", url: bookUrl }];
  const rows = list.map(p => `<tr><td style="padding:14px 12px 14px 0;border-top:1px solid #DCE5F5"><b style="display:block;font-size:16px;line-height:1.35">${esc(p.name)}</b><span style="font-size:13px;color:#52617C">${esc([p.agency, note(p)].filter(Boolean).join(" · "))}</span></td>
    <td align="right" style="padding:14px 0;border-top:1px solid #DCE5F5;white-space:nowrap;font-size:18px;font-weight:800">${p.amount ? `<span style="display:block;font-size:11px;font-weight:500;color:#52617C">up to</span>${money(p.amount)}` : ""}</td></tr>`).join("");
  const para = t => `<p style="margin:0 0 16px">${esc(t)}</p>`;
  const html = renderDpaEmail({ ...publisher, title: credit ? "Your score may already work." : ready ? "Programs you may qualify for." : "Here’s what 100% could open up.", preheader: credit ? "Some programs start at 600" : ready ? "Based on what you told us" : `You’re at ${score}%. You’re close.`, eyebrow: credit ? "PROGRAMS FROM A 600 SCORE" : ready ? "YOUR PROGRAM POSSIBILITIES" : "WHY 100% MATTERS",
    bodyHtml: intro.map(para).join("") + `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:4px 0 20px;border-bottom:1px solid #DCE5F5">${rows}</table>` + (stack ? para(stack) : "") + para(next),
    actions, closing: "" }).replace(/(<\/div>\s*<\/div>\s*<div style="padding:20px 40px 0)/, `<p style="margin:18px 0 0;font-size:16px">Doug Thompson<br>DPA Help Center</p><p style="margin:22px 0 0;padding:14px 16px;border-radius:12px;background:#EFF5FF;font-size:13px;line-height:1.5;color:#52617C">${esc(DISCLAIMER)}</p>$1`);
  const text = [...intro, list.map(p => `${p.name}${p.amount ? `, up to ${money(p.amount)}` : ""}\n${[p.agency, note(p)].filter(Boolean).join(". ")}`).join("\n\n"), stack, next, ...actions.map(a => `${a.label}: ${a.url}`), "Doug Thompson\nDPA Help Center", DISCLAIMER, `Unsubscribe: ${publisher.unsubscribeUrl}`].filter(Boolean).join("\n\n");
  return { subject, html, text };
}
