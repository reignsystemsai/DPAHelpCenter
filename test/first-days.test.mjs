import assert from "node:assert/strict";
import test from "node:test";
import { STOPS, stopAt } from "../manager/application-stops.mjs";
import { FIRST_DAYS, firstDaysText, renderDpaReadinessEmail, dpaReadinessSmsSegments } from "../manager/dpa-readiness-templates.mjs";
import { spaceText } from "../manager/text-spacing.mjs";
import { welcomeBrief } from "../supabase/functions/welcome-call/daisy.mjs";
import { pick } from "../supabase/functions/first-days/pick.mjs";
const apply = "https://dpahelpcenter.com/j/#abcdefghijklmnopqrstuv", at = n => ({ ...stopAt(n), n }), pages = [null, ...STOPS.keys()].filter(n => n !== 0).map(n => n && at(n));
test("every moment has words for every page, with nothing left blank", () => {
  assert.equal(STOPS.length, 13);
  for (const stop of pages) for (const [k, w] of Object.entries(FIRST_DAYS)) for (const firstName of ["Evan", ""]) {
    if (w.text) { const t = spaceText(firstDaysText(k, { firstName, stop, applicationUrl: apply, bookUrl: "dpahelpcenter.com/book?ABC234", booked: "Friday, January 2 at 3:00 PM Eastern" })); assert.doesNotMatch(t, /[{}]|undefined|null| ,|\n\n\n/, t); assert.ok(dpaReadinessSmsSegments(t).segments <= 3, k + t); }
    if (w.body) { const e = renderDpaReadinessEmail(k, { firstName, state: "FL", stop, applicationUrl: "https://www.dpahelpcenter.com/application/?ref=t", address: "x", unsubscribeUrl: "https://www.dpahelpcenter.com/unsubscribe/" }); assert.doesNotMatch(e.html.replace(/<style>.*?<\/style>/gs, "") + e.text + e.subject, /\{|undefined|holding you up/); assert.deepEqual(e.ctas.map(([l]) => l), w.buttons); if (stop && /\{stop\}/.test(w.body)) assert.ok(e.text.includes(stop.page)); }
  }
});
test("where they are decides the words", () => {
  const p = (touch, state, booked) => pick({ touch, status: { state, booked } });
  assert.deepEqual([p("day2", "new"), p("day2", "opened"), p("day3", "new"), p("day3", "opened"), p("missed", "new"), p("missed", "opened"), p("back", "opened"), p("done", "submitted"), p("done", "submitted", "Friday")], ["d2new", "d2open", "d3new", "d3open", "missed", "missedopen", "back", "done", "donebooked"]);
  assert.throws(() => p("nope")); assert.throws(() => firstDaysText("d2new", { firstName: "A" }));
});
test("Daisy's opening is different for every page they stopped on", () => {
  const all = STOPS.slice(1).map((s, i) => welcomeBrief({ name: "Ann Lee", kind: "first", now: "today", status: { state: "opened", page: s.page, step: i + 1 } }));
  all.forEach((b, i) => { assert.ok(b.includes("got to " + STOPS[i + 1].at)); assert.ok(b.includes(STOPS[i + 1].say)); assert.doesNotMatch(b, /holding you up|undefined/); });
  assert.equal(new Set(all).size, 12);
});
