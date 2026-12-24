import test from 'node:test';
import assert from 'node:assert/strict';
import { GOALS, SPANS, range, score } from '../manager/call-journey-goals.mjs';
import { JOURNEY, RHYTHM } from '../manager/call-journey-scripts.mjs';
const NOW = Date.parse('2026-12-24T12:00:00Z'), d = h => new Date(NOW - h * 36e5);
const person = (o = {}, e = {}) => ({ t: d(100), in: d(100), last: d(100), arc: false, m: [], ...o, e: { bk: [], pu: [], rc: [], rv: [], lg: [], ap: [], sb: [], lc: [], la: [], ac: [], up: [], dT: [], dI: [], dJ: [], ...e } });
const text = h => ({ ch: 'sms', out: true, t: d(h) });

test('every call points at a real goal and a real rhythm', () => {
  for (const t of JOURNEY) for (const c of t.calls) { assert.ok(GOALS[t.id].list[c.g - 1], c.id); assert.ok(RHYTHM.some(r => r.id === c.pace), c.id); }
});
test('counts who reached each goal, who stalled, and what was sent on the way', () => {
  const s = score('tax', [person({ T: true, m: [text(90)] }, { lg: [d(80)] }), person({ T: true, m: [text(50)] }), person({ T: true, m: [{ ch: 'sms', out: false, t: d(2) }] }), person({ C: true }), person({ T: true, arc: true, arcAt: d(30) })], 0, NOW);
  assert.equal(s.total, 4); assert.equal(s.goals[0].archived, 1);
  assert.deepEqual([s.goals[0].reached, s.goals[0].of, s.goals[0].waiting, s.goals[0].stalled, s.goals[0].sent.sms, s.goals[0].helped], [1, 4, 2, 1, 2, 1]);
  assert.deepEqual([s.goals[1].reached, s.goals[1].of, s.goals[1].stalled], [0, 1, 1]);
});
test('a skipped goal is never counted as reached, and an uncounted goal never looks like a stall', () => {
  const s = score('credit', [person({ C: true }, { rc: [d(20)] }), person({ C: true }, { lg: [d(90)] })], 0, NOW);
  assert.deepEqual([s.goals[0].reached, s.goals[0].skipped, s.goals[0].waiting], [1, 1, 0]); assert.equal(s.goals[1].uncounted, true); assert.deepEqual([s.goals[2].reached, s.goals[2].of, s.goals[2].waiting], [1, 2, 1]);
});
test('income people skip the half they do not need', () => {
  const s = score('income', [person({ R: true, J: true }, { lg: [d(50)] })], 0, NOW);
  assert.equal(s.goals[1].waiting, 0); assert.equal(s.goals[2].waiting, 1);
});
test('a goal belongs to the days it happened in', () => {
  const p = [person({ T: true, m: [text(90), text(10)] }, { lg: [d(20)] })];
  const now = score('tax', p, +d(24), NOW), old = score('tax', p, +d(72), +d(48));
  assert.deepEqual([now.goals[0].reached, now.goals[0].sent.sms, now.goals[1].sent.sms], [1, 0, 1]);
  assert.deepEqual([old.goals[0].reached, old.goals[0].waiting, old.goals[0].stalled, old.goals[1].of], [0, 1, 1, 0]);
  assert.equal(score('tax', p, +d(300), +d(200)).total, 0);
});
test('archived people stay in the days before they were archived, and leave after', () => {
  const p = [person({ C: true, arc: true, arcAt: d(50) })];
  assert.deepEqual([score('credit', p, +d(200), NOW).goals[0].archived, score('credit', p, +d(200), NOW).goals[0].stalled], [1, 0]);
  assert.equal(score('credit', p, +d(200), +d(60)).goals[0].stalled, 1);
  assert.equal(score('credit', p, +d(40), NOW).total, 0);
});
test('a text from us does not hide a stall', () => assert.equal(score('credit', [person({ C: true, last: d(1), m: [text(1)] })], 0, NOW).goals[0].stalled, 1));
test('the menu covers today through 12 months', () => {
  assert.deepEqual(SPANS.map(q => q[1]), ['Today', 'Yesterday', '7 days', '14 days', '30 days', '90 days', '6 months', '12 months']);
  const t = range('0', NOW), y = range('1', NOW); assert.equal(y[1], t[0]); assert.equal(t[1], NOW); assert.ok(range('89', NOW)[0] < Date.parse('2026-10-01')); assert.ok(range('12m', NOW)[0] < Date.parse('2026-01-01'));
});
test('DPA Ready starts with everyone who met every mark, then application, pre-approval, realtor booked, realtor met', () => {
  assert.deepEqual(GOALS.dpa.list.map(g => g.n), ['DPA Ready', 'Application started', 'Pre-approved', 'Realtor booked', 'Met the realtor']);
  const b = (e, o) => person({ D: true, F: true, ...o }, e), s = score('dpa', [b(), b({ ap: [d(90)] }), b({ ap: [d(90)], sb: [d(80)] }), b({ ap: [d(90)], sb: [d(80)], la: [d(50)] }, { rB: [d(9)] }), b({ ap: [d(90)] }, { F: false })], 0, NOW);
  assert.deepEqual(s.goals.map(g => [g.reached, g.of]), [[4, 4], [3, 4], [1, 3], [1, 1], [0, 1]]);
  assert.deepEqual(s.goals[2].also, [2, 'submitted']);
});
