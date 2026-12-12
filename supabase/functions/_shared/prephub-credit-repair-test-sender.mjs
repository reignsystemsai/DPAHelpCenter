import {
  buildReferral,
  SHARE_CONSENT_VERSION,
} from "./prephub-credit-repair-referral.mjs";

const TEST_LEAD = Object.freeze({
  id: "f7e13246-007b-4a86-baea-87f6bcceab37",
  name: "PREPHUB Referral Test",
  email: "referral-test@example.test",
  phone: "+12025550142",
  state: "GA",
  score: 75,
  gapKeys: ["credit"],
  planKey: "full",
  synthetic: true,
});
const E164 = /^\+[1-9]\d{7,14}$/;
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export async function sendOwnerReferralTest({
  mode, partner, ownerPhone, attemptId, provider, claimAttempt, recordResult,
  fetchImpl = fetch, now = () => new Date(),
}) {
  if (mode !== "test" || !UUID.test(attemptId ?? "")) return { state: "disabled" };
  const referral = buildReferral({
    lead: TEST_LEAD, mode, partner, ownerPhone,
    consent: {
      granted: true,
      version: SHARE_CONSENT_VERSION,
      partnerId: partner?.id,
      leadId: TEST_LEAD.id,
      planKey: TEST_LEAD.planKey,
      grantedAt: now().toISOString(),
    },
  });
  if (!referral || referral.to !== ownerPhone) return { state: "disabled" };

  const { account, token, service, from } = provider ?? {};
  if (!/^AC[0-9a-f]{32}$/i.test(account ?? "") ||
      !/^MG[0-9a-f]{32}$/i.test(service ?? "") ||
      typeof token !== "string" || !token ||
      !E164.test(from ?? "") || from === referral.to) {
    return { state: "provider_unavailable" };
  }

  // The caller must atomically claim the attempt in durable storage.
  if (!await claimAttempt(attemptId)) return { state: "duplicate" };

  let outcome = { state: "uncertain", sid: null };
  try {
    const response = await fetchImpl(
      `https://api.twilio.com/2010-04-01/Accounts/${account}/Messages.json`,
      {
        method: "POST",
        headers: { Authorization: `Basic ${btoa(account + ":" + token)}` },
        body: new URLSearchParams({
          To: referral.to,
          From: from,
          MessagingServiceSid: service,
          Body: referral.body,
        }),
        signal: AbortSignal.timeout(9000),
      },
    );
    const receipt = await response.json();
    if (response.ok && /^SM[0-9a-f]{32}$/i.test(receipt.sid ?? "") &&
        receipt.account_sid === account && receipt.messaging_service_sid === service &&
        receipt.to === referral.to && receipt.from === from) {
      outcome = { state: "accepted", sid: receipt.sid };
    } else if (!response.ok && response.status >= 400 && response.status < 500 &&
        response.status !== 408 && !receipt.sid) {
      outcome = { state: "rejected", sid: null };
    }
  } catch {
    // Keep the durable claim after any ambiguous network response.
  }
  await recordResult(attemptId, outcome);
  return outcome;
}
