import assert from "node:assert/strict";
import test from "node:test";
import { makeJourneySms } from "../supabase/functions/_shared/dpa-journey.ts";
import { dpaReadinessSmsSegments } from "../manager/dpa-readiness-templates.mjs";

const destinations = {
  prephub_autopilot_webinar_link: "workshop-token",
  prephub_issue_entry_link: "application-token",
  prephub_issue_application_ref: "application-ref",
  prephub_mint_journey_link: "abcdefghijklmnopqrstuvwxyz".slice(0, 22),
};
const compact = "https://dpahelpcenter.com/j/#" + destinations.prephub_mint_journey_link;

test("ready journey uses approved FL, GA, and unknown headlines within two segments", async () => {
  for (const [assessment, offer] of [
    [{state:"FL",zip:"32801"}, "Get up to $35,000 for those who qualify, program rules apply."],
    [{state:"GA",zip:"30303"}, "Get up to $12,500 for those who qualify, program rules apply."],
    [{state:"FL",zip:"30303"}, "Assistance Starts Here."],
  ]) {
    const db = {
      async rpc(name, args) {
        if (name === "prephub_mint_journey_link") {
          assert.deepEqual(args.p_actions, [
            {action:"workshop",url:"https://www.dpahelpcenter.com/prephub/video.html#workshop-id"},
            {action:"application",url:"https://www.dpahelpcenter.com/application/?ref=application-ref#entry=application-token"},
          ]);
        }
        return {data:destinations[name]};
      },
      from(table) {
        const chain = {
          upsert: () => chain, select: () => chain, eq: () => chain,
          single: async () => ({data:table === "prephub_leads" ? {assessment} : {id:"workshop-id"}}),
        };
        return chain;
      },
    };
    const body = await makeJourneySms(db,{step:"ready",lead_id:"demo",workshop_id:"workshop"});
    assert.equal(body,"DPA Help Center: 100% ready! Credit, Income, Employment, Taxes. " +
      offer + " " + compact + " Reply STOP to opt out.");
    assert.ok(dpaReadinessSmsSegments(body).segments <= 2);
  }
});
