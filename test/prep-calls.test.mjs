import test from "node:test"; import assert from "node:assert/strict"; import { readFileSync } from "node:fs";
import { brief, closings, need, opening, tools, voicemail, GOODBYE } from "../supabase/functions/welcome-call/prep/script.mjs";
import { askEmail, linkText, pageEmail, PAGES } from "../supabase/functions/prep-call/words.mjs";
const now = "Wednesday, December 30, 2026, 5:00 PM", x = (topics, o = {}) => ({ first: "Ann Lee", topics, score: 560, price: 400000, ...o });
const sql = readFileSync(new URL("../supabase/migrations/20261230290000_prep_calls.sql", import.meta.url), "utf8");
test("each call only covers what it is about, and one call covers more than one", () => {
  const c = brief(x(["credit"]), now), i = brief(x(["income"]), now), t = brief(x(["taxes"]), now), all = brief(x(["credit", "income", "taxes"]), now);
  assert.match(c, /holding your credit back/); assert.doesNotMatch(c, /DTI calculator\. Let|What's going on with your tax/); assert.match(i, /DTI calculator\. Let's go through it together/); assert.doesNotMatch(i, /credit repair company/);
  assert.match(t, /We're not tax experts, so please get tax advice/); assert.match(t, /3 months of on-time payments/); assert.ok(all.indexOf("CREDIT\n") < all.indexOf("INCOME AND") && all.indexOf("INCOME AND") < all.indexOf("TAXES\n")); assert.equal(all.split("SAVINGS, on every call").length, 2);
  for (const b of [c, i, t, all]) { assert.doesNotMatch(b, /undefined|\[object|NaN/); assert.match(b, /1 percent of that/); assert.match(b, /PREPHUB Live/); assert.equal(b.split(GOODBYE).length, 2); }
});
test("the approved first line, and no second offer to someone already in the tank", () => { assert.equal(opening(x(["credit"])), "Hey Ann, it's Daisy with the DPA Help Center. How's your day going?"); assert.match(opening(x(["credit"], { back: true })), /calling back like we said/);
  assert.doesNotMatch(brief(x(["credit"], { tank: true }), now), /refer you to a credit repair company/); assert.ok(!tools(x(["credit"], { tank: true })).some(t => t.name === "credit_referral")); assert.ok(!tools(x(["income"])).some(t => ["credit_referral", "tax_help"].includes(t.name))); });
test("the savings number is 1 percent plus a thousand", () => { assert.deepEqual([3e5, 4e5, 5e5].map(need), [4000, 5000, 6000]); });
test("every ending has a last line", () => { const c = closings(x(["credit"])); for (const o of tools(x(["credit"])).at(-1).parameters.properties.outcome.enum) assert.ok(c[o], o); assert.match(voicemail(x(["credit"])), /virtual assistant/); });
test("she never promises, and never names a program", () => { const b = brief(x(["credit", "income", "taxes"]), now); assert.match(b, /Never promise approval/); assert.match(b, /Never tell them to dispute something that's accurate/); assert.doesNotMatch(b, /Hometown Heroes|FHA/); });
test("texts and emails are short, safe and signed by the company", () => {
  for (const page of Object.keys(PAGES)) { const t = linkText({ name: "Ann Lee", page, url: "dpahelpcenter.com/x" }); assert.ok(t.length < 200, page + t.length); assert.match(t, /Reply STOP/); const e = pageEmail({ firstName: "Ann <b>", page, url: "https://www.dpahelpcenter.com/x", address: "x", unsubscribeUrl: "https://a.b/u" }); assert.doesNotMatch(e.html, /<b>|undefined|Doug/); }
  const e = askEmail({ firstName: "Ann", at: "2026-12-30T22:30:00Z", url: "https://www.dpahelpcenter.com/ok/#a", address: "x", unsubscribeUrl: "https://a.b/u" }); assert.match(e.text, /Wednesday, December 30 at 5:30 PM Eastern/); assert.match(e.html, /Yes, Daisy can call me/); assert.doesNotMatch(e.html, /Doug|undefined/);
});
test("client calls start off, need a yes, and a missed one reaches a person", () => { assert.match(sql, /calls_on boolean not null default false/); assert.match(sql, /private\.event_call_ok\(p_lead, 'out'\)/); assert.match(sql, /needs a person/); assert.match(sql, /grant execute on function private\.contact_line\(\) to service_role/); });
