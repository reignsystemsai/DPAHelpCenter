import {test} from "node:test";
import assert from "node:assert/strict";
import {issueDotAttribution,verifyDotAttribution} from "../supabase/functions/_shared/dot-attribution.mjs";

const now = Date.UTC(2026,11,12,8);
const secret = "local-fixture-signing-key-not-a-production-value";

test("Dot binds a handoff link to its contact, purpose, and expiry", async () => {
  const token = await issueDotAttribution({contact:"391446899",purpose:"assessment",secret,now});
  assert.equal((await verifyDotAttribution({token,purpose:"assessment",secret,now})).contact,"391446899");
  assert.equal(await verifyDotAttribution({token,purpose:"registration",secret,now}),null);
  assert.equal(await verifyDotAttribution({token:token.replace("391446899","1410084545"),purpose:"assessment",secret,now}),null);
  assert.equal(await verifyDotAttribution({token,purpose:"assessment",secret,now:now+86_401_000}),null);
});

test("Dot leaves a generic link when no signing secret is configured",async () => {
  assert.equal(await issueDotAttribution({contact:"391446899",purpose:"assessment",secret:"",now}),null);
});
