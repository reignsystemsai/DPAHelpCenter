import assert from "node:assert/strict";
import test from "node:test";
import {agentsReportMessages,isOwnerAgentsReport,outboundSmsRecipient,SMS_SENDER_PHONE,TEST_PHONE} from "../supabase/functions/prephub-sms/policy.mjs";

test("only a valid recipient can be used, and the sender cannot be a recipient", () => {
  assert.equal(outboundSmsRecipient(TEST_PHONE),true);
  assert.equal(outboundSmsRecipient("+14075550123"),false);
  assert.equal(outboundSmsRecipient("+14075550234"),true);
  assert.equal(outboundSmsRecipient(SMS_SENDER_PHONE),false);
  assert.equal(outboundSmsRecipient("+15550100004"),false);
  assert.equal(outboundSmsRecipient(null),false);
  assert.equal(outboundSmsRecipient("689-282-8783"),false);
});

test("long agents reports preserve each complete line and the idle count across Twilio messages", () => {
  const report = [...Array(15)].map((_, index) => `Agent ${index}: ${"a".repeat(110)}`).concat("Idle agents: 7").join("\n");
  const messages = agentsReportMessages(report);
  assert.equal(messages.length, 2);
  assert(messages.every(message => message.length <= 1500));
  assert.equal(messages.join("\n"), report);
});

test("the agents report command selects only the verified owner SMS route", () => {
  const message = { From: TEST_PHONE, To: SMS_SENDER_PHONE, MessageSid: "SM" + "a".repeat(32), Body: " Agents  REPORT " };
  assert.equal(isOwnerAgentsReport(new URLSearchParams(message)), true);
  for (const change of [
    { From: "+14075550234" }, { To: TEST_PHONE }, { MessageSid: "MM" + "a".repeat(32) },
    { NumMedia: "1" }, { OptOutType: "STOP" }, { Body: "YES" }, { Body: "Approved" },
    { Body: "agents report on Daisy" },
  ]) {
    assert.equal(isOwnerAgentsReport(new URLSearchParams({ ...message, ...change })), false);
  }
});
