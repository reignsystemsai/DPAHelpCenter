import assert from "node:assert/strict";
import test from "node:test";
import { templates, renderNurtureEmail } from "../manager/nurture-templates.mjs";
import { renderDpaAuditEmail } from "../manager/dpa-email-brand.mjs";
import { blastEmail } from "../manager/tax-blast.mjs";
import { renderPrepHubDotThanks } from "../manager/prephub-dot-thanks.mjs";
import { preparationEmailHtml, preparationEmailText } from "../manager/prephub-plan-email.mjs";
import { soonMail, movedMessage, answerMail } from "../manager/call-words.mjs";
import { renderLivePiece, liveCalendar } from "../webinar/prephub-live/templates.mjs";
import { EVENT } from "../manager/event-track.mjs";
import { welcomeEmail } from "../supabase/functions/bdm/welcome.mjs";
import { readFileSync, readdirSync } from "node:fs";
const pub = { address: "Example address", unsubscribeUrl: "https://www.dpahelpcenter.com/unsubscribe/", business: "DPA Help Center", nmls: "1" }, u = "https://www.dpahelpcenter.com/x";
// The Instagram address itself is the account's name, so only what a person reads is checked.
const clean = (name, ...parts) => { const seen = parts.join("\n").replace(/https:\/\/www\.instagram\.com\/douglasrthompson\/?/g, ""); assert.doesNotMatch(seen, /doug|thompson|689-268/i, name); };
test("no email to anyone carries the owner's name, face or line", () => {
  let tried = 0, skipped = 0;
  for (const k of Object.keys(templates)) { let e; tried++; try { e = renderNurtureEmail(k, { ...pub, first: "Maria", state: "FL", stage: "new", unsubscribe: pub.unsubscribeUrl, login: u, video: u, applicationURL: u, callUrl: u }); } catch { skipped++; continue; } clean(k, e.subject, e.html, e.text || ""); }
  assert.ok(tried - skipped >= tried * 0.8, `${skipped} of ${tried} not rendered`);
  clean("audit", renderDpaAuditEmail("next", { ...pub, firstName: "Maria", subject: "s", message: "m", preparationUrl: u, applicationUrl: u }));
  clean("tax", blastEmail({ first: "Maria", link: u, ...pub }));
  const t = renderPrepHubDotThanks({ firstName: "Maria", callerId: "+18333028953", login: u, register: u, ...pub }); clean("thanks", t.subject, t.html, t.text);
  clean("plan", preparationEmailHtml("Maria", 75, ["taxes"], u, { ...pub, state: "FL" }), preparationEmailText("Maria", 75, ["taxes"], u, "FL"));
  const c = { kind: "missed", name: "Maria", phone: "+13055550100", slot: "2026-12-29T20:00:00Z", who: "Doug", token: "a" };
  for (const m of [soonMail(c), movedMessage(c, u, u), movedMessage({ ...c, kind: "declined" }, u, u), answerMail(c, "No problem.")]) { clean("call", m.subject, m.html, m.text); assert.match(m.html, /Your DPA Specialist/); }
  assert.match(soonMail({ ...c, who: "Bobby" }).text, /with Bobby/);
  for (const k of ["28d", "21d", "14d", "7d", "confirmation"]) { const e = renderLivePiece(k, { event: Date.parse("2026-12-30T00:00:00Z"), first: "Maria", state: "FL" }); clean(k, e.subject, e.preheader, e.html); assert.match(e.html, /Your DPA Specialist/); }
  const cal = liveCalendar(Date.parse("2026-12-30T00:00:00Z")); clean("calendar", decodeURIComponent(cal.google), decodeURIComponent(cal.calendar));
  for (const s of EVENT.filter(s => s.ch === "email")) clean(s.id, s.subject, s.body);
  const w = welcomeEmail({ name: "Sam", login: "a@b.co", opener: "Hi", url: u }); clean("bdm", w.subject, w.html, w.text);
});
test("no email is sent under the owner's name", () => {
  for (const f of readdirSync("supabase/functions", { recursive: true }).filter(f => /\.(ts|mjs)$/.test(f) && !/\.test\./.test(f))) assert.doesNotMatch(readFileSync("supabase/functions/" + f, "utf8"), /Doug Thompson, DPA Help Center/, f);
});
