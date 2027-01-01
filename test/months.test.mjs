import assert from "node:assert/strict";
import test from "node:test";
import { monthOf, shift, tank } from "../manager/months-model.mjs";
const now = new Date("2027-02-10T15:00:00Z"), p = (id, t, o = {}) => ({ id, ids: [id], n: id, t: new Date(t), hp: 300000, e: {}, m: [], ...o });
const A = p("a", "2027-01-05T15:00:00Z", { D: true, stg: "Clear to Close", e: { ap: [new Date("2027-01-08T15:00:00Z")] } }), Q = p("q", "2027-01-20T15:00:00Z"), C = p("c", "2027-01-02T15:00:00Z", { D: true, stg: "Closed Date" }), N = p("n", "2027-02-03T15:00:00Z");
test("a lead goes right and down, and each month keeps what it was", () => {
  const t = tank([A, Q, C, N], { a: [{ to: "2027-02", row: 2 }] }, now), j = t.sum("2027-01"), f = t.sum("2027-02");
  assert.deepEqual([j.came, j.moved, j.closed, j.stayed], [3, 1, 1, 1]); assert.equal(j.gone[2], 1); assert.equal(j.rows[4], 1); assert.equal(j.volume, 300000);
  assert.deepEqual([f.came, f.carried], [1, 1]); assert.equal(f.rows[3], 1); assert.equal(f.rows[0], 1);
});
test("nobody this month is called archived, and only engaged people are ready to move", () => {
  const t = tank([A, Q, N], {}, now); assert.deepEqual(t.sum("2027-02").all.map(x => x.state), ["quiet"]); assert.deepEqual(t.sum("2027-01").ready.map(x => x.x.id), ["a"]);
});
test("months follow Florida time and roll over the year", () => { assert.equal(monthOf(new Date("2027-01-01T03:00:00Z")), "2026-12"); assert.equal(shift("2026-12", 1), "2027-01"); });
