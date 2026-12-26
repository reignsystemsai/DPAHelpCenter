import assert from "node:assert/strict";
import test from "node:test";
import { DPA_READINESS_REEL_URL, renderDpaReadinessEmail } from "../manager/dpa-readiness-templates.mjs";
import { deliveryWindow, localZone } from "../supabase/functions/prephub-sms/policy.mjs";

const workshopUrl = "https://www.dpahelpcenter.com/workshop/";
const applicationUrl = "https://www.dpahelpcenter.com/application/?ref=test";
const unsubscribeUrl = "https://www.dpahelpcenter.com/unsubscribe/";
const publisher = { address: "Example address, Cheyenne, WY", unsubscribeUrl };
const followups = {
  watched: [applicationUrl],
  unwatched: [workshopUrl, DPA_READINESS_REEL_URL],
  day2: [applicationUrl, workshopUrl],
  day5: [applicationUrl, workshopUrl, DPA_READINESS_REEL_URL],
  submitted: []
};

for (const [stage, links] of Object.entries(followups)) {
  test(`${stage} has the approved actions and state headline`, () => {
    for (const [state, headline] of [[
      "GA", "Down payment assistance starts here"
    ], ["FL", "Get up to $35,000"], [null, "Down payment assistance starts here"]]) {
      const email = renderDpaReadinessEmail(stage, { ...publisher, state, workshopUrl, applicationUrl });
      assert.ok(email.html.includes(headline));
      assert.ok(email.text.includes(headline));
      assert.match(email.html, /PREPHUB/);
      assert.match(email.html, /DPA HELP CENTER/);
      assert.ok(email.html.includes(publisher.address));
      assert.ok(email.html.includes(`href="${unsubscribeUrl}">Unsubscribe`));
      assert.deepEqual(email.ctas.map(([, url]) => url), links);
      if (state === "FL") assert.match(email.html, /For those who qualify/);
      else assert.doesNotMatch(email.html, /\$[\d,]+/);
      if (links.includes(DPA_READINESS_REEL_URL)) assert.match(email.body, /comment STARTED/);
    }
  });
}

test("quiet hours preserve the delivery window in each Florida time zone", () => {
  const openingEastern = Date.parse("2026-12-07T14:00:00Z");
  const openingCentral = Date.parse("2026-12-07T15:00:00Z");
  assert.equal(deliveryWindow(openingEastern, localZone({ state: "GA" })), openingEastern);
  assert.equal(deliveryWindow(openingEastern, localZone({ state: "FL", zip: "32501" })), openingCentral);
  assert.equal(deliveryWindow(openingEastern, "Florida/Conservative"), openingCentral);
});
