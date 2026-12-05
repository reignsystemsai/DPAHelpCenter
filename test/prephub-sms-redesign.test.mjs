import {test} from "node:test";
import assert from "node:assert/strict";
import {renderLeadTextDraft} from "../manager/prephub-sms-redesign.mjs";
import {renderWelcomeBanner} from "../supabase/functions/_shared/prephub-welcome-banner.mjs";

const videoUrl="https://dpahelpcenter.com/j/#"+"a".repeat(22);
const applicationUrl="https://dpahelpcenter.com/j/#"+"b".repeat(22);
const prepUrl="https://www.dpahelpcenter.com/prephub/open.html#example";
const args={firstName:"Douglas",score:100,videoUrl,nextUrl:applicationUrl};
test("Florida welcome preserves copy and uses the existing tracked links",()=>{
  assert.equal(renderLeadTextDraft({...args,selectedState:"Florida"}),[
    "Hi Douglas, it's Douglas Thompson with DPA Help Center.",
    "Good news: you may qualify for up to $35,000 toward your down payment and closing costs.",
    "1 · WATCH - Getting Started video - "+videoUrl,
    "2 · APPLY - Your application (about 10 min) - "+applicationUrl,
    "Questions? Just reply here. Reply STOP to opt out.",
  ].join("\n\n"));
});
test("Georgia follows the selected state and neither ZIP nor area code supplies a state",()=>{
  assert.match(renderLeadTextDraft({...args,selectedState:"GA",phone:"+16892828783",zip:"32801"}),/\$12,500/);
  assert.doesNotMatch(renderLeadTextDraft({...args,zip:"30303",phone:"+13055189384"}),/\$/);
});
test("PREPHUB uses the original entry link and rejects unapproved destinations",()=>{
  const message=renderLeadTextDraft({...args,score:75,section:"taxes",nextUrl:prepUrl});
  assert.match(message,/75% ready\. Next up in PREPHUB: Taxes\./);
  assert.ok(message.includes(prepUrl));
  assert.throws(()=>renderLeadTextDraft({...args,nextUrl:"https://dpahelpcenter.com/douglas-t"}));
  assert.throws(()=>renderLeadTextDraft({...args,videoUrl:"https://dpahelpcenter.com/video"}));
  assert.throws(()=>renderLeadTextDraft({...args,videoUrl:"https://example.org/j/#"+"a".repeat(22)}));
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
