import assert from "node:assert/strict";
import test from "node:test";
import { isCodeJob } from "../../cody-code.mjs";

test("isCodeJob accepts a lowercase code: prefix after whitespace and rejects a later mention", () => {
  assert.equal(isCodeJob("  code: Fix the login form"), true);
  assert.equal(isCodeJob("Please explain the dress CODE for dinner"), false);
});
