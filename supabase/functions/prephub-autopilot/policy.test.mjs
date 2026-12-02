import { test } from "node:test";
import assert from "node:assert/strict";
import { callGuard, callZone, federalHoliday, plan } from "./policy.mjs";
import { renderNurtureEmail, templates } from "../../../manager/nurture-templates.mjs";

const createdAt = "2026-11-30T15:00:00Z";
const lead = {createdAt,state:"FL",zip:"32839",stage:"new",voiceAllowed:true};
const time = value => Date.parse(value);

test("quiet hours are calculated in the lead's time zone, including the Panhandle", () => {
  assert.equal(callZone("FL","32501"),"America/Chicago");
  assert.equal(callGuard({...lead,zip:"32501"},[],time("2026-12-02T15:30:00Z")),"quiet_hours");
  assert.equal(callGuard(lead,[],time("2026-12-02T15:30:00Z")),null);
  assert.equal(callGuard(lead,[],time("2026-12-03T00:00:00Z")),"quiet_hours");
  assert.equal(callGuard(lead,[],time("2026-12-06T16:30:00Z")),"quiet_hours");
  assert.equal(callGuard(lead,[],time("2026-12-25T16:30:00Z")),"quiet_hours");
  assert.equal(federalHoliday("2027-12-31"),true);
});
test("same-day no-answer counts, and STOP and withdrawn consent block calls", () => {
  const now=time("2026-12-02T17:00:00Z");
  assert.equal(callGuard(lead,["2026-12-02T16:59:00Z"],now),"daily_limit");
  assert.equal(callGuard({...lead,voiceAllowed:false},[],now),"consent_or_stop");
  assert.equal(callGuard({...lead,stopReason:"wrong number"},[],now),"consent_or_stop");
});
test("early, weekly, and monthly limits are applied independently", () => {
  const now=time("2026-12-07T17:00:00Z");
  const prior=["2026-11-30T16:00:00Z","2026-12-02T16:00:00Z","2026-12-03T16:00:00Z","2026-12-05T16:00:00Z"];
  assert.equal(callGuard(lead,prior,now),"fourteen_day_limit");
  assert.equal(callGuard({...lead,stage:"engaged"},prior.slice(-1),now),"weekly_limit");
  assert.equal(callGuard(lead,["2026-12-20T17:00:00Z"],time("2027-01-04T16:00:00Z")),"monthly_limit");
});
test("legacy lead gets a welcome-back, skips the early call sequence, and stops monthly calling", () => {
  const legacy={...lead,legacyAt:"2026-12-02T16:00:00Z"};
  assert.deepEqual(plan(legacy,time("2026-12-02T16:00:00Z")).map(j=>j.key),["welcome-back"]);
  assert.deepEqual(plan({...legacy,welcomeBackSentAt:legacy.legacyAt},time("2026-12-05T16:00:00Z")).filter(j=>j.channel==="call").map(j=>j.key),["legacy-call"]);
  const late=plan(legacy,time("2027-07-06T16:00:00Z"));
  assert.equal(late.some(j=>j.channel==="call"),false);
  assert.equal(late.some(j=>j.key.startsWith("month-email-")),true);
});
test("webinar watch adds a call and logging in replaces the new-lead sequence", () => {
  const now=time("2026-12-02T16:00:00Z");
  const watched={...lead,watchedAt:"2026-12-02T15:30:00Z"};
  const actions=plan(watched,now).map(j=>j.key);
  assert.equal(actions.includes("watch-no-login"),true);
  assert.equal(actions.includes("day-2"),false);
  const engaged=plan({...watched,stage:"engaged",lastActivity:"2026-12-02T15:45:00Z",score:75,section:"credit"},now);
  assert.deepEqual(engaged.map(j=>j.key),["engaged-initial","almost-ready"]);
  assert.equal(engaged[0].video,"credit");
});
test("reads actual campaign templates, substitutes safe values, and renders the required footer", () => {
  for(const key of Object.keys(templates)) {
    const result=renderNurtureEmail(key,{first:"<Doug>",stage:"new",state:"FL",score:75,section:"Credit",office:"6:00 p.m. ET",
      video:"https://www.dpahelpcenter.com/prephub/video.html",
      finishReel:"https://www.instagram.com/reel/DgbuMNQxFR2/",
      pinned:"https://www.instagram.com/reel/Dgb3AwNxzg7/",
      unsubscribe:"https://www.dpahelpcenter.com/unsubscribe"});
    assert.ok(result.subject && result.preheader && result.body);
    assert.doesNotMatch(result.body,/{{/);
    assert.match(result.html,/&lt;Doug&gt;/);
    assert.match(result.html,/NMLS #1577487.*Equal Housing Opportunity/);
    assert.match(result.html,/Unsubscribe/);
    if(key==="application")assert.match(result.html,/comment APPLICATION on my pinned Reel/);
  }
});
