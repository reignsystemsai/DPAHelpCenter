import assert from "node:assert/strict";
import test from "node:test";
import { cleanEmail } from "./flow.mjs";
import { readinessReply } from "./copy.mjs";
import { conversationState, easternNight, liveTimeout, nextFromSavedStep, sweepDecision } from "./follow-up.mjs";
import { runNightlySweep } from "./sweep.mjs";

const now = Date.parse("2026-12-15T04:00:00Z");
const turn = (id, direction, hoursAgo, body = "Hello") =>
  ({ id, direction, occurred_at: new Date(now - hoursAgo * 3_600_000).toISOString(), body });
const stalled = {
  contact: "501",
  fields: { stage: "timeline", state: "FL", score: 50, areas: ["credit", "income"], plan: "credit" },
  thread: [turn("a", "inbound", 7), turn("b", "outbound", 6, "About how long will that take?")],
};
const returned = {
  contact: "502",
  fields: { stage: "readiness", state: "GA" },
  thread: [turn("a", "inbound", 168), turn("b", "outbound", 168, "Start here"),
    turn("c", "inbound", 0, "I did it already")],
};

test("Test 10: corrected email, Com follow-up, and the exact authorized Casey fixture reply", () => {
  const email = "caseyjordan7@example.com";
  assert.equal(cleanEmail("CaseyJordan 7@example.con"), email);
  assert.equal(cleanEmail("Com", "CaseyJordan 7@example.con"), email);
  const bubble = readinessReply({ name: "Casey", score: 50, areaKeys: ["credit", "income"] });
  assert.equal(bubble.text, "Got it, Casey! 😊\n\nPREPHUB shows you're at 50%, with 2 areas left to work on: credit, and income & debts.\n\nInside PREPHUB you'll see a plan for each one. Which one would you like to start with?");
});

test("opens nightly in Eastern time in winter and summer", () => {
  assert.equal(easternNight(now), "2026-12-14");
  assert.equal(easternNight(now - 3_600_000), null);
  assert.equal(easternNight(Date.parse("2027-06-21T03:00:00Z")), "2027-06-20");
});

test("a week-old thread resumes at the email prompt when the lead comes back", async () => {
  const snapshot = conversationState(returned, now);
  assert.equal(snapshot.returning, true);
  assert.equal(snapshot.summary.last_step, "readiness");
  const reply = await nextFromSavedStep(snapshot);
  assert.equal(reply.next_stage, "email");
  assert.match(reply.bubble.text, /send me the email/);
  assert.doesNotMatch(reply.bubble.text, /assessment|Start here|Hey/);
});

test("summarizes the exact stage and skips closed windows, human assignments, and stop messages", () => {
  const decision = sweepDecision(stalled, now);
  assert.equal(decision.kind, "skip");
  assert.equal(decision.summary.plan, "Credit");
  assert.equal(sweepDecision({ ...stalled, thread: [turn("a", "inbound", 24), turn("b", "outbound", 23)] }, now).kind, "skip");
  assert.equal(sweepDecision({ ...stalled, assignedToDoug: true }, now).kind, "skip");
  assert.equal(sweepDecision({ ...stalled, stopReason: "closed" }, now).kind, "skip");
  assert.equal(sweepDecision({ ...stalled, fields: { stage: "wrap" } }, now).kind, "skip");
  assert.equal(sweepDecision({ ...returned, thread: [turn("c", "inbound", 0, "I'm going through something")] }, now).kind, "skip");
});

test("only the active Live card can time out once after an hour", () => {
  const input = turn("a", "inbound", 2, "yes");
  const output = { ...turn("b", "outbound", 1, "Live card"), event_id: "card-a" };
  for (const [stage, next] of [["first_live","readiness"], ["timeline_live","wrap"]]) {
    const conversation = { fields: { stage, live_card_event: "card-a" }, thread: [input, output] };
    assert.equal(liveTimeout(conversation, now - 1), null);
    assert.equal(liveTimeout(conversation, now), next);
    assert.equal(liveTimeout({ ...conversation, fields: { stage: next } }, now), null);
    assert.equal(liveTimeout({ ...conversation, thread: [...conversation.thread, turn("c","inbound", 0, "Save my spot")] }, now), null);
    assert.equal(sweepDecision(conversation, now).kind, "skip");
  }
});

test("sweep only delivers reserved work, marks ambiguous delivery, and recaps confirmed counts", async () => {
  const observed = [];
  const result = await runNightlySweep({
    now, conversations: [stalled, returned], persistSummary: async () => true,
    claim: async event => (observed.push(event.kind), true),
    deliver: async event => {
      if (event.kind === "answer") throw Error("network");
      return "accepted";
    },
    finish: async (_event, status) => observed.push(status),
    recap: async night => observed.push(night),
  });
  assert.deepEqual(observed, ["answer", "uncertain", "2026-12-14"]);
  assert.deepEqual(result, { status: "completed", answered: 0, nudged: 0, uncertain: 1 });
});
