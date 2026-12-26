import test from "node:test"; import assert from "node:assert/strict"; import {readFileSync} from "node:fs";
const s=readFileSync("supabase/functions/prephub-sms/index.ts","utf8");
test("texts use the client ID the claim really returns",()=>{assert.doesNotMatch(s,/job\.lead_id/);});
test("one broken text cannot strand the rest, and is never sent twice",()=>{assert.match(s,/for\(const job of jobs\)try\{/);assert.match(s,/job\.dispatched\s*\?rpc\("prephub_sms_complete"/);assert.ok(s.indexOf("job.dispatched=true")<s.indexOf("let receipt=await twilio(account,endpoint,attachCard"));});
