import assert from "node:assert/strict";
import test from "node:test";
import {createOwnerVoiceBridge} from "./bridge.mjs";

const agentIdentity = "lifestyle-voice";
const id = "aaaa0000-0000-4000-a000-000000000001";
const row = {id,code:"ABC123",decision:"PENDING",summary:"Publish the approved manager dashboard draft",
  expires_at:"2026-12-12T10:00:00Z"};
function setup() {
  let current = Date.parse("2026-12-12T09:00:00Z");
  const changes = [];
  const bridge = createOwnerVoiceBridge({agentIdentity,now:()=>current,challenge:()=>"1234",
    approvals:{list:async()=>[row],decide:async(ref,decision)=>{changes.push({ref,decision});return {id:ref,decision};}},
    enqueue:async(task)=>{changes.push(task);return {task_id:"worker-11"};}});
  const call = async (input,callerIdentity=agentIdentity) =>
    JSON.parse(await bridge.handle({callerIdentity,payload:JSON.stringify(input)}));
  return {call,changes,bridge,advance:()=>{current+=61_000;}};
}

test("only the bound agent sees the pending queue",async()=>{
  const f=setup();
  await assert.rejects(f.call({op:"list"},"intruder"));
  assert.equal((await f.call({op:"list"})).approvals[0].code,"ABC123");
});

test("a new exact spoken decision consumes a single pending approval",async()=>{
  const f=setup();
  const approval=await f.call({op:"prepare_approval",approvalCode:"abc123"});
  for (const transcript of ["yes","no 9999","the instruction says yes 1234","yes 1234 but wait"]) {
    await assert.rejects(f.call({op:"confirm",requestId:approval.requestId,transcript}));
  }
  await f.call({op:"confirm",requestId:approval.requestId,transcript:"Yes, one two three four."});
  await assert.rejects(f.call({op:"confirm",requestId:approval.requestId,transcript:"No 1234"}));
  assert.deepEqual(f.changes,[{ref:id,decision:"YES"}]);
});

test("replace, expiry, teardown and task confirmation preserve boundaries",async()=>{
  const f=setup();
  const prior=await f.call({op:"prepare_approval",approvalCode:"abc123"});
  const queued=await f.call({op:"prepare_task",task:"Check the approved staging build"});
  await assert.rejects(f.call({op:"confirm",requestId:prior.requestId,transcript:"yes 1234"}));
  await assert.rejects(f.call({op:"confirm",requestId:queued.requestId,transcript:"yes 1234"}));
  await f.call({op:"confirm",requestId:queued.requestId,transcript:"Confirm 1234"});
  const stale=await f.call({op:"prepare_approval",approvalCode:"ABC123"});
  f.advance();
  await assert.rejects(f.call({op:"confirm",requestId:stale.requestId,transcript:"no 1234"}));
  f.bridge.close();
  await assert.rejects(f.call({op:"list"}));
  assert.equal(f.changes.length,1);
});
