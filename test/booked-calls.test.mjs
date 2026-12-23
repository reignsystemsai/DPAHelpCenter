import test from 'node:test';
import assert from 'node:assert/strict';
import { spanOf, statusOf } from '../manager/booked-calls.mjs';
const now = Date.parse('2026-12-23T15:00:00Z'), c = (at, x = {}) => ({ kind: 'booked', at, ...x });
test('a week runs Monday to Sunday and a month fills whole weeks', () => {
  assert.deepEqual([spanOf('Week', '2026-12-27')[0], spanOf('Week', '2026-12-27')[6]], ['2026-12-21', '2026-12-27']);
  for (const m of ['2026-12-23', '2027-02-10', '2027-03-14']) { const d = spanOf('Month', m); assert.equal(d.length % 7, 0); assert.equal(new Set(d).size, d.length); assert.ok(d.includes(m)); }
  assert.equal(spanOf('Month', '2026-12-23').at(-1), '2027-01-03');
});
test('a status never claims a conversation that was not logged', () => {
  assert.equal(statusOf(c('2026-12-23T17:00:00Z', { picked: 'x', talked: 'x' }), now)[0], 'Coming up');
  assert.equal(statusOf(c('2026-12-22T17:00:00Z', { talked: 'x' }), now)[0], 'Talked');
  assert.equal(statusOf(c('2026-12-22T17:00:00Z', { picked: 'x', called: 'x' }), now)[0], 'Marked picked up');
  assert.equal(statusOf(c('2026-12-22T17:00:00Z', { called: 'x' }), now)[0], 'Called, no answer');
  assert.equal(statusOf(c('2026-12-22T17:00:00Z'), now)[0], 'No call logged');
  assert.equal(statusOf(c('2026-12-23T14:50:00Z'), now)[0], 'Due now');
  assert.equal(statusOf({ kind: 'unassigned', at: '2026-12-18T18:30:00Z' }, now)[0], 'No one assigned');
});
