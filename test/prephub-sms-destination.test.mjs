import assert from "node:assert/strict";
import test from "node:test";
import {outboundSmsRecipient,SMS_SENDER_PHONE,TEST_PHONE} from "../supabase/functions/prephub-sms/policy.mjs";

test("only a valid recipient can be used, and the sender cannot be a recipient", () => {
  assert.equal(outboundSmsRecipient(TEST_PHONE),true);
  assert.equal(outboundSmsRecipient("+14075550123"),false);
  assert.equal(outboundSmsRecipient("+14075550234"),true);
  assert.equal(outboundSmsRecipient(SMS_SENDER_PHONE),false);
  assert.equal(outboundSmsRecipient("+15550100004"),false);
  assert.equal(outboundSmsRecipient(null),false);
  assert.equal(outboundSmsRecipient("689-282-8783"),false);
});
