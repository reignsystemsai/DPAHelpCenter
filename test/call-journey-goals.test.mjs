import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GOALS, SPANS, range, score, callList } from '../manager/call-journey-goals.mjs';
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
test('a skipped goal is never counted as reached, and the credit path is counted', () => {
  const s = score('credit', [person({ C: true }, { rc: [d(20)] }), person({ C: true }, { lg: [d(90)] }), person({ C: true }, { lg: [d(90)], pa: [d(80)] })], 0, NOW);
  assert.deepEqual([s.goals[0].reached, s.goals[0].skipped, s.goals[0].waiting], [2, 1, 0]);
  assert.deepEqual([s.goals[1].reached, s.goals[1].skipped, s.goals[1].waiting], [1, 1, 1]);
  assert.deepEqual([s.goals[2].reached, s.goals[2].of, s.goals[2].waiting], [1, 2, 1]);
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
test('DPA Ready is everyone in the DPA Department, then application, pre-approval, realtor booked, realtor met', () => {
  assert.deepEqual(GOALS.dpa.list.map(g => g.n), ['DPA Ready', 'Application started', 'Pre-approved', 'Realtor booked', 'Met the realtor']);
  const b = (e, o) => person({ D: true, ...o }, e), s = score('dpa', [b(), b({ ap: [d(90)] }), b({ ap: [d(90)], sb: [d(80)] }), b({ ap: [d(90)], sb: [d(80)], la: [d(50)] }, { rB: [d(9)] }), b({ ap: [d(90)] }, { D: false })], 0, NOW);
  assert.equal(s.goals[0].reached, 4); assert.deepEqual(s.goals.slice(1).map(g => [g.reached, g.of]), [[3, 4], [1, 3], [1, 1], [0, 1]]);
  assert.deepEqual(s.goals[2].also, [2, 'submitted']);
});
const at = (track, p) => { const j = JOURNEY.find(t => t.id === track), l = callList(track, j.calls, RHYTHM, p, NOW); return Object.fromEntries(Object.entries(l).filter(q => q[1].length).map(([k, v]) => [k, v.length])); };
test('every open person sits at one call per track, and archived people at none', () => {
  const e = [{}, { lg: [d(90)] }, { lg: [d(90)], pa: [d(80)] }, { lg: [d(90)], rc: [d(70)] }, { rc: [d(70)], rv: [d(60)] }];
  assert.deepEqual(at('credit', [...e.map(q => person({ C: true }, q)), person({ C: true, arc: true, arcAt: d(2) })]), { C1: 1, C2: 1, C3: 1, C4: 1, C5: 1 });
  assert.deepEqual(at('tax', [person({ T: true }), person({ T: true }, { lg: [d(90)] }), person({ T: true }, { lg: [d(90)], up: [d(5)] }), person({ T: true }, { dT: [d(5)] })]), { T1: 1, T2: 1, T3: 1, T6: 1 });
  assert.deepEqual(at('income', [person({ R: true, I: true }), person({ R: true, I: true }, { lg: [d(90)] }), person({ R: true, I: true, J: true }, { dI: [d(5)] }), person({ R: true, I: true }, { dI: [d(5)] })]), { I1: 1, I2: 1, I3: 1, I5: 1 });
  const D = (q, o) => person({ D: true, ...o }, q);
  assert.deepEqual(at('dpa', [D({}), D({}, { ask: d(9) }), D({ ap: [d(9)] }), D({ sb: [d(9)] }), D({ la: [d(9)] }), D({ la: [d(9)] }, { rB: [d(3)] }), D({ ac: [d(1)] })]), { D1: 1, D2: 1, D3: 1, D4: 1, D5: 1, D6: 1 });
  assert.deepEqual(at('start', [person(), person({ t: d(999), in: d(999) }), person({}, { bk: [d(9)] }), person({}, { bk: [d(9)], pu: [d(5)] }), D({})]), { S1: 1, S2: 1, S3: 1 });
});
test('what is due follows the rhythm, one track at a time, and never a text after STOP', () => {
  const j = JOURNEY.find(t => t.id === 'dpa').calls, one = (o, e) => callList('dpa', j, RHYTHM, [person({ D: true, ...o }, e)], NOW);
  assert.deepEqual(one({}, { ap: [d(80)] }).D3[0].due, ['call', 'sms', 'email']);
  assert.deepEqual(one({ stop: d(9) }, { ap: [d(80)] }).D3[0].due, ['call', 'email']);
  assert.equal(one({ m: [{ ch: 'sms', out: false, t: d(12) }] }, { ap: [d(80)] }).D3[0].waiting, true);
  const c = JOURNEY.find(t => t.id === 'income').calls, both = callList('income', c, RHYTHM, [person({ R: true, I: true, C: true }, { lg: [d(80)] })], NOW).I2[0];
  assert.deepEqual([both.first, both.main, both.due], [false, 'Credit', []]);
});
test('every page uses the same list of days', () => {
  const m = readFileSync('manager/motherboard.mjs', 'utf8');
  assert.match(m, /PER = Object\.fromEntries\(SPANS/); assert.doesNotMatch(m, /'1 week'|'2 weeks'|'1 month'/);
});
test('a finished PREPHUB section completes its task, and only when the client did it', () => {
  const q = readFileSync('supabase/migrations/20261224100000_prephub_sections_count.sql', 'utf8');
  assert.match(q, /'sections', k\.section\] = '25'/); assert.match(q, /'assessed', k\.section\] = 'true'/); assert.match(q, /after insert or update of content on public\.prephub_credit_workbooks/);
});

test('a day starts at midnight where Doug is, on any device', async () => {
  const { dayStart } = await import('../manager/call-journey-goals.mjs');
  assert.equal(dayStart(Date.parse('2026-12-30T14:02:00Z')).toISOString(), '2026-12-30T03:00:00.000Z');
  assert.equal(dayStart(Date.parse('2026-12-30T02:59:00Z')).toISOString(), '2026-12-29T03:00:00.000Z');
  assert.equal(range('0', Date.parse('2026-12-30T14:02:00Z'))[0], Date.parse('2026-12-30T03:00:00Z'));
});
