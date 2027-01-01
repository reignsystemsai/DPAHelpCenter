import test from "node:test"; import assert from "node:assert/strict"; import { readFileSync } from "node:fs";
import { GOODBYE, RESEND, SIGNATURE, TRANSFER, welcomeBrief, welcomeClosings, welcomeOpening, welcomeTools } from "../supabase/functions/welcome-call/daisy.mjs";
import { callCode, callFile, callTime, callbackText } from "../supabase/functions/welcome-call/callback-text.mjs";
import { heardTime } from "../supabase/functions/welcome-call/heard-time.mjs";
import { linkEmail } from "../supabase/functions/welcome-call/link-email.mjs";
const sql = readFileSync(new URL("../supabase/migrations/20261230140000_welcome_call.sql", import.meta.url), "utf8"), now = "Wednesday, December 30, 2026, 10:00 AM";
test("the approved words are in every call", () => { for (const kind of ["first", "retry", "callback"]) { const b = welcomeBrief({ name: "Evan Smith", kind, now });
  for (const w of [SIGNATURE, GOODBYE, RESEND, "Perfect. You can take it from there.", "What's a good day and time to call you?", "virtual assistant", "transfer_to_person"]) assert.ok(b.includes(w), w); assert.equal(b.split(SIGNATURE).length, 2); assert.doesNotMatch(b, /undefined|down payment and closing|—|check your spam/i); } assert.equal(welcomeOpening({ name: "Evan Smith" }), "Hi, is Evan available?"); });
test("every ending has a last line", () => { const c = welcomeClosings({ name: "Evan", kind: "first" }); for (const o of welcomeTools().at(-1).parameters.properties.outcome.enum) assert.ok(c[o], o); assert.ok(TRANSFER.line && TRANSFER.line_es && TRANSFER.missed); });
test("the link email is short, and safe", () => { const p = { firstName: "Evan", url: "https://www.dpahelpcenter.com/application/", address: "x", unsubscribeUrl: "https://a.b/u" }, e = linkEmail(p); assert.match(e.subject, /^Evan, here’s your application link \(\d{1,2}:\d{2} [AP]M\)$/); assert.match(e.html, /Start my application/); assert.match(e.html, /not an approval/); assert.throws(() => linkEmail({ ...p, url: "" })); });
test("calls start off, need consent, and skip people with no savings", () => { assert.match(sql, /calls_on boolean not null default false/); assert.match(sql, /private\.event_call_ok\(p_lead, 'out'\)/); assert.match(sql, /savings_hold/); assert.match(sql, /'\+16892828783'/); });
test("the time they said is the time she saves", () => { const d = "2026-12-31T"; for (const [w, said, want] of [["16:00", "7 PM", "19:00"], ["19:00", "7 PM", "19:00"], ["12:00", "noon", "12:00"], ["10:30", "10:30 AM", "10:30"], ["07:00", "7", "19:00"], ["10:00", "10 in the morning", "10:00"], ["18:00", "", "18:00"], ["09:00", "12 pm", "12:00"]]) assert.equal(heardTime(d + w, said), d + want, said); assert.equal(heardTime("", "7 PM"), ""); });
test("the call back text says the right time and its link opens that time", () => {
  const at = "2026-12-31T00:00:00.000Z", now = new Date("2026-12-30T15:00:00Z"), t = callbackText({ name: "Ann Lee", at, now });
  assert.match(t, /Hi Ann, your call is set for today, Wednesday, December 30 at 7 PM Eastern\./); assert.ok(t.includes("/callback/?t=" + callCode(at))); assert.equal(callTime(callCode(at)).toISOString(), at);
  assert.match(callFile(at), /DTSTART:20261231T000000Z\r\nDTEND:20261231T001500Z/); assert.equal(callTime("zz"), null);
});
test("Daisy tells them where they are and what comes next, and never asks", () => {
  const b = (status, kind = "first") => welcomeBrief({ name: "Ann Lee", kind, now: "today", status });
  assert.match(b({ state: "opened", page: "Employment and income", step: 4 }), /I see you started your application and got to employment and income\. Great start!" Then: "It saved your place, so let's get it finished\. Can you open the email from us now\?"/); assert.match(b({ state: "opened", step: 4 }), /Perfect\. Tap Start my application\. Have a pay stub in front of you/); assert.match(b({ state: "opened", step: 8 }), /Then: "It's 16 quick questions/); assert.match(b({ state: "opened" }), /When can you sit down for 10 minutes and finish it\?/);
  assert.match(b({ state: "submitted" }, "callback"), /calling back like we said\. I see you completed your application\. Congratulations!/); assert.match(b({ state: "submitted", booked: "Friday, January 2 at 3:00 PM Eastern" }), /DPA specialist, Friday, January 2/);
  assert.match(b({ state: "new" }, "callback"), /I see your application isn't started yet/); assert.match(b({}), /We just emailed you the link/);
  for (const s of [{}, { state: "opened" }, { state: "submitted" }]) assert.doesNotMatch(b(s), /undefined|Did you get|Where did you stop/);
});
test("the voicemail matches where their application is", () => {
  const v = status => welcomeClosings({ name: "Ann Lee", kind: "first", status }).voicemail;
  assert.match(v({ state: "opened" }), /I see you started your application\. Great start!/); assert.match(v({ state: "submitted" }), /Congratulations on finishing your application!.*We sent you the link/); assert.match(v({ state: "submitted", booked: "Friday, January 8 at 3:00 PM Eastern" }), /your call with a DPA specialist, Friday, January 8/); assert.match(v(undefined), /you're 100% ready to get pre-approved with the lender!/);
});
test("she says who she is before anything else, even when they talk first", () => {
  for (const kind of ["first", "retry", "callback"]) assert.match(welcomeBrief({ name: "Ann Lee", kind, now: "today", status: {} }), /your first words are still "Hi Ann, this is Daisy, the virtual assistant with DPA Help Center/);
  assert.match(welcomeBrief({ name: "Ann", now: "today", status: { state: "submitted" } }), /save_note, never save_callback/);
});
