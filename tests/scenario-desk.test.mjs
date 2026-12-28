import test from 'node:test';
import assert from 'node:assert/strict';
import { place, groups, bestStack, bondStacks, canSend, wanted, nowVs640, fhaCall, num, recent } from '../manager/scenario-desk.mjs';
import { possibilitiesEmail, DISCLAIMER } from '../supabase/functions/program-possibilities/email.mjs';
const zips = [{ zip: '33109', city: 'Miami Beach', cities: ['Miami Beach', 'Miami'] }, { zip: '33130', city: 'Miami', cities: ['Miami'] }, { zip: '33313', city: 'Fort Lauderdale', cities: ['Fort Lauderdale', 'Lauderhill'] }];
test('a city or a ZIP finds the right place', () => {
  assert.deepEqual(place('miami, FL', zips), { zip: '33130', city: 'Miami' });
  assert.deepEqual(place('Lauderhill', zips), { zip: '33313', city: 'Lauderhill' });
  assert.deepEqual(place('33109', zips), { zip: '33109', city: null });
  assert.equal(place('Ft. Lauderdale', zips).zip, '33313');
  assert.equal(place('saint cloud', [{ zip: '34769', city: 'St. Cloud', cities: ['St. Cloud'] }]).city, 'St. Cloud');
  assert.equal(place('Atlanta', zips), null); assert.equal(place('', zips), null);
});
test('programs we cannot use yet stay on their own list, and closed ones sort by opening date', () => {
  const g = groups([{ slug: 'a', result: 'POSSIBLE FIT' }, { slug: 'b', result: 'NEEDS LENDER APPROVAL' }, { slug: 'c', result: 'NEED INFO' }, { slug: 'd', result: 'NO FUNDS NOW' }, { slug: 'e', result: 'NO FUNDS NOW' }, { slug: 'f', result: 'NO' }, { slug: 'g', result: 'NO FUNDS NOW' }], { g: { rules_loaded: false }, e: { opens_on: '2027-03-01' } });
  assert.deepEqual([g.fit, g.later, g.tbd, g.no].map(x => x.map(p => p.slug).join('')), ['a', 'ed', 'bcg', 'f']);
});
test('the best stack is a Florida bond stack confirmed in writing, open money first', () => {
  const k = (local, status, total, later = false) => ({ kind: 'bond', slugs: ['fl-assist', local], programs: ['FL Assist', local], amounts: [1, 1], status, total, later });
  assert.equal(bestStack([k('a', 'ASK', 90)]), null);
  assert.equal(bestStack([k('a', 'ASK', 90), k('b', 'YES', 80, true), k('c', 'YES', 50), k('c', 'YES', 60)]).total, 60);
  assert.deepEqual(bondStacks([k('a', 'ASK', 90), k('c', 'YES', 50), k('c', 'YES', 60)]).map(s => [s.slugs[1], s.options.length]), [['c', 2], ['a', 1]]);
  assert.equal(num('$70,000'), 70000); assert.equal(num(''), null);
});
test('a client is sent once a week at most, and only with programs to show', () => {
  const c = { lead_id: 'x', programs: [{}] }, now = Date.parse('2026-12-28');
  assert.equal(canSend(c, {}, now), true); assert.equal(canSend(c, { x: '2026-12-25' }, now), false); assert.equal(canSend(c, { x: '2026-12-10' }, now), true);
  assert.equal(canSend({ ...c, programs: [] }, {}, now), false); assert.equal(canSend({ ...c, missing: 'income' }, {}, now), false);
});
test('the client filter finds 600 to 639 scores with good income, and archived clients are never sent', () => {
  const c = (credit_score, household_income) => ({ lead: { credit_score, household_income } });
  assert.deepEqual([c(600, 85000), c(639, 60000), c(640, 90000), c(599, 90000)].map(x => wanted(x, '600', true)), [true, false, false, false]);
  assert.equal(wanted(c(700, 0), '640', false), true);
  assert.equal(canSend({ lead_id: 'x', programs: [{}], archived: true }, {}), false);
});
test('a 600 to 639 client shows money now against what 640 adds', () => {
  const c = (now, gain, stack) => nowVs640({ programs: [{ amount: now }, { amount: 999999, later: true }], gain_640: gain, stack_640: stack }).call;
  assert.equal(c(100000, [{ amount: 12500 }, { amount: 18000, job: true }]), 'now');
  assert.equal(c(20000, [{ amount: 12500 }, { amount: 24000, job: true }]), 'job');
  assert.equal(c(20000, [{ amount: 12500 }], 92500), 'wait');
});
test('the program email keeps the disclaimer and says what is holding them back', () => {
  const base = { address: 'A', unsubscribeUrl: 'https://x.co/u', applyUrl: 'https://x.co/a', bookUrl: 'https://x.co/b', prephubUrl: 'https://x.co/p', firstName: 'Ana', score: 75, route: 'dti_review|taxes_review', programs: [{ slug: 'a', name: 'City <b>', agency: 'C', amount: 5000 }] };
  const almost = possibilitiesEmail({ ...base, bucket: 'almost' }), ready = possibilitiesEmail({ ...base, bucket: 'ready' });
  for (const m of [almost, ready]) { assert.ok(m.html.includes(DISCLAIMER) && m.text.includes(DISCLAIMER)); assert.ok(!/City|name|agency C/.test(m.text.replace(/firstName/g, ''))); assert.ok(!m.html.includes('City')); assert.match(m.text, /1 program/); }
  assert.match(almost.text, /your debt and income and your tax returns/); assert.match(ready.text, /Finish my application/);
  const low = possibilitiesEmail({ ...base, bucket: 'credit', at640: ['Florida Hometown Heroes'] }); assert.ok(low.text.includes(DISCLAIMER)); assert.match(low.text, /Getting to 640 could open up 1 more/);
  assert.throws(() => possibilitiesEmail({ ...base, bucket: 'ready', programs: [] }));
});
test('the watch list shows one line per program and kind, newest first', () => {
  const u = [{ program_slug: 'a', kind: 'closed', n: 2 }, { program_slug: 'a', kind: 'closed', n: 1 }, { program_slug: 'b', kind: 'opened', n: 3 }];
  assert.deepEqual(recent(u).map(x => x.n), [2, 3]);
});
test('580 to 599: $5,000 or more saved is ready for FHA, no savings on file means ask', () => {
  const l = (savings_range, o = {}) => fhaCall({ credit_score: 590, home_price: 300000, household_income: 75000, employment_history: 'employed_2_years', tax_return_history: '2_years', assessment: { savings_range }, ...o }).step;
  assert.equal(l('20000+'), 'ready'); assert.equal(l('0'), 'boost'); assert.equal(l('2500-5000'), 'boost'); assert.equal(l('5000-10000'), 'ready'); assert.equal(l(), 'ask');
  assert.equal(l('20000+', { home_price: 400000 }), 'income'); assert.equal(l('20000+', { employment_history: 'in_and_out_of_work' }), 'papers'); assert.equal(l('15000-20000', { home_price: 200000 }), 'ready');
});
