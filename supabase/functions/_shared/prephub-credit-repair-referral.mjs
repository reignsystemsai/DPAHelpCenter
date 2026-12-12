export const SHARE_CONSENT_VERSION = "credit-repair-partner-v1";
export const CREDIT_REPAIR_PARTNER_SECRET = "prephub_credit_repair_partner_phil";

const PLAN_LABELS = {
  full: "First-Time Homebuyer Credit Pathway",
  sweep: "Credit Sweep + Tradeline Assessment",
};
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

export function referralDestination({ mode, partner, ownerPhone, synthetic }) {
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

export function buildReferral({ lead, consent, mode, partner, ownerPhone }) {
  if (!lead || !UUID.test(lead.id ?? "")) return null;

  const plan = Object.hasOwn(PLAN_LABELS, lead.planKey) ? PLAN_LABELS[lead.planKey] : null;
  if (!plan || consent?.granted !== true || consent.version !== SHARE_CONSENT_VERSION ||
      consent.partnerId !== partner?.id || consent.leadId !== lead.id ||
      consent.planKey !== lead.planKey || !Number.isFinite(Date.parse(consent.grantedAt))) {
    return null;
  }

  const to = referralDestination({ mode, partner, ownerPhone, synthetic: lead.synthetic });
  if (!to) return null;

  const name = typeof lead.name === "string" ? lead.name.trim() : "";
  const email = typeof lead.email === "string" ? lead.email.trim() : "";
  if (!/^[\p{L}\p{M} .’'\-]{1,90}$/u.test(name) ||
      !/^[^\s@\r\n]+@[^\s@\r\n]+\.[^\s@\r\n]+$/.test(email) ||
      email.length > 160 || !E164.test(lead.phone ?? "") ||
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
    `Plan: ${plan}`,
    "Reply Got it or Yes received.",
  ].join("\n");

  return { to, body, synthetic: mode === "test" };
}

export function isReferralAcknowledgement(body) {
  return typeof body === "string" && /^(?:got\s+it|yes\s+received)[.!]?$/i.test(body.trim());
}
