import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("Millie's skill sheet preserves the review cadence, scoring and content scope", () => {
  const sheet = readFileSync(new URL("./manychat-skill-sheet.md", import.meta.url), "utf8");
  assert.equal(sheet.split("\n")[0], "# ManyChat Expert, Auditor, Implementor and Engagement Growth Lead");
  assert.match(sheet, /Helix wakes Millie every 3 hours/i);
  assert.match(sheet, /Audit every Instagram DM conversation/i);
  assert.match(sheet, /1[–-]10\** score/);
  assert.match(sheet, /Report each result to Helix/i);
  assert.match(sheet, /existing posts only.*no new content/i);
});
