import assert from "node:assert/strict";
import test from "node:test";
import { ownerReadyAlert } from "../supabase/functions/_shared/prephub-owner-ready-alert.mjs";

test("owner 100% alert keeps contact context and safe workshop and application destinations", () => {
  const workshopId = "6c9a2dc0-be43-4d96-811c-7bbe02bd73d4";
  const alert = ownerReadyAlert({first_name:"Doug",last_name:"TestRun100",phone:"(202) 555-0123",nurture_state:"FL"},
    workshopId,"Reached 100%. Opener: Are you ready to start?");
  for (const body of [alert.text, alert.html]) {
    for (const part of ["Doug TestRun100","+12025550123","Florida","100% readiness","Are you ready to start?",
      "https://www.dpahelpcenter.com/webinar/"+workshopId,"https://www.dpahelpcenter.com/application/"]) {
      assert.ok(body.includes(part),part);
    }
    assert.doesNotMatch(body,/manager|[#?](?:room|entry|ref)=/i);
  }
  assert.match(alert.html,/href="tel:\+12025550123"/);
  assert.throws(() => ownerReadyAlert({},"#room=private",""),/workshop unavailable/);
});
