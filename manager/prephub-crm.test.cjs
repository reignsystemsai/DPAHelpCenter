const test = require("node:test");
const assert = require("node:assert/strict");
const crm = require("./prephub-crm.js");
const lead = changes => ({readinessScore:75,intakeFocus:["credit"],assessment:{},...changes});

test("login and readiness move the card through the three CRM groups",()=>{
  assert.equal(crm.groupFor(lead({engagement:{engaged:true}})),"new");
  assert.equal(crm.groupFor(lead({claimedAt:"2026-12-14"})),"preparation");
  assert.equal(crm.groupFor(lead({claimedAt:"2026-12-14",readinessScore:100})),"dpa");
});

test("manual moves persist until the next real milestone without changing readiness",()=>{
  const move=lead({crmMove:{group:"dpa",atStage:"new"}});
  assert.equal(crm.groupFor(move),"dpa");
  assert.equal(crm.progress(move).score,75);
  assert.equal(crm.groupFor({...move,claimedAt:"2026-12-14"}),"preparation");
});

test("saved sections and real Credit Journey progress drive the checkpoint",()=>{
  const record=lead({claimedAt:"2026-12-14",readinessScore:100,intakeFocus:[],
    assessment:{credit_640_plus:"No"},crmFacts:{sections:{credit:0,income:25,employment:25,taxes:25},
      credit:{path:"free",reports:true}}});
  assert.deepEqual(crm.leadTracks(record).map(track=>track.key),["credit"]);
  assert.equal(crm.groupFor(record),"preparation");
  assert.equal(crm.checkpoint(record),"Credit · Analyze reports for discrepancies");
});
