const DAY_MS = 24 * 60 * 60 * 1000;
const HUMAN_AGENT_WINDOW_MS = 7 * DAY_MS;
const INBOUND_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

/**
 * Prepare an operator-only draft from verified conversation state. Callers must
 * resolve one Instagram contact and obtain the last inbound message from the
 * provider timeline. The draft expires against that message's timestamp.
 */
export function prepareInstagramOperatorDraft({
  contactId,
  lastInboundId,
  lastInboundAt,
  automationPaused,
  optedOut,
  purpose,
  unresolvedSupportRequest,
  draftText,
}, now = Date.now()) {
  if (!contactId || !lastInboundId || !INBOUND_TIMESTAMP.test(lastInboundAt ?? "")) {
    return { ok: false, reason: "missing_inbound_message" };
  }

  const sentAt = Date.parse(lastInboundAt);
  if (!Number.isFinite(now) || !Number.isFinite(sentAt) || sentAt > now) {
    return { ok: false, reason: "invalid_timestamp" };
  }
  if (optedOut !== false) {
    return { ok: false, reason: "outreach_not_permitted" };
  }
  if (automationPaused !== true) {
    return { ok: false, reason: "pause_automation_first" };
  }

  const age = now - sentAt;
  if (age >= HUMAN_AGENT_WINDOW_MS) {
    return { ok: false, reason: "window_expired" };
  }
  const humanAgent = age >= DAY_MS;
  if (humanAgent && (purpose !== "support" || unresolvedSupportRequest !== true)) {
    return { ok: false, reason: "human_agent_requires_open_support_request" };
  }

  const text = typeof draftText === "string" ? draftText.trim() : "";
  if (!text) {
    return { ok: false, reason: "empty_draft" };
  }

  return {
    ok: true,
    contactId,
    lastInboundId,
    draftText: text,
    delivery: "manual_manychat_inbox",
    window: humanAgent ? "human_agent" : "standard",
    expiresAt: new Date(sentAt + (humanAgent ? HUMAN_AGENT_WINDOW_MS : DAY_MS)).toISOString(),
  };
}
