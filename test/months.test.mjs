import assert from "node:assert/strict";
import test from "node:test";
import { monthOf, savingsOf, shift, tank, tierOf } from "../manager/months-model.mjs";
const now = new Date("2027-02-10T15:00:00Z"), p = (id, t, o = {}) => ({ id, ids: [id], n: id, t: new Date(t), hp: 300000, e: {}, m: [], ...o });
const A = p("a", "2027-01-05T15:00:00Z", { D: true, stg: "Clear to Close", e: { ap: [new Date("2027-01-08T15:00:00Z")] } }), Q = p("q", "2027-01-20T15:00:00Z"), C = p("c", "2027-01-02T15:00:00Z", { D: true, stg: "Closed Date" }), N = p("n", "2027-02-03T15:00:00Z");
test("a lead goes right and down, and each month keeps what it was", () => {
  const t = tank([A, Q, C, N], { a: { "2027-01": { act: "go", row: 2 } } }, now), j = t.sum("2027-01"), f = t.sum("2027-02");
  assert.deepEqual([j.came, j.moved, j.closed, j.stayed], [3, 1, 1, 1]); assert.equal(j.gone[2], 1); assert.equal(j.rows[4], 1); assert.equal(j.volume, 300000);
  assert.deepEqual([f.came, f.carried], [1, 1]); assert.equal(f.rows[3], 1); assert.equal(f.rows[0], 1);
});
test("when a month ends engaged people and anyone Under Contract or further go on by themselves", () => {
  const U = p("u", "2026-12-20T15:00:00Z", { stg: "Under Contract" }), t = tank([A, U, Q, C, N], {}, now), j = t.sum("2027-01"), f = t.sum("2027-02");
  assert.deepEqual(j.all.filter(x => x.state === "moved").map(x => x.x.id), ["a", "u"]); assert.deepEqual([j.stayed, j.closed], [1, 1]); assert.equal(f.carried, 2);
  assert.deepEqual(f.all.map(x => x.state), ["engaged", "engaged", "quiet"]); assert.deepEqual(t.fresh().map(q => q.id + q.month), ["a2027-01", "u2026-12", "u2027-01"]);
});
test("a move by hand wins, back or forward", () => {
  const b = tank([A, Q], { a: { "2027-01": { act: "stay", row: 3 } }, q: { "2027-01": { act: "go", row: 0 } } }, now); assert.deepEqual(b.sum("2027-02").all.map(x => x.x.id), ["q"]); assert.equal(b.sum("2027-01").stayed, 1);
});
test("someone who closes stops in the month they closed", () => { const t = tank([p("c", "2026-12-02T15:00:00Z", { stg: "Closed Date", wf: { closingDateTime: "2027-01-15T10:00" } })], {}, now); assert.equal(t.sum("2027-01").closed, 1); assert.equal(t.sum("2027-02").all.length, 0); });
const lead = (cr, inc, txh, jb, sav, o = {}) => ({ cr, inc, txh, jb, as: { savings_range: sav }, ...o }), T2 = "filed_2_years", T1 = "filed_1_year", J = "employed_2_years";
test("New Leads holds three kinds of people, by their real numbers", () => {
  assert.equal(tierOf(lead(640, 80000, T2, J)), 1); assert.equal(tierOf(lead(648, 95000, T2, J, undefined, { D: false })), 1); // ready even while PREPHUB is unfinished
  assert.equal(tierOf(lead(609, 160000, T2, J, "5000-10000")), 2); assert.equal(tierOf(lead(600, 75000, T2, "recent_college_graduate", "5000-10000", { D: true })), 2);
  assert.equal(tierOf(lead(680, 90000, T1, J)), 3); assert.equal(tierOf(lead(603, 85000, T1, "switched_jobs_2_years", "2500-5000")), 3);
  for (const x of [lead(651, 65000, T1, J, "20000-30000"), lead(590, 90000, T1, J), lead(680, 74000, T1, "in_and_out_of_work"), lead(680, 90000, "not_filed_recently", J), lead(590, 90000, T2, J, "5000-10000")]) assert.equal(tierOf(x), 0);
});
test("people who need savings go to the Savings page, never the DPA page", () => {
  const zero = lead(633, 70000, T2, J, "0", { D: true }), ask = lead(655, 60000, T2, J, undefined, { D: true });
  assert.deepEqual([zero, ask].map(tierOf), [0, 0]); assert.deepEqual([zero, ask].map(savingsOf), ["zero", "ask"]);
  assert.equal(savingsOf(lead(640, 80000, T2, J)), ""); assert.equal(savingsOf(lead(609, 160000, T2, J, "5000-10000")), ""); assert.equal(savingsOf({ ...zero, stg: "Under Contract" }), "");
});
test("months follow Florida time and roll over the year", () => { assert.equal(monthOf(new Date("2027-01-01T03:00:00Z")), "2026-12"); assert.equal(shift("2026-12", 1), "2027-01"); });
test("hiding people who aren't engaged changes what shows, never what is counted", () => { const j = tank([A, Q, C], {}, now).sum("2027-01"); assert.equal(j.rows[0], 1); assert.equal(j.lit[0], 0); assert.equal(j.lit[4], 1); assert.equal(j.came, 3); });
test("a text back, a login later on, or an upload is engaged; our own messages are not", () => {
  const hot = o => tank([p("z", "2027-02-01T15:00:00Z", o)], {}, now).sum("2027-02").engaged, d = new Date("2027-02-02T15:00:00Z");
  assert.equal(hot({ m: [{ out: false, t: d }] }), 1); assert.equal(hot({ e: { lg: [d] } }), 1); assert.equal(hot({ e: { up: [d] } }), 1);
  assert.equal(hot({ m: [{ out: true, ch: 'call', hit: true, t: d }] }), 1); assert.equal(hot({ m: [{ out: true, ch: 'email', hit: true, t: d }] }), 0); assert.equal(hot({ m: [{ out: true, t: d }] }), 0); assert.equal(hot({ e: { lg: [new Date("2027-02-01T15:05:00Z")] } }), 0);
});
test("someone who came over engaged still shows when people who aren't engaged are hidden", () => { const f = tank([{ ...A, stg: "New Leads" }, N], {}, now).sum("2027-02"); assert.deepEqual(f.all.map(x => x.state), ["carried", "quiet"]); assert.equal(f.lit[1], 1); assert.equal(f.stayed, 1); });
test("only managers reach the saved months, and the archive rules wait for the month to end", async () => {
  const sql = await (await import("node:fs/promises")).readFile(new URL("../supabase/migrations/20270102150000_month_tank.sql", import.meta.url), "utf8");
  for (const n of ["manager_months", "manager_month_move", "manager_month_undo", "manager_month_keep"]) assert.match(sql, new RegExp(`function public\\.${n}\\([\\s\\S]*?private\\.is_manager\\(\\)`));
  assert.match(sql, /tank_month\(who\) >= private\.month_now\(\)/); assert.match(sql, /revoke all on public\.lead_month_marks from public, anon, authenticated/);
});
