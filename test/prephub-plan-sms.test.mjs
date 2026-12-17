import assert from "node:assert/strict";
import test from "node:test";
import { prephubPlanSms, resolveDpaOfferState } from "../manager/dpa-state-offer.mjs";
import { dpaReadinessSmsSegments } from "../manager/dpa-readiness-templates.mjs";
import { prephubEntry } from "../supabase/functions/_shared/prephub-entry.ts";
import { postWithContactCardFallback } from "../supabase/functions/_shared/prephub-sms-contact-card.ts";

test("a definite media rejection falls back to the same SMS exactly once", async () => {
  const form={To:"+13055550100",Body:"DPA Help Center: Welcome.",MediaUrl:"https://example.com/contact.vcf"};
  const attempts=[];
  const result=await postWithContactCardFallback(async payload=>{
    attempts.push(payload);
    return attempts.length===1?Response.json({code:21622},{status:400}):Response.json({sid:"accepted"},{status:201});
  },form);
  assert.equal(result.status,201);
  assert.deepEqual(attempts,[form,{To:form.To,Body:form.Body}]);
});

test("an accepted or ambiguous send cannot produce a duplicate fallback", async () => {
  const form={To:"+13055550100",Body:"DPA Help Center: Welcome.",MediaUrl:"https://example.com/contact.vcf"};
  for(const [status,body] of [[201,{sid:"accepted"}],[500,{code:0}],[400,{code:21622,sid:"accepted"}]]){
    let attempts=0;
    const result=await postWithContactCardFallback(async ()=>{
      attempts++;
      return Response.json(body,{status});
    },form);
    assert.equal(result.status,status);
    assert.equal(attempts,1);
  }
});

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

test("not-ready leads get the state-specific Let's talk text with a personal link in two segments or fewer", async () => {
  const { letsTalkSms } = await import("../manager/dpa-state-offer.mjs");
  const url = "https://www.dpahelpcenter.com/book/?t=3f1a2b3c-1234-5678-9abc-def012345678.0123456789abcdef";
  for (const [state, amount] of [["FL","$35,000 toward down payment / closing costs in FL"],["GA","$12,500 toward down payment / closing costs in GA"],[null,null]]) {
    const body = letsTalkSms({ firstName: "Christopher", state, url });
    assert.ok(body.startsWith("DPA Help Center: Christopher, let's talk. You're closer than you think!"));
    if (amount) assert.ok(body.includes(amount)); else assert.ok(!/\$\d/.test(body));
    assert.ok(body.endsWith(url + " Reply STOP to opt out."));
    assert.ok(dpaReadinessSmsSegments(body).segments <= 2, body.length + " chars");
  }
});
