import test from 'node:test';
import assert from 'node:assert/strict';
import { GOALS, score } from '../manager/call-journey-goals.mjs';
import { JOURNEY, RHYTHM } from '../manager/call-journey-scripts.mjs';
const NOW = Date.parse('2026-12-24T12:00:00Z'), d = h => new Date(NOW - h * 36e5);
const person = (o = {}, e = {}) => ({ t: d(100), in: d(100), last: d(100), arc: false, m: [], ...o, e: { bk: [], pu: [], rc: [], rv: [], lg: [], ap: [], sb: [], lc: [], la: [], ac: [], up: [], dT: [], dI: [], dJ: [], ...e } });
const text = h => ({ ch: 'sms', out: true, t: d(h) });

test('every call points at a real goal and a real rhythm', () => {
  for (const t of JOURNEY) for (const c of t.calls) { assert.ok(GOALS[t.id].list[c.g - 1], c.id); assert.ok(RHYTHM.some(r => r.id === c.pace), c.id); }
});
test('counts who reached each goal, who stalled, and what was sent on the way', () => {
  const s = score('tax', [person({ T: true, m: [text(90)] }, { lg: [d(80)] }), person({ T: true, m: [text(50)] }), person({ T: true, last: d(2) }), person({ C: true }), person({ T: true, arc: true })], 0, NOW);
  assert.equal(s.total, 3);
  assert.deepEqual([s.goals[0].reached, s.goals[0].of, s.goals[0].waiting, s.goals[0].stalled, s.goals[0].sent.sms, s.goals[0].helped], [1, 3, 2, 1, 2, 1]);
  assert.deepEqual([s.goals[1].reached, s.goals[1].of, s.goals[1].stalled], [0, 1, 1]);
});
test('a later goal fills in the earlier ones, and an uncounted goal never looks like a stall', () => {
  const s = score('credit', [person({ C: true }, { rc: [d(20)] }), person({ C: true }, { lg: [d(90)] })], 0, NOW);
  assert.equal(s.goals[0].reached, 2); assert.equal(s.goals[1].uncounted, true); assert.deepEqual([s.goals[2].reached, s.goals[2].of, s.goals[2].waiting], [1, 2, 1]);
});
test('income people skip the half they do not need', () => {
  const s = score('income', [person({ R: true, J: true }, { lg: [d(50)] })], 0, NOW);
  assert.equal(s.goals[1].waiting, 0); assert.equal(s.goals[2].waiting, 1);
});
test('only counts people who came in during the chosen days', () => assert.equal(score('start', [person(), person({ t: d(900) })], +d(200), NOW).total, 1));
