import assert from "node:assert/strict";
import test from "node:test";
import { sendOwnerReferralTest } from "../supabase/functions/_shared/prephub-credit-repair-test-sender.mjs";

const ownerPhone = "+12025550140";
const partner = {
  id: "phil", phone: "+12025550141", test_recipient: ownerPhone, delivery_enabled: false,
};
const provider = {
  account: "AC" + "1".repeat(32),
  token: "mock-token",
  service: "MG" + "2".repeat(32),
  from: "+12025550143",
};
const attemptId = "78650df0-6cd6-42fa-bb4d-4807a05df765";
const fakeSid = "SM" + "3".repeat(32);

function scenario({ echoedTo = ownerPhone, throwOnFetch = false } = {}) {
  const claims = new Set();
  const results = [];
  const requests = [];
  const options = {
    mode: "test", partner, ownerPhone, provider, attemptId,
    claimAttempt(id) {
      if (claims.has(id)) return false;
      claims.add(id);
      return true;
    },
    recordResult(id, outcome) { results.push({ id, ...outcome }); },
    fetchImpl(url, { body }) {
      requests.push({ url, body });
      if (throwOnFetch) throw new Error("Simulated network failure");
      return Response.json({
        sid: fakeSid, account_sid: provider.account, messaging_service_sid: provider.service,
        to: echoedTo, from: provider.from,
      }, { status: 201 });
    },
  };
  return { options, requests, results };
}

test("simulated Twilio submission uses the exact owner destination and fixture content", async () => {
  const { options, requests, results } = scenario();
  assert.deepEqual(await sendOwnerReferralTest(options), { state: "accepted", sid: fakeSid });
  assert.equal(requests[0].url,
    `https://api.twilio.com/2010-04-01/Accounts/${provider.account}/Messages.json`);
  assert.equal(requests[0].body.get("To"), ownerPhone);
  assert.equal(requests[0].body.get("From"), provider.from);
  assert.match(requests[0].body.get("Body"), /TEST credit repair referral/);
  assert.equal(requests[0].body.get("Body").includes(partner.phone), false);
  assert.deepEqual(results, [{ id: attemptId, state: "accepted", sid: fakeSid }]);
});

test("partner routing and live mode cannot use the test sender", async () => {
  const { options, requests } = scenario();
  assert.deepEqual(await sendOwnerReferralTest({ ...options, mode: "live" }), { state: "disabled" });
  assert.deepEqual(await sendOwnerReferralTest({
    ...options, partner: { ...partner, test_recipient: partner.phone },
  }), { state: "disabled" });
  assert.equal(requests.length, 0);
});

test("ambiguous provider replies keep the claim and cannot resend the attempt", async () => {
  const { options, requests, results } = scenario({ echoedTo: partner.phone });
  assert.deepEqual(await sendOwnerReferralTest(options), { state: "uncertain", sid: null });
  assert.deepEqual(await sendOwnerReferralTest(options), { state: "duplicate" });
  assert.equal(requests.length, 1);
  assert.deepEqual(results, [{ id: attemptId, state: "uncertain", sid: null }]);
});

test("network failure stays uncertain and replay does not call the provider again", async () => {
  const { options, requests } = scenario({ throwOnFetch: true });
  assert.deepEqual(await sendOwnerReferralTest(options), { state: "uncertain", sid: null });
  assert.deepEqual(await sendOwnerReferralTest(options), { state: "duplicate" });
  assert.equal(requests.length, 1);
});
