import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("Millie's skill sheet links to her local operating documents", async () => {
  const sheet = await readFile(new URL("manychat-skill-sheet.md", import.meta.url), "utf8");
  assert.equal(sheet.split("\n")[0], "# ManyChat Expert, Auditor, Implementor and Engagement Growth Lead.");
  for (const file of ["knowledge.md", "first-plan.md", "SKILL.md"]) {
    assert.ok(sheet.includes(`](${file})`));
    await readFile(new URL(file, import.meta.url));
  }
});

test("the DM scoring rubric has ten numbered checks", async () => {
  const sheet = await readFile(new URL("manychat-skill-sheet.md", import.meta.url), "utf8");
  const audit = sheet.split("## Audit every DM conversation")[1].split("## ")[0];
  assert.deepEqual([...audit.matchAll(/^(\d+)\. /gm)].map(m => Number(m[1])),
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
});
