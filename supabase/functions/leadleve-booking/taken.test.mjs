import { test } from "node:test";
import assert from "node:assert/strict";
import { openTimes } from "./taken.mjs";
const at = (m) => new Date(Date.UTC(2026, 11, 23, 17, m)).toISOString(), ms = (m) => Date.parse(at(m));
test("a booked time disappears and the times right before and after stay", () => {
  assert.deepEqual(openTimes([at(0), at(15), at(30)], [[ms(15), ms(30)]], 15), [at(0), at(30)]);
});
test("a longer call hides every time it covers, and nothing booked hides nothing", () => {
  assert.deepEqual(openTimes([at(0), at(15), at(30), at(45)], [[ms(10), ms(40)]], 15), [at(45)]);
  assert.deepEqual(openTimes([at(0)], [], 15), [at(0)]);
});
