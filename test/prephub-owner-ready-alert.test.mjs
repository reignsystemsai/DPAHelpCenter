import assert from "node:assert/strict";
import test from "node:test";
import { ownerForwardLeadId, ownerReadyAlert, suppressOwnerLeadAlert } from "../supabase/functions/_shared/prephub-owner-ready-alert.mjs";

const ownerPhone = "+16892828783";
const owner = {first_name:"Doug",last_name:"TestRun100",email:"drtglobal+doug100@gmail.com",phone:ownerPhone,nurture_state:"FL"};

test("owner 100% email and SMS provide verified activity and one call action", () => {
  const alert = ownerReadyAlert(owner,{workshopClicked:true,applicationStarted:false});
  assert.equal(alert.subject,"Hot lead: Doug TestRun100 reached 100% (Florida)");
  assert.equal(alert.sms,"Hot lead - Doug TestRun100 reached 100% (Florida). Started application: no. Call: "+ownerPhone);
  assert.match(alert.html,/DPA HELP CENTER/);
  assert.match(alert.html,/Workshop:<\/strong> Clicked/);
  assert.match(alert.html,/Application:<\/strong> No start recorded/);
  assert.equal([...alert.html.matchAll(/href="([^"]+)"/g)].map(match=>match[1]).join(","),"tel:"+ownerPhone);
  assert.doesNotMatch(alert.text+alert.html+alert.sms,/opener:|\/manager|https?:\/\//i);
  assert.match(ownerReadyAlert(owner,{workshopClicked:false,applicationStarted:true}).sms,/Started application: yes/);
});

test("fake test names, 555 numbers and test flags cannot reach an owner alert", () => {
  assert.equal(suppressOwnerLeadAlert({...owner,assessment:{test_cohort:{is_test:true,kind:"owner"}}},ownerPhone),false);
  assert.equal(suppressOwnerLeadAlert({...owner,last_name:"Thompson",email:"drtglobal@gmail.com"},ownerPhone),false);
  assert.equal(suppressOwnerLeadAlert({...owner,email:"other@example.com"},ownerPhone),true);
  assert.equal(suppressOwnerLeadAlert({...owner,assessment:{test_cohort:{kind:"fake"}}},ownerPhone),true);
  const real = {first_name:"Ana",last_name:"Sample",email:"ana@example.com",phone:"3052340166"};
  for (let i=1;i<=8;i++) assert.equal(suppressOwnerLeadAlert({...real,first_name:"Test0"+i},ownerPhone),true);
  for (const phone of ["5550100001","3055550199","555-0123"]) assert.equal(suppressOwnerLeadAlert({...real,phone},ownerPhone),true);
  assert.equal(suppressOwnerLeadAlert({...real,assessment:{manychat:{is_test:"true"}}},ownerPhone),true);
  assert.equal(suppressOwnerLeadAlert(real,ownerPhone),false);
});


test("owner-forward alerts can verify the lead on both queue payload versions", () => {
  const id = "6c9a2dc0-be43-4d96-811c-7bbe02bd73d4";
  assert.equal(ownerForwardLeadId({lead_id:id}),id);
  assert.equal(ownerForwardLeadId({context:{link:"https://www.dpahelpcenter.com/manager/#sms-thread="+id}}),id);
  assert.equal(ownerForwardLeadId({context:{link:"https://invalid.example/#sms-thread="+id}}),null);
});
