import {test} from "node:test";
import assert from "node:assert/strict";
import {reviewEvidence,transcriptTurns} from "./call-review.mjs";

test("review links the model-selected line to actual transcript evidence",()=>{
 const turns=transcriptTurns([{role:"daisy",text:"Hello"},{role:"client",text:"What do you mean? Email me at name@example.com"}]);
 const result=reviewEvidence({turn:2,issue:"The caller asked for clarification"},turns,"completed");
 assert.equal(result.turn_number,2);
 assert.equal(result.quote,"What do you mean? Email me at [email]");
});
test("unavailable lines never become invented quotes",()=>{
 const turns=transcriptTurns([{role:"daisy",text:"This is Daisy. Call back at (305) 555-0123."}]);
 const result=reviewEvidence({turn:9,issue:"The caller hung up"},turns,"voicemail");
 assert.equal(result.evidence_mode,"rule");
 assert.match(result.quote,/\[phone\]/);
 assert.match(reviewEvidence({},[],"failed").issue,/No transcript/);
});
