export const SHARE_CONSENT_VERSION = "credit-repair-partner-v1";
export const CREDIT_REPAIR_PARTNER_SECRET = "prephub_credit_repair_partner_phil";

const PHIL_PLAN_KEY = "sweep";
const PHIL_PLAN_LABEL = "Credit Sweep + Tradeline Assessment";
const DOUG_PLAN_KEYS = new Set(["self", "review", "full"]);

export function creditPlanRoute(planKey) {
  if (planKey === PHIL_PLAN_KEY) return "phil";
  return DOUG_PLAN_KEYS.has(planKey) ? "doug" : null;
}
const GAP_LABELS = {
  credit: "Credit preparation",
  dti: "Income and debt-to-income",
  income: "Income and debt-to-income",
  employment: "Employment history",
  taxes: "Tax history",
  documents: "Documents",
  savings: "Savings and fees",
};
const E164 = /^\+[1-9]\d{7,14}$/;
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function emailAddress(value) {
  if (typeof value !== "string") return null;
  const address = value.trim().toLowerCase();
  return address.length <= 160 && /^[^\s@<>,]+@[^\s@<>,]+\.[^\s@<>,]+$/.test(address)
    ? address
    : null;
}

export function referralDestination({ mode, partner, ownerPhone, ownerEmail, synthetic, channel = "sms" }) {
  if (channel === "email") {
    if (partner?.id !== "phil") return null;
    const destination = emailAddress(partner.email);
    const owner = emailAddress(ownerEmail);
    const test = emailAddress(partner.test_email);
    if (mode === "test") return synthetic === true && owner && test === owner && destination !== owner ? owner : null;
    if (mode === "live") return synthetic === false && partner.delivery_enabled === true &&
      destination && destination !== test && destination !== owner ? destination : null;
    return null;
  }
  if (channel !== "sms") return null;
  if (partner?.id !== "phil") return null;
  if (mode === "test") {
    return synthetic === true &&
      E164.test(ownerPhone ?? "") &&
      partner.test_recipient === ownerPhone &&
      partner.phone !== ownerPhone
      ? ownerPhone
      : null;
  }
  if (mode === "live") {
    return synthetic === false &&
      partner.delivery_enabled === true &&
      E164.test(partner.phone ?? "") &&
      partner.phone !== ownerPhone &&
      partner.phone !== partner.test_recipient
      ? partner.phone
      : null;
  }
  return null;
}

export function buildReferral({ lead, consent, mode, partner, ownerPhone, ownerEmail, channel = "sms" }) {
  if (!lead || !UUID.test(lead.id ?? "") || creditPlanRoute(lead.planKey) !== "phil") return null;

  if (consent?.granted !== true || consent.version !== SHARE_CONSENT_VERSION ||
      consent.partnerId !== partner?.id || consent.leadId !== lead.id ||
      consent.planKey !== lead.planKey || !Number.isFinite(Date.parse(consent.grantedAt))) {
    return null;
  }

  const to = referralDestination({ mode, partner, ownerPhone, ownerEmail, channel, synthetic: lead.synthetic });
  if (!to) return null;

  const name = typeof lead.name === "string" ? lead.name.trim() : "";
  const email = emailAddress(lead.email);
  if (!/^[\p{L}\p{M} .’'\-]{1,90}$/u.test(name) ||
      !email || !E164.test(lead.phone ?? "") ||
      !/^(FL|GA)$/.test(lead.state ?? "") ||
      ![0, 25, 50, 75, 100].includes(lead.score)) {
    return null;
  }

  const gaps = Array.isArray(lead.gapKeys)
    ? [...new Set(lead.gapKeys.filter((key) => Object.hasOwn(GAP_LABELS, key)).map((key) => GAP_LABELS[key]))]
    : [];
  const body = [
    mode === "test" ? "DPA Help Center: TEST credit repair referral" : "DPA Help Center: Credit repair referral",
    `Name: ${name}`,
    `Phone: ${lead.phone}`,
    `Email: ${email}`,
    `State: ${lead.state}`,
    `Readiness: ${lead.score}%`,
    `Prep areas: ${gaps.join(", ") || "None recorded"}`,
    `Plan: ${PHIL_PLAN_LABEL}`,
    "Reply Got it or Yes received.",
  ].join("\n");

  return { to, body, synthetic: mode === "test" };
}

export function isReferralAcknowledgement(body) {
  return typeof body === "string" && /^(?:got\s+it|yes\s+received)[.!]?$/i.test(body.trim());
}

// Reply ingress must verify provider authentication and choose a single pending
// referral before calling this predicate. Commit the acknowledgement atomically.
export function matchesReferralAcknowledgement({ referral, channel, sender, body, verified, automated }) {
  if (verified !== true || automated !== false || !referral || referral.acknowledgedAt ||
      !isReferralAcknowledgement(body)) return false;
  if (channel === "sms") return E164.test(sender ?? "") && sender === referral.smsRecipient;
  if (channel !== "email") return false;
  const address = emailAddress(sender);
  return Boolean(address && address === emailAddress(referral.emailRecipient));
}

export function isReferralReminderDue({ referral, now }) {
  if (!referral || referral.acknowledgedAt || referral.reminderClaimedAt) return false;
  const sentAt = Date.parse(referral.sentAt);
  const checkAt = Date.parse(now);
  return Number.isFinite(sentAt) && Number.isFinite(checkAt) && checkAt - sentAt >= 7_200_000;
}
