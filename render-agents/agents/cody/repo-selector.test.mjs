import assert from "node:assert/strict";
import test from "node:test";
import { parseRepo } from "../../cody-code.mjs";

test("parseRepo resolves mixed-case short names and rejects unknown repos", () => {
  assert.equal(parseRepo("REPO: dPaHelpCeNtEr"), "reignsystemsai/DPAHelpCenter");
  assert.equal(parseRepo("REPO: unknown-repo"), null);
});
