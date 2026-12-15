import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("Millie's skill links to the live ManyChat approval rules", () => {
  const read = file => readFileSync(new URL(file, import.meta.url), "utf8");
  assert.match(read("SKILL.md"), /\]\(manychat-rules\.md\)/);
  assert.match(read("manychat-rules.md"), /never change or publish anything in live ManyChat without Doug’s explicit YES/i);
});
