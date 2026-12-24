import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CALLS, fill, holiday, next, open, spot, words, zones } from '../supabase/functions/daisy-journey/plan.mjs';
import { brief, closings, tools } from '../supabase/functions/daisy-journey/brief.mjs';
const at = s => Date.parse(s + '-05:00'), iso = t => new Date(t).toISOString(), ON = iso(at('2026-12-28T10:00')), NOW = at('2026-12-28T12:00');
const p = (o = {}) => ({ first_name: 'Avery', state: 'FL', zip: '33101', ready_at: '2026-12-10T15:00:00Z', can_call: true, can_text: true, can_email: true, touches: [], ...o });
const did = (ch, t, more = {}) => ({ ch, out: true, at: iso(at(t)), ...more });

test('each person is at the right spot', () => {
  const d = '2026-12-20T00:00:00Z';
  assert.deepEqual([p(), p({ asked_at: d }), p({ started_at: d }), p({ started_at: d, submitted_at: d }), p({ approved_at: d }), p({ realtor_at: d }), p({ met_at: d })].map(spot), ['D1', 'D2', 'D3', 'D4', 'D5', 'D6', null]);
});
test('someone who started or submitted an application gets a call', () => {
  assert.equal(next(p({ started_at: '2026-12-15T00:00:00Z', touches: [did('sms', '2026-12-28T11:00')] }), at('2026-12-28T14:30'), ON).ch, 'call');
  assert.equal(next(p({ submitted_at: '2026-12-15T00:00:00Z', touches: [did('sms', '2026-12-28T11:00')] }), at('2026-12-28T14:30'), ON).ch, 'call');
});
test('the full rhythm goes out, one step at a time, and then stops', () => {
  const x = p({ ready_at: iso(at('2027-01-04T10:01')) }), log = [];
  for (let t = at('2027-01-04T10:01'); t < at('2027-01-22T10:00'); t += 5 * 60000) { const n = next(x, t, ON); if (n.ch) { x.touches.push({ ch: n.ch, out: true, at: iso(t) }); log.push([n.ch, Math.floor((t - at('2027-01-04T00:00')) / 864e5)]); } }
  assert.deepEqual(['call', 'sms', 'email'].map(c => log.filter(q => q[0] === c).length), [6, 3, 2]);
  const perDay = {}; log.filter(q => q[0] === 'call').forEach(q => perDay[q[1]] = (perDay[q[1]] || 0) + 1);
  assert.equal(perDay[0], 2); assert.ok(Object.entries(perDay).every(([d, n]) => d === '0' || n === 1));
  assert.ok(log.at(-1)[1] <= 12);
});
test('no pile of late messages when it is switched on: everyone starts at step one', () => {
  const n = next(p({ started_at: '2026-12-01T00:00:00Z' }), at('2026-12-28T10:30'), ON); assert.equal(n.ch, undefined); assert.equal(n.wait, 'Next step is not due yet');
});
test('no permission means no call, and a person is asked to make it', () => {
  const n = next(p({ started_at: '2026-12-15T00:00:00Z', can_call: false }), at('2026-12-28T15:00'), ON); assert.equal(n.ch, 'sms');
  const m = next(p({ started_at: '2026-12-15T00:00:00Z', can_call: false, can_text: false, can_email: false }), at('2026-12-28T15:00'), ON); assert.equal(m.ch, undefined); assert.equal(m.person, true);
});
test('hours: 10 to 7 for calls, 9 to 8 for texts, Sundays yes, holidays no, both clocks in the panhandle', () => {
  assert.equal(open('call', p(), at('2026-12-27T10:00')), true); // a Sunday
  assert.equal(open('call', p(), at('2026-12-28T09:59')), false); assert.equal(open('call', p(), at('2026-12-28T19:00')), false); assert.equal(open('sms', p(), at('2026-12-28T19:30')), true); assert.equal(open('sms', p(), at('2026-12-28T20:00')), false);
  assert.equal(open('call', p(), at('2026-12-25T12:00')), false); assert.equal(open('sms', p(), at('2027-01-01T12:00')), false);
  assert.equal(open('call', p({ zip: '32401' }), at('2026-12-28T10:30')), false); assert.deepEqual(zones('TX', '75001'), []);
  assert.ok(holiday('2027-05-31') && holiday('2026-11-26') && holiday('2027-01-18') && !holiday('2026-12-24'));
});
test('she steps back for a person: a reply, a booked call, their team, or someone who asked for one', () => {
  const s = '2026-12-15T00:00:00Z';
  assert.equal(next(p({ started_at: s, touches: [{ ch: 'sms', out: false, at: iso(at('2026-12-28T11:00')) }] }), NOW, ON).person, true);
  assert.equal(next(p({ started_at: s, next_call_at: iso(at('2026-12-29T11:00')) }), NOW, ON).ch, undefined);
  assert.equal(next(p({ started_at: s, touches: [did('call', '2026-12-28T10:30', { hand: true })] }), NOW, ON).ch, undefined);
  assert.equal(next(p({ started_at: s, person_wanted: iso(at('2026-12-28T10:30')) }), NOW, ON).person, true);
});
test('a promised call back happens at that time, once', () => {
  const x = p({ started_at: '2026-12-15T00:00:00Z', callback_at: iso(at('2026-12-29T14:00')), touches: [did('call', '2026-12-28T14:30')] });
  assert.equal(next(x, at('2026-12-29T13:55'), ON).ch, undefined); assert.equal(next(x, at('2026-12-29T14:00'), ON).ch, 'call');
  x.touches.push(did('call', '2026-12-29T14:01')); assert.notEqual(next(x, at('2026-12-29T14:10'), ON).ch, 'call');
});
test('never more than six calls in fourteen days', () => {
  const x = p({ started_at: iso(at('2026-12-28T10:00')), touches: ['16', '17', '18', '21', '22', '23'].map(d => did('call', `2026-12-${d}T12:00`)) });
  assert.notEqual(next(x, at('2026-12-28T15:00'), ON).ch, 'call');
});
test('saved wording wins, and names, states and amounts are filled in', () => {
  assert.equal(words('D3', { 'D3.say': 'Hello {first_name}' }).say, 'Hello {first_name}'); assert.equal(words('D3', { 'D3.0': 'New reply' }).hear[0][1], 'New reply');
  const b = brief('D1', p({ state: 'GA' }), { 'D1.vm': 'My voicemail, {first_name}.' }); assert.match(b, /My voicemail, Avery\./); assert.match(b, /\$12,500 in Georgia/); assert.doesNotMatch(b, /\{(first_name|state_name|amount|link)\}/); assert.doesNotMatch(b, /\$35,000/);
  for (const c of Object.values(CALLS).filter(c => c.track === 'dpa')) { assert.ok(c.txt.includes('{link}'), c.id); assert.equal(c.mail.length, 3); assert.ok(fill(c.txt, p(), 'dpahelpcenter.com/application/').length < 320, c.id); }
  assert.match(brief('D3', p({ can_text: false }), {}), /haven't agreed to texts/);
  const o = tools.find(t => t.name === 'end_call').parameters.properties.outcome.enum; assert.ok(o.every(k => closings('Avery')[k]));
});
test('everything is off until it is switched on, and permission is checked again before the phone rings', () => {
  const q = readFileSync('supabase/migrations/20261224110000_daisy_journey.sql', 'utf8'), f = readFileSync('supabase/functions/daisy-journey/index.ts', 'utf8');
  for (const s of ['calls_on', 'texts_on', 'emails_on']) assert.match(q, new RegExp(s + ' boolean not null default false'));
  assert.match(q, /create unique index daisy_journey_one_call/); assert.match(f, /!s\.calls_on && !s\.texts_on && !s\.emails_on\) return \{ off: true \}/); assert.match(f, /!s\.calls_on \|\| c\.status !== "dialing" \|\| n\?\.ch !== "call"/);
});
