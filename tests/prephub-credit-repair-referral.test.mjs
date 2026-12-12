import assert from "node:assert/strict";
import test from "node:test";
import {
  buildReferral,
  isReferralAcknowledgement,
  referralDestination,
  SHARE_CONSENT_VERSION,
} from "../supabase/functions/_shared/prephub-credit-repair-referral.mjs";

// NANP fictional-use numbers. No provider calls occur in this suite.
const ownerPhone = "+12025550100";
const partner = {
  id: "phil", phone: "+12025550101", test_recipient: ownerPhone, delivery_enabled: false,
};
const lead = {
  id: "a4a6dad5-8f76-40cf-a002-d02301afa139",
  name: "Jordan Example", email: "jordan@example.test", phone: "+12025550102",
  state: "GA", score: 75, gapKeys: ["credit", "private report details"], planKey: "full", synthetic: true,
};
const consent = {
  granted: true, version: SHARE_CONSENT_VERSION, partnerId: partner.id, leadId: lead.id,
  planKey: lead.planKey, grantedAt: "2026-12-11T23:00:00Z",
};
const fixture = { lead, consent, partner, ownerPhone, mode: "test" };

test("a consenting synthetic credit plan routes to the authorized owner only", () => {
  const result = buildReferral(fixture);
  assert.equal(result.to, ownerPhone);
  assert.match(result.body, /TEST credit repair referral/);
  assert.match(result.body, /First-Time Homebuyer Credit Pathway/);
  assert.match(result.body, /Credit preparation/);
  assert.doesNotMatch(result.body, /private report details/);
});

test("test delivery refuses real leads, mismatched recipients and the partner's phone", () => {
  assert.equal(buildReferral({ ...fixture, lead: { ...lead, synthetic: false } }), null);
  assert.equal(buildReferral({ ...fixture, partner: { ...partner, test_recipient: lead.phone } }), null);
  assert.equal(buildReferral({ ...fixture, partner: { ...partner, phone: ownerPhone } }), null);
});

test("referrals require explicit, versioned consent bound to the lead, partner and plan", () => {
  for (const patch of [
    { granted: false }, { version: "" }, { partnerId: "other" }, { leadId: "" },
    { planKey: "sweep" }, { grantedAt: "not a timestamp" },
  ]) {
    assert.equal(buildReferral({ ...fixture, consent: { ...consent, ...patch } }), null);
  }
  assert.equal(buildReferral({ ...fixture, lead: { ...lead, planKey: "self" } }), null);
});

test("disabled and unconfigured delivery modes do not resolve a destination", () => {
  const request = { partner, ownerPhone, synthetic: false };
  assert.equal(referralDestination({ ...request, mode: "live" }), null);
  assert.equal(referralDestination({ ...request, mode: "off" }), null);
  assert.equal(referralDestination({ ...request, mode: "live", synthetic: true,
    partner: { ...partner, delivery_enabled: true } }), null);
  assert.equal(referralDestination({ ...request, mode: "live",
    partner: { ...partner, delivery_enabled: true } }), partner.phone);
});

test("only constrained acknowledgement replies count", () => {
  assert.equal(isReferralAcknowledgement("Got it"), true);
  assert.equal(isReferralAcknowledgement("Yes received."), true);
  assert.equal(isReferralAcknowledgement("I have not got it"), false);
  assert.equal(isReferralAcknowledgement("STOP"), false);
});
