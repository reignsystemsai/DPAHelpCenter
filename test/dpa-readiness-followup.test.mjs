import assert from "node:assert/strict";
import test from "node:test";
import { READY_LETTERS, loanMatch, renderDpaReadinessEmail, renderCompactDpaReadinessSms, dpaReadinessSmsSegments } from "../manager/dpa-readiness-templates.mjs";
import { spaceText } from "../manager/text-spacing.mjs";
import { TRACKS } from "../manager/nurture-tracks.mjs";
import { deliveryWindow, localZone } from "../supabase/functions/prephub-sms/policy.mjs";
const links = { savingsUrl: "https://www.dpahelpcenter.com/prephub/?view=savings", workshopUrl: "https://www.dpahelpcenter.com/v", applicationUrl: "https://www.dpahelpcenter.com/application/?ref=t", bookUrl: "https://www.dpahelpcenter.com/book/?t=1" };
const publisher = { address: "Example address, Cheyenne, WY", unsubscribeUrl: "https://www.dpahelpcenter.com/unsubscribe/", firstName: "Maria" };
for (const [stage, letter] of Object.entries(READY_LETTERS)) test(`${stage} reads like a letter from their DPA specialist`, () => {
  for (const state of ["FL", null]) {
    const e = renderDpaReadinessEmail(stage, { ...publisher, ...links, state });
    assert.match(e.html, /Hi Maria,/); assert.match(e.html, /Your DPA Specialist/); assert.match(e.html, /\(833\) 302-8953/); assert.doesNotMatch(e.html + e.text + e.subject, /doug|thompson|689-/i); assert.match(e.html, /Equal Housing Opportunity/);
    assert.ok(e.html.includes(publisher.address) && e.html.includes(`href="${publisher.unsubscribeUrl}"`));
    assert.deepEqual(e.ctas.map(([l]) => l), letter.buttons);
    if (stage === "nosave") assert.doesNotMatch(e.html + e.text, /Book my call|\/book\//); else assert.match(e.html, /Book my call/);
    assert.doesNotMatch(e.subject + e.text, /[—⏰👀🏡]|\{|undefined|STARTED|Reel|Georgia|payment and closing/);
    if (state !== "FL") assert.doesNotMatch(e.text, /\$[1-9]|Hometown/);
  }
  const plain = renderDpaReadinessEmail(stage, { ...publisher, ...links, firstName: "" });
  assert.match(plain.text, /^Hi,/); assert.doesNotMatch(plain.subject, /^,|\{/);
  if (!letter.text) return assert.throws(() => renderCompactDpaReadinessSms(stage, { bookUrl: "x" }));
  const sms = spaceText(renderCompactDpaReadinessSms(stage, { firstName: "Christopher", bookUrl: "dpahelpcenter.com/35k?ABC234", savingsUrl: "https://dpahelpcenter.com/prephub/?view=savings" }));
  assert.match(sms, /^Hi Christopher,\n\n/); assert.match(sms, /Doug/); assert.ok(dpaReadinessSmsSegments(sms).segments <= 2, sms); assert.equal(dpaReadinessSmsSegments(sms).encoding, "GSM-7");
});
test("an email never goes out without an address and a way to unsubscribe", () => { assert.throws(() => renderDpaReadinessEmail("ready", { ...links, address: "", unsubscribeUrl: publisher.unsubscribeUrl })); });
test("the Manager shows every letter and text word for word", () => { const s = TRACKS.find(t => t.id === "ready").steps(); assert.equal(s.filter(q => q.ch === "email").length, 13); assert.equal(s.filter(q => q.ch === "text").length, 9); });
test("quiet hours preserve the delivery window in each Florida time zone", () => {
  const openingEastern = Date.parse("2026-12-07T14:00:00Z"), openingCentral = Date.parse("2026-12-07T15:00:00Z");
  assert.equal(deliveryWindow(openingEastern, localZone({ state: "GA" })), openingEastern);
  assert.equal(deliveryWindow(openingEastern, localZone({ state: "FL", zip: "32501" })), openingCentral);
  assert.equal(deliveryWindow(openingEastern, "Florida/Conservative"), openingCentral);
});
test("$0 saved at 100% points to Savings & Fees, never to the application", () => {
  const e = renderDpaReadinessEmail("nosave", { ...publisher, ...links });
  assert.match(e.text, /escrow deposit, your appraisal and your inspection/); assert.doesNotMatch(e.html, /Start my application/); assert.match(e.html, /view=savings/); assert.equal(e.ctas.length, 1);
});
test("someone matched to a loan gets the numbers the website showed them", () => {
  const go = (home_price, savings_range, track) => { const loan = loanMatch({ home_price, savings_range, program_match: { track } }); return renderDpaReadinessEmail(loan.letter, { ...publisher, ...links, loan }); };
  const near = go(300000, "5000-10000", "fha"), far = go(450000, "5000-10000", "fha"), bank = go(300000, "50000+", "bank");
  assert.match(near.text, /\$11,500/); assert.match(near.text, /at least \$1,500 more/); assert.match(near.html, /Start my application/);
  assert.match(far.text, /\$16,750/); assert.doesNotMatch(far.html, /Start my application/); assert.match(far.html, /view=savings/);
  assert.match(bank.text, /\$31,000/); assert.doesNotMatch(bank.text, /heads up/); assert.match(bank.html, /Start my application/);
  for (const e of [near, far, bank]) { assert.match(e.text, /bare minimum example/); assert.match(e.text, /subject to availability, change, lender qualification/); assert.doesNotMatch(e.subject + e.text, /\{|undefined|NaN|Infinity|—/); }
  assert.equal(loanMatch({ home_price: 300000, savings_range: "0", program_match: { track: "" } }), null); assert.equal(loanMatch({}), null);
});
