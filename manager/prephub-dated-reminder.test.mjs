import assert from "node:assert/strict";
import {test} from "node:test";
import {reminderTopic, renderDatedPrepHubReminder} from "./prephub-dated-reminder.mjs";

const script = {
  style: "dpa_email_brand",
  subject: "{first_name}, take your next step in PREPHUB",
  body: "Hey {first_name},\n\n{follow_up_subject}\n\nI’ll be live {next_prephub_live}.\n\nCall 1-833-302-8953.",
};
const context = {
  firstName: "Alex <preview>",
  followUpSubject: "PREPHUB: taxes",
  address: "30 N Gould St, Ste R, Sheridan, WY 82801",
  business: "The Down Payment Assistance Help Center LLC",
  login: "https://www.dpahelpcenter.com/prephub/open.html#one-time",
  register: "https://www.dpahelpcenter.com/webinar/prephub-live/#invite=sample",
  interest: "https://example.invalid/interest",
  unsubscribeUrl: "https://example.invalid/unsubscribe",
  now: Date.parse("2027-02-12T14:00:00Z"),
};

test("uses the saved topic and the next Eastern live date with the existing approved branding", () => {
  const email = renderDatedPrepHubReminder(script, context);
  assert.match(email.subject, /^Alex <preview>, /);
  assert.match(email.html, /Alex &lt;preview&gt;/);
  assert.match(email.html, /How’s the tax filing going\?/);
  assert.match(email.html, /Tuesday, February 23 at 7:00 PM ET/);
  assert.match(email.html, /#081F5C/);
  for (const label of ["Log in to PREPHUB", "Save my live spot", "I’m interested", "1-833-302-8953"]) {
    assert.ok(email.html.includes(label));
    assert.ok(email.text.includes(label));
  }
});

test("normalizes supported saved subjects and rejects an unknown topic", () => {
  assert.match(reminderTopic("PREPHUB: credit plan"), /credit plan/);
  assert.match(reminderTopic("work history"), /work history/);
  assert.match(reminderTopic("income"), /income and debts/);
  assert.equal(reminderTopic("no saved topic"), null);
  assert.throws(() => renderDatedPrepHubReminder(script, {...context,followUpSubject:"unknown"}), /unavailable/);
});

test("rolls over to the next month once the current live starts", () => {
  const email = renderDatedPrepHubReminder(script, {...context,now:Date.parse("2027-03-30T23:00:00Z")});
  assert.match(email.text,/Tuesday, April 27 at 7:00 PM ET/);
});
