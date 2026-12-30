import { test } from "node:test";
import assert from "node:assert/strict";
import { callGuard, callZone, federalHoliday, plan } from "./policy.mjs";
import { nextPrepHubWebinar, webinarLabel } from "../../../manager/prephub-webinar-schedule.mjs";
import { nurtureLeadContext, renderNurtureEmail, templates } from "../../../manager/nurture-templates.mjs";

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
  assert.deepEqual(plan(legacy,time("2026-12-02T16:00:00Z")).filter(j=>!j.key.startsWith("webinar-live-")).map(j=>j.key),["welcome-back"]);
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
  const engaged=plan({...watched,stage:"engaged",lastActivity:"2026-12-02T15:45:00Z",score:75,section:"credit"},now).filter(j=>!j.key.startsWith("webinar-live-"));
  assert.deepEqual(engaged.map(j=>j.key),["engaged-initial","almost-ready"]);
  assert.equal(engaged[0].video,"credit");
});
const publisher = {address:"30 N Gould St, Ste R, Sheridan, WY 82801",unsubscribe:"https://www.dpahelpcenter.com/unsubscribe"};
test("reads actual campaign templates, substitutes safe values, and renders the required footer", () => {
  for(const key of Object.keys(templates)) {
    const result=renderNurtureEmail(key,{...publisher,first:"<Doug>",stage:"new",state:"FL",score:75,section:"Credit",office:"6:00 p.m. ET",
      video:"https://www.dpahelpcenter.com/prephub/video.html",
      finishReel:"https://www.instagram.com/reel/DgbuMNQxFR2/",
      pinned:"https://www.instagram.com/reel/Dgb3AwNxzg7/",
      unsubscribe:"https://www.dpahelpcenter.com/unsubscribe"});
    assert.ok(result.subject && result.preheader && result.body);
    assert.doesNotMatch(result.body,/{{/);
    assert.match(result.html,/&lt;Doug&gt;/);
    assert.match(result.html,/Company NMLS #2927423 · Florida Mortgage Broker License MBR8865 · Equal Housing Opportunity/);
    assert.match(result.html,/Unsubscribe/);
    if(key==="application")assert.match(result.html,/Comment STARTED on this video/);
  }
});

test("renders the state amounts, qualification and matching highlights", () => {
  const versions = [
    ["FL", /up to \$35,000 toward your down payment \/ closing costs/, true, false],
    ["GA", /Down payment assistance starts here/, false, false],
    [null, /Down payment assistance starts here/, false, false]
  ];
  for (const [state,amount,florida,georgia] of versions) {
    for (const key of ["welcome","ready"]) {
      const {html}=renderNurtureEmail(key,{...publisher,state});
      assert.match(html,amount);
      if(state==="FL") assert.match(html,/for those who qualify, program rules apply\./i);
      assert.equal(html.includes("Florida highlight"),florida);
      assert.equal(html.includes("Georgia highlight"),georgia);
      assert.match(html,/30 N Gould St, Ste R, Sheridan, WY 82801/);
    }
  }
});

test("uses current lead fields and the approved pinned Reel targets", () => {
  const alex={first_name:"Alex",assessment:{state:"FL"},current_readiness_score:42,next_section:"credit"};
  const jordan={first_name:"Jordan",assessment:{state:"GA"},current_readiness_score:86,next_section:"savings"};
  const florida=renderNurtureEmail("engaged",{...publisher,...nurtureLeadContext(alex)});
  const georgia=renderNurtureEmail("engaged",{...publisher,...nurtureLeadContext(jordan)});
  assert.match(florida.html,/Hi Alex,.*42% ready to be matched to a program\. Open Credit/);
  assert.match(georgia.html,/Hi Jordan,.*86% ready to be matched to a program\. Open Savings &amp; Fees/);
  for (const key of ["welcome","welcome-back","dpa-welcome"]) {
    const {html}=renderNurtureEmail(key,{...publisher,...nurtureLeadContext(alex)});
    assert.match(html,/<a href="https:\/\/www\.instagram\.com\/reel\/Dgbp_4iRogS\/">Watch it here\.<\/a><br><small>For those who qualify, program rules apply\.<\/small>/);
    assert.doesNotMatch(html,/START HERE|Comment (START|PREPHUB|STARTED)\b/i);
  }
  for (const key of ["completed","almost-ready","webinar-live-7d"]) {
    const {html}=renderNurtureEmail(key,{...publisher,...nurtureLeadContext(jordan)});
    assert.match(html,/<a href="https:\/\/www\.instagram\.com\/reel\/DgbuMNQxFR2\/">Comment PREPHUB on this video<\/a>/);
  }
  for (const key of ["ready","application"]) {
    const {html}=renderNurtureEmail(key,{...publisher,...nurtureLeadContext(alex)});
    assert.match(html,/<a href="https:\/\/www\.instagram\.com\/reel\/Dgb3AwNxzg7\/">Comment STARTED on this video<\/a>/);
  }
});

test("a DPA lead receives its own welcome and then a DPA follow-up", () => {
  const dpa={...lead,track:"dpa",stage:"ready",dpaEnteredAt:"2026-12-02T15:00:00Z"};
  const keys=(person,time)=>plan(person,Date.parse(time)).filter(j=>j.channel==="email").map(j=>j.key);
  assert.deepEqual(keys(dpa,"2026-12-02T18:00:00Z"),["dpa-welcome"]);
  assert.deepEqual(keys(dpa,"2026-12-04T15:00:00Z"),["dpa-welcome","ready"]);
  assert.deepEqual(keys({...dpa,stage:"applied",applicationAt:"2026-12-03T12:00:00Z"},"2026-12-04T15:00:00Z"),["dpa-welcome","application"]);
  assert.deepEqual(keys({...dpa,track:"prephub",stage:"new",createdAt:dpa.dpaEnteredAt},"2026-12-02T18:00:00Z"),["welcome"]);
});

test("monthly reminders use Eastern time, target PrepHub and expire before the next window", () => {
  const winter=nextPrepHubWebinar(Date.parse("2026-12-02T20:00:00Z"));
  assert.equal(new Date(winter).toISOString(),"2026-12-30T00:00:00.000Z");
  assert.equal(webinarLabel(winter),"Tuesday, December 29, 2026 at 7:00 PM Eastern");
  const summer=nextPrepHubWebinar(Date.parse("2027-07-01T12:00:00Z"));
  assert.equal(new Date(summer).toISOString(),"2027-07-27T23:00:00.000Z");
  const active={...lead,track:"prephub",stage:"engaged",lastActivity:"2026-12-20T12:00:00Z"};
  for(const [hours,key] of [[168,"7d"],[24,"1d"],[1,"1h"]]){
    const now=winter-hours*3600000;
    assert.deepEqual(plan(active,now).filter(j=>j.key.startsWith("webinar-live-")).map(j=>[j.channel,j.key.split("-").slice(2,key==="7d"?4:3).join("-")]),
      key==="7d"?[["email","build-7d"]]:[["email",key],["sms",key]]);
    assert.equal(plan({...active,track:"dpa",stage:"ready"},now).some(j=>j.key.startsWith("webinar-live-")),false);
  }
  for(const days of [28,21,14,7])assert.ok(plan({...active,createdAt:"2026-11-01T00:00:00Z"},winter-days*86400000)
    .some(job=>job.channel==="email"&&job.key.startsWith("webinar-live-build-"+days+"d-")));
  assert.ok(plan(active,winter).some(j=>j.key.startsWith("webinar-live-start-")));
  const call=plan(active,Date.parse("2026-12-28T12:00:00Z")).find(j=>j.channel==="call");
  assert.match(call.callNote,/December 29, 2026 at 7:00 PM Eastern/);
});

test("pre-schedules only the existing day-two email for an opted-in email-only plan", () => {
  const now=time("2026-12-01T15:00:00Z");
  const optedIn={...lead,voiceAllowed:false};
  assert.equal(plan(optedIn,now).some(job=>job.key==="day-2"),false);
  const future=plan(optedIn,now,{scheduleNextEmail:true}).filter(job=>time(job.due)>now);
  assert.deepEqual(future.map(({key,channel,due})=>({key,channel,due})),[
    {key:"day-2",channel:"email",due:"2026-12-02T15:00:00.000Z"}
  ]);
  assert.equal(plan({...optedIn,watchedAt:"2026-12-01T14:00:00Z"},now,{scheduleNextEmail:true}).some(job=>job.key==="day-2"),false);
  assert.equal(plan({...optedIn,stage:"engaged",lastActivity:"2026-12-01T13:30:00Z"},now,{scheduleNextEmail:true}).some(job=>job.key==="day-2"),false);
});
