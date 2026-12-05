import {test} from "node:test";
import assert from "node:assert/strict";
import {renderLeadTextDraft} from "../manager/prephub-sms-redesign.mjs";
import {renderWelcomeBanner} from "../supabase/functions/_shared/prephub-welcome-banner.mjs";

const args={firstName:"Douglas",score:100,slug:"douglas-t"};
test("Florida welcome uses the approved copy, line breaks, and readable path",()=>{
  assert.equal(renderLeadTextDraft({...args,selectedState:"Florida"}),[
    "Hi Douglas, it's Douglas Thompson with DPA Help Center.",
    "Good news: you may qualify for up to $35,000 toward your down payment and closing costs.",
    "1 · WATCH - Getting Started video - dpahelpcenter.com/video",
    "2 · APPLY - Your application (about 10 min) - dpahelpcenter.com/douglas-t",
    "Questions? Just reply here. Reply STOP to opt out.",
  ].join("\n\n"));
});
test("Georgia follows the selected state and neither ZIP nor area code supplies a state",()=>{
  assert.match(renderLeadTextDraft({...args,selectedState:"GA",phone:"+16892828783",zip:"32801"}),/\$12,500/);
  assert.doesNotMatch(renderLeadTextDraft({...args,zip:"30303",phone:"+13055189384"}),/\$|#/);
});
test("PREPHUB follow-ups keep the next section and accept numbered collisions",()=>{
  assert.match(renderLeadTextDraft({...args,score:75,section:"taxes",slug:"douglas-t-2"}),/75% ready\. Next up in PREPHUB: Taxes\./);
  assert.throws(()=>renderLeadTextDraft({...args,slug:"douglas-t#anything"}));
});
test("both state banners produce valid, small and visually distinct MMS PNGs",async()=>{
  const [fl,ga]=await Promise.all(["FL","GA"].map(state=>renderWelcomeBanner("Douglas",state)));
  for(const png of [fl,ga]){
    assert.deepEqual(Array.from(png.slice(0,8)),[137,80,78,71,13,10,26,10]);
    assert.ok(png.length<300_000);
    const view=new DataView(png.buffer);
    assert.equal(view.getUint32(16),900);
    assert.equal(view.getUint32(20),420);
  }
  assert.notDeepEqual(fl,ga);
});
