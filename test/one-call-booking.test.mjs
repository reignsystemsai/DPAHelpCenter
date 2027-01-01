import test from "node:test"; import assert from "node:assert/strict"; import { readFileSync } from "node:fs";
const html = readFileSync(new URL("../book/index.html", import.meta.url), "utf8"), code = /<script>\n(\(\(\) => \{[\s\S]*?\}\)\(\);)\n<\/script>/.exec(html)[1];
// The real page script, with the two booking services answered by hand.
async function open({ track, doug, bookings, manage }) {
  const parts = {}, app = { innerHTML: "", querySelectorAll: () => [] }, went = [], at = (id) => id === "app" ? app : app.innerHTML.includes(`id="${id}"`) || id === "pk" ? (parts[id] ??= { innerHTML: "", querySelectorAll: () => [], querySelector: () => null }) : null;
  const say = (o, ok = true) => ({ ok, json: async () => o }), search = "?t=11111111-2222-3333-4444-555555555555.0123456789abcdef" + (manage ? "&manage=1" : "");
  const fetch = async (url, o) => { const b = JSON.parse(o.body); if (b.action === "doug_link") { if (doug === "down") throw Error("offline"); return say(doug, !doug.error); } return say({ lead: { track, first_name: "Ann" }, slots: { slots: [] }, manage: { bookings: bookings || [] } }[b.action]); };
  new Function("document", "location", "fetch", code)({ getElementById: at, querySelector: () => null, createElement: () => ({}), body: {} }, { search, origin: "https://www.dpahelpcenter.com", replace: (u) => went.push(u) }, fetch);
  const wait = () => new Promise((r) => setTimeout(r, 20)); await wait(); return { app, went, at, wait };
}
test("the two-call page is gone", () => { assert.doesNotMatch(html, /Call 1|Call 2|two short calls|free calls|Call \$\{n\}/); });
test("100% ready goes to the one calendar", async () => { const { went } = await open({ track: "homebuyer", doug: { url: "https://www.dpahelpcenter.com/booking/#x" } }); assert.deepEqual(went, ["https://www.dpahelpcenter.com/booking/#x"]); });
test("when the calendar can't open, they get a clear message and no other calls", async () => {
  const income = await open({ track: "homebuyer", doug: { error: "Your next step is PREPHUB. Add your full household income in Step 2 to open this calendar." } }); assert.match(income.app.innerHTML, /Add your full household income in Step 2/); assert.match(income.app.innerHTML, /href="\/prephub\/"/);
  for (const doug of ["down", { error: "This calendar is not open for this lead." }]) { const p = await open({ track: "homebuyer", doug }); assert.match(p.app.innerHTML, /We couldn’t open your calendar\./); assert.match(p.app.innerHTML, /\(833\) 302-8953/); assert.deepEqual(p.went, []); }
});
test("booking again from the manage page also goes to the one calendar", async () => { const p = await open({ track: "homebuyer", manage: true, doug: { url: "/booking/#y" } }); p.at("nb").onclick(); await p.wait(); assert.deepEqual(p.went, ["/booking/#y"]); });
test("under 100% goes to PREPHUB, never to a calendar", async () => { for (const track of ["credit", "prep"]) { const { app, went } = await open({ track }); assert.match(app.innerHTML, /Your next step is PREPHUB/); assert.match(app.innerHTML, /href="\/prephub\/"/); assert.doesNotMatch(app.innerHTML, /Book your|Pick a time/); assert.deepEqual(went, []); } });
test("under 100% with a call already booked can still see it", async () => { const p = await open({ track: "credit", manage: true, bookings: [{ id: "1", industry: "credit repair", starts_at: "2027-01-05T15:00:00Z" }] }); assert.match(p.app.innerHTML, /Reschedule/); });
test("100% for another program can book too, and nobody else under 100%", async () => { const src = readFileSync(new URL("../supabase/functions/_shared/can-book.ts", import.meta.url), "utf8").replace("lead: any", "lead"); const { canBook } = await import("data:text/javascript," + encodeURIComponent(src));
  assert.deepEqual([{ current_readiness_score: 100 }, { current_readiness_score: 80, assessment: { program_match: { now: 1 } } }, { current_readiness_score: 80, assessment: { program_match: { now: 0, close: 2 } } }, { current_readiness_score: 60 }, null].map(canBook), [true, true, false, false, false]); });
