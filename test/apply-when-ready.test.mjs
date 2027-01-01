import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { canApply } from "../supabase/functions/_shared/can-apply.ts";
const read = f => readFileSync(new URL("../" + f, import.meta.url), "utf8");
test("only ready people start an application, and a started one always opens", () => {
  const lead = (nurture_track, current_readiness_score, program_match) => ({ nurture_track, current_readiness_score, assessment: { program_match } });
  for (const yes of [lead("dpa", 100), lead("prephub", 100), lead("prephub", 80, { now: 1 }), lead("prephub", 60, { apply: true })]) assert.equal(canApply(yes), true);
  for (const no of [lead("prephub", 80), lead("prephub", 80, { now: 0, close: 2, apply: false }), lead("prephub", null), null]) assert.equal(canApply(no), false);
  assert.equal(canApply(lead("prephub", 40), true), true);
});
test("the server checks before anything is saved, and the page sends them to PREPHUB", () => {
  const fn = read("supabase/functions/prephub-application/index.ts"), page = read("application/application.js");
  assert.ok(fn.indexOf("if (!canApply(") > 0 && fn.indexOf("if (!canApply(") < fn.indexOf("body.action === 'cancelCoBorrower'"));
  assert.match(page, /if \(result\.notReady\)/); assert.match(page, /'\/prephub\/\?lead='/);
});
