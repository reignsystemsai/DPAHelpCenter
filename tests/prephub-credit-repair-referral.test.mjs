import assert from "node:assert/strict";
import test from "node:test";
import {
  buildReferral,
  creditPlanRoute,
  isReferralAcknowledgement,
  isReferralReminderDue,
  matchesReferralAcknowledgement,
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
  state: "GA", score: 75, gapKeys: ["credit", "private report details"], planKey: "sweep", synthetic: true,
};
const consent = {
  granted: true, version: SHARE_CONSENT_VERSION, partnerId: partner.id, leadId: lead.id,
  planKey: lead.planKey, grantedAt: "2026-12-11T23:00:00Z",
};
const fixture = { lead, consent, partner, ownerPhone, mode: "test" };

test("the consenting synthetic sweep plan routes to the authorized owner only", () => {
  const result = buildReferral(fixture);
  assert.equal(result.to, ownerPhone);
  assert.match(result.body, /TEST credit repair referral/);
  assert.match(result.body, /Credit Sweep \+ Tradeline Assessment/);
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
    { planKey: "full" }, { grantedAt: "not a timestamp" },
  ]) {
    assert.equal(buildReferral({ ...fixture, consent: { ...consent, ...patch } }), null);
  }
  assert.equal(buildReferral({ ...fixture, lead: { ...lead, planKey: "self" } }), null);
});

test("the other three plans route to Doug even if partner consent is present", () => {
  const testPartner = {
    ...partner,
    email: "partner@example.test", test_email: "owner@example.test", delivery_enabled: true,
  };

  for (const planKey of ["self", "review", "full"]) {
    assert.equal(creditPlanRoute(planKey), "doug");
    for (const channel of ["sms", "email"]) {
      for (const mode of ["test", "live"]) {
        assert.equal(buildReferral({
          ...fixture,
          channel,
          mode,
          ownerEmail: testPartner.test_email,
          lead: { ...lead, planKey, synthetic: mode === "test" },
          consent: { ...consent, planKey },
          partner: testPartner,
        }), null);
      }
    }
  }

  assert.equal(creditPlanRoute("sweep"), "phil");
  assert.equal(creditPlanRoute("unknown"), null);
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

test("owner-only email uses the same seven allowed referral fields", () => {
  const ownerEmail = "owner@example.test";
  const emailFixture = {
    ...fixture, channel: "email", ownerEmail,
    partner: { ...partner, email: "partner@example.test", test_email: ownerEmail },
  };
  const result = buildReferral(emailFixture);
  assert.equal(result.to, ownerEmail);
  assert.equal(result.body, buildReferral(fixture).body);
  assert.equal(buildReferral({ ...emailFixture, ownerEmail: "partner@example.test" }), null);
  assert.equal(buildReferral({ ...emailFixture, mode: "live" }), null);
});

test("a verified acknowledgement on either channel closes the reminder window", () => {
  const referral = {
    smsRecipient: partner.phone,
    emailRecipient: "partner@example.test",
    sentAt: "2026-12-11T23:00:00Z",
  };
  const input = { referral, verified: true, automated: false, body: "Yes received" };
  assert.equal(matchesReferralAcknowledgement({ ...input, sender: partner.phone, channel: "sms" }), true);
  assert.equal(matchesReferralAcknowledgement({ ...input, sender: "PARTNER@example.test", channel: "email" }), true);
  assert.equal(matchesReferralAcknowledgement({ ...input, sender: "other@example.test", channel: "email" }), false);
  assert.equal(matchesReferralAcknowledgement({ ...input, sender: partner.phone, channel: "sms", verified: false }), false);
  assert.equal(matchesReferralAcknowledgement({ ...input, sender: partner.phone, channel: "sms", automated: true }), false);
  assert.equal(isReferralReminderDue({ referral, now: "2026-12-12T00:59:59Z" }), false);
  assert.equal(isReferralReminderDue({ referral, now: "2026-12-12T01:00:00Z" }), true);
  for (const property of ["acknowledgedAt", "reminderClaimedAt"]) {
    const closed = { ...referral, [property]: "2026-12-12T00:50:00Z" };
    assert.equal(isReferralReminderDue({ referral: closed, now: "2026-12-12T01:00:00Z" }), false);
  }
});
