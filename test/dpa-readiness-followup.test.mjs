import assert from "node:assert/strict";
import test from "node:test";
import { READY_LETTERS, loanMatch, priceHigh, renderDpaReadinessEmail, renderCompactDpaReadinessSms, dpaReadinessSmsSegments } from "../manager/dpa-readiness-templates.mjs";
import { spaceText } from "../manager/text-spacing.mjs";
import { TRACKS } from "../manager/nurture-tracks.mjs";
import { deliveryWindow, localZone } from "../supabase/functions/prephub-sms/policy.mjs";
const links = { savingsUrl: "https://www.dpahelpcenter.com/prephub/?view=savings", workshopUrl: "https://www.dpahelpcenter.com/v", applicationUrl: "https://www.dpahelpcenter.com/application/?ref=t", bookUrl: "https://www.dpahelpcenter.com/book/?t=1" };
const publisher = { address: "Example address, Cheyenne, WY", unsubscribeUrl: "https://www.dpahelpcenter.com/unsubscribe/", firstName: "Maria" };
for (const [stage, letter] of Object.entries(READY_LETTERS).filter(([k]) => k !== "ready")) test(`${stage} reads like a letter from their DPA specialist`, () => {
  for (const state of ["FL", null]) {
    const e = renderDpaReadinessEmail(stage, { ...publisher, ...links, state });
    assert.match(e.html, /Hi Maria,/); assert.match(e.html, /Your DPA Specialist/); assert.match(e.html, /\(833\) 302-8953/); assert.doesNotMatch(e.html + e.text + e.subject, /doug|thompson|689-/i); assert.match(e.html, /Equal Housing Opportunity/);
    assert.ok(e.html.includes(publisher.address) && e.html.includes(`href="${publisher.unsubscribeUrl}"`));
    assert.deepEqual(e.ctas.map(([l]) => l), letter.buttons);
    if (stage === "nosave") assert.doesNotMatch(e.html + e.text, /Book my call|\/book\//); else assert.match(e.html, /Book my call/);
    assert.doesNotMatch(e.subject + e.text, /[—⏰👀🏡]|\{|undefined|STARTED|Reel|Georgia|payment and closing/u);
    if (state !== "FL") assert.doesNotMatch(e.text, /\$[1-9]|Hometown/);
  }
  const plain = renderDpaReadinessEmail(stage, { ...publisher, ...links, firstName: "" });
  assert.match(plain.text, /^Hi,/); assert.doesNotMatch(plain.subject, /^,|\{/);
  if (!letter.text) return assert.throws(() => renderCompactDpaReadinessSms(stage, { bookUrl: "x" }));
  const sms = spaceText(renderCompactDpaReadinessSms(stage, { firstName: "Christopher", bookUrl: "dpahelpcenter.com/book?ABC234", savingsUrl: "https://dpahelpcenter.com/prephub/?view=savings" }));
  assert.match(sms, /^Hi Christopher,\n\n/); assert.match(sms, /It's DPA Help Center\./); assert.doesNotMatch(sms, /Doug/); assert.ok(dpaReadinessSmsSegments(sms).segments <= 2, sms); assert.equal(dpaReadinessSmsSegments(sms).encoding, "GSM-7");
});
test("an email never goes out without an address and a way to unsubscribe", () => { assert.throws(() => renderDpaReadinessEmail("ready", { ...links, address: "", unsubscribeUrl: publisher.unsubscribeUrl })); });
test("the Manager shows every letter and text word for word", () => { const s = TRACKS.find(t => t.id === "ready").steps(); assert.equal(s.filter(q => q.ch === "email").length, 15); assert.equal(s.filter(q => q.ch === "text").length, 15); });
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

test("a home price over 4.5 times their income gets what fits, and no booking link", () => {
  const high = priceHigh({ home_price: 700000, household_income: 65000 }), e = renderDpaReadinessEmail("price", { ...publisher, ...links, high }), sms = spaceText(renderCompactDpaReadinessSms("price", { firstName: "Christopher", high }));
  assert.deepEqual(high, { price: 700000, income: 65000, fit: 290000 });
  assert.match(e.text, /\$700,000 home\. On a \$65,000 income, homes up to about \$290,000/); assert.deepEqual(e.ctas.map(([l]) => l), ["Start my application"]);
  assert.doesNotMatch(e.html.replace(/<style>.*?<\/style>/gs, "") + e.text + sms, /\/book\/|Book my call|\{|undefined|NaN|—/); assert.match(e.text, /not an approval/);
  assert.match(sms, /\$290,000/); assert.ok(dpaReadinessSmsSegments(sms).segments <= 2); assert.equal(dpaReadinessSmsSegments(sms).encoding, "GSM-7");
  assert.equal(priceHigh({ home_price: 292500, household_income: 65000 }), null); assert.equal(priceHigh({ home_price: 290000, household_income: 65000 }), null);
  assert.equal(priceHigh({ home_price: 700000 }), null); assert.equal(priceHigh(null), null);
  assert.throws(() => renderCompactDpaReadinessSms("price", { firstName: "Maria" }));
});

test("the 100% ready welcome has one goal: start the application", () => {
  for (const state of ["FL", null]) {
    const e = renderDpaReadinessEmail("ready", { ...publisher, ...links, state });
    assert.equal(e.subject, "Welcome, Maria! You’re 100% ready 🎉"); assert.match(e.html, /Welcome to DPA Help Center, Maria 🎉/);
    assert.deepEqual(e.ctas, [["Start my application", links.applicationUrl]]); assert.doesNotMatch(e.html.replace(/<style>.*?<\/style>/gs, "") + e.text, /Book my call|\/book\/|\{|undefined|—|payment and closing/);
    assert.match(e.html, /Your DPA Specialist/); assert.match(e.html, /white-space:nowrap">\(833\)&nbsp;302-8953/); assert.doesNotMatch(e.html + e.text, /doug|thompson|689-/i);
    for (const t of [e.html, e.text]) { assert.match(t, /not an approval/); assert.match(t, /The Down Payment Assistance Help Center LLC/); assert.match(t, /Company NMLS #2927423 · Florida Mortgage Broker License MBR8865/); assert.doesNotMatch(t, /1577487/); assert.match(t, /Equal Housing Opportunity/); assert.ok(t.includes(publisher.address) && t.includes(publisher.unsubscribeUrl)); }
    if (state !== "FL") assert.doesNotMatch(e.html + e.text, /\$[1-9]|Hometown|In Florida/); else assert.match(e.html, /\$35,000/);
  }
  assert.equal(renderDpaReadinessEmail("ready", { ...publisher, ...links, firstName: "" }).subject, "Welcome! You’re 100% ready 🎉");
  assert.match(renderDpaReadinessEmail("ready", { ...publisher, ...links, short: { said: "$2,500 to $5,000", price: 450000, gap: 500, hold: false } }).html, /One heads up on savings/);
  assert.throws(() => renderDpaReadinessEmail("ready", { ...publisher, applicationUrl: "" })); assert.throws(() => renderDpaReadinessEmail("ready", { ...links, address: "", unsubscribeUrl: publisher.unsubscribeUrl }));
  const sms = spaceText(renderCompactDpaReadinessSms("ready", { firstName: "Christopher", applicationUrl: "https://dpahelpcenter.com/j/#abcdefghijklmnopqrstuv" }));
  assert.match(sms, /Start here:\nhttps:\/\/dpahelpcenter\.com\/j\/#abcdefghijklmnopqrstuv\n/); assert.match(sms, /Reply STOP to opt out\.$/); assert.match(sms, /^Hi [A-Za-z]+ 👋,/); assert.doesNotMatch(sms, /[{}]/); assert.match(sms, /100% ready to get pre-approved with the lender 🎉/); assert.ok(dpaReadinessSmsSegments(sms).segments <= 5); 
  assert.throws(() => renderCompactDpaReadinessSms("ready", { firstName: "Maria", bookUrl: "x" }));
});

test("every readiness text fills in the name, and reads right without one", () => {
  const extra = { bookUrl: "https://a.co/b", savingsUrl: "https://a.co/s", applicationUrl: "https://a.co/a", high: { fit: 290000 } };
  let seen = 0; for (const [k, v] of Object.entries(READY_LETTERS)) if (v.text) { seen++; const t = renderCompactDpaReadinessSms(k, { firstName: "Ann", ...extra }), none = renderCompactDpaReadinessSms(k, extra); assert.match(t, /\bAnn\b/, k); assert.doesNotMatch(t + none, /[{}]|undefined/, k); assert.doesNotMatch(none, / ,/, k); }
  assert.ok(seen > 3);
});
