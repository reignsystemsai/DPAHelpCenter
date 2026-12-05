import assert from "node:assert/strict";
import test from "node:test";
import { prephubPlanSms, resolveDpaOfferState } from "../manager/dpa-state-offer.mjs";
import { dpaReadinessSmsSegments } from "../manager/dpa-readiness-templates.mjs";
import { prephubEntry } from "../supabase/functions/_shared/prephub-entry.ts";

test("75% and lower readiness use the lead's next section and a one-tap link", async () => {
  const db = { async rpc(name, params) {
    assert.equal(name,"prephub_issue_entry_link");
    assert.deepEqual(params,{p_lead:"fixture",p_destination:"prephub"});
    return {data:"fixture-entry-token"};
  }};
  const url = await prephubEntry(db,"fixture");
  assert.equal(url,"https://www.dpahelpcenter.com/prephub/open.html#fixture-entry-token");
  for (const [score, section, assessment, expected] of [
    [75,"taxes",{state:"FL",zip:"32801"},"75% ready. Next: Taxes. Get up to $35,000. For those who qualify, program rules apply."],
    [50,"job",{state:"GA",zip:"30303"},"50% ready. Next: Employment. Get up to $12,500. For those who qualify, program rules apply."],
    [0,"credit",{zip:"10001"},"0% ready. Next: Credit. Down payment assistance starts here."],
  ]) {
    const body = prephubPlanSms({firstName:"Alex",score,section,state:resolveDpaOfferState({assessment}),url});
    assert.equal(body,"DPA Help Center: Welcome to PREPHUB, Alex. "+expected+" "+url+" Reply STOP to opt out.");
    assert.ok(dpaReadinessSmsSegments(body).segments<=2);
  }
});
