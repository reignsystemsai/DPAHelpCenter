import assert from "node:assert/strict";
import test from "node:test";
import { prepareInstagramOperatorDraft } from "./ig-operator-follow-up.mjs";

const inboundAt = "2026-12-11T16:00:00Z";
const inboundTime = Date.parse(inboundAt);
const day = 86_400_000;
const conversation = {
  contactId: "test-contact",
  lastInboundId: "test-inbound",
  lastInboundAt: inboundAt,
  automationPaused: true,
  optedOut: false,
  purpose: "support",
  unresolvedSupportRequest: true,
  draftText: "Would you like me to help with the assessment link?",
};

test("drafts for manual Inbox delivery in the standard window", () => {
  assert.deepEqual(prepareInstagramOperatorDraft(conversation, inboundTime + day - 1), {
    ok: true,
    contactId: conversation.contactId,
    lastInboundId: conversation.lastInboundId,
    draftText: conversation.draftText,
    delivery: "manual_manychat_inbox",
    window: "standard",
    expiresAt: "2026-12-12T16:00:00.000Z",
  });
});

test("uses the Human Agent window starting at 24 hours", () => {
  const draft = prepareInstagramOperatorDraft(conversation, inboundTime + day);
  assert.equal(draft.ok, true);
  assert.equal(draft.window, "human_agent");
  assert.equal(draft.delivery, "manual_manychat_inbox");
  assert.equal(draft.expiresAt, "2026-12-18T16:00:00.000Z");
});

test("rejects promotion and completed requests in the Human Agent window", () => {
  for (const change of [{ purpose: "promotion" }, { unresolvedSupportRequest: false }]) {
    assert.deepEqual(prepareInstagramOperatorDraft({ ...conversation, ...change }, inboundTime + day), {
      ok: false,
      reason: "human_agent_requires_open_support_request",
    });
  }
});

test("rejects expired replies at the seven-day cutoff", () => {
  assert.equal(prepareInstagramOperatorDraft(conversation, inboundTime + day * 7 - 1).ok, true);
  assert.equal(prepareInstagramOperatorDraft(conversation, inboundTime + day * 7).reason, "window_expired");
});

test("requires verified inbound identity and timestamp", () => {
  const updated = (change) => prepareInstagramOperatorDraft({ ...conversation, ...change }, inboundTime);
  assert.equal(updated({ lastInboundId: "" }).reason, "missing_inbound_message");
  assert.equal(updated({ lastInboundAt: "2026-12-11T16:00:00" }).reason, "missing_inbound_message");
  assert.equal(updated({ lastInboundAt: "2026-12-11T17:00:00Z" }).reason, "invalid_timestamp");
});

test("requires verified outreach permission, paused automation, and a nonempty draft", () => {
  const updated = (change) => prepareInstagramOperatorDraft({ ...conversation, ...change }, inboundTime);
  assert.equal(updated({ optedOut: true }).reason, "outreach_not_permitted");
  assert.equal(updated({ optedOut: undefined }).reason, "outreach_not_permitted");
  assert.equal(updated({ automationPaused: false }).reason, "pause_automation_first");
  assert.equal(updated({ draftText: " " }).reason, "empty_draft");
});
