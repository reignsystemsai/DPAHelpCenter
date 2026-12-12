import assert from "node:assert/strict";
import { test } from "node:test";
import { nextPrepHubWebinar } from "../manager/prephub-webinar-schedule.mjs";
import { planLiveDelivery, renderLiveDelivery } from "../webinar/prephub-live/delivery-plan.mjs";

const hour = 60 * 60 * 1000;
const event = nextPrepHubWebinar(Date.parse("2026-12-12T00:00:00Z"));
const earlyRegistrant = { event, registeredAt: event - 48 * hour };

test("December event stays on the last Tuesday at 7 PM Eastern", () => {
  assert.equal(new Date(event).toISOString(), "2026-12-30T00:00:00.000Z");
  const summer = nextPrepHubWebinar(Date.parse("2027-07-01T00:00:00Z"));
  assert.equal(new Date(summer).toISOString(), "2027-07-27T23:00:00.000Z");
});

test("delivery covers confirmation and three reminders, with SMS only after opting in", () => {
  const kinds = ["confirmed", "1d", "1h", "start"];
  const eventTimes = [earlyRegistrant.registeredAt, event - 24 * hour, event - hour, event];
  const emailOnly = planLiveDelivery(earlyRegistrant);
  assert.deepEqual(emailOnly.map(item => item.kind), kinds);
  assert.deepEqual(emailOnly.map(item => item.at), eventTimes);
  assert.ok(emailOnly.every(item => item.channel === "email"));
  assert.deepEqual(planLiveDelivery({ ...earlyRegistrant, smsOptIn: true }).filter(item => item.channel === "sms").map(item => item.kind), kinds);
  assert.deepEqual(planLiveDelivery({ event, registeredAt: event - 1 }).map(item => item.kind), ["confirmed", "start"]);
});

test("replay waits for the recording and includes attendees and no-shows", () => {
  const recordingReadyAt = event + hour;
  for (const attended of [true, false]) {
    const jobs = planLiveDelivery({ ...earlyRegistrant, attended, recordingReadyAt, smsOptIn: true });
    assert.deepEqual(jobs.filter(item => item.kind === "replay"), [
      { kind: "replay", at: recordingReadyAt, expiresAt: null, channel: "email" },
      { kind: "replay", at: recordingReadyAt, expiresAt: null, channel: "sms" },
    ]);
  }
  assert.ok(!planLiveDelivery({ ...earlyRegistrant, recordingReadyAt: event - 1 }).some(item => item.kind === "replay"));
});

test("replay messages use the recording link and safely render the recipient name", () => {
  const details = { event, first: "<Lee>", join: "https://example.invalid/live", replay: "https://example.invalid/replay",
    address: "Example publisher address", unsubscribe: "https://example.invalid/unsubscribe" };
  const email = renderLiveDelivery({ kind: "replay", channel: "email" }, details);
  assert.match(email.html, /&lt;Lee&gt;/);
  assert.match(email.html, /https:\/\/example\.invalid\/replay/);
  assert.doesNotMatch(email.html, /https:\/\/example\.invalid\/live/);
  assert.match(renderLiveDelivery({ kind: "replay", channel: "sms" }, details).text, /replay.*Reply STOP/);
  assert.throws(() => renderLiveDelivery({ kind: "replay", channel: "email" }, { ...details, replay: "" }));
});
