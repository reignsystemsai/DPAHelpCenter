import test from 'node:test';
import assert from 'node:assert/strict';
import { place, groups, bestStack, num, recent } from '../manager/scenario-desk.mjs';
const zips = [{ zip: '33109', city: 'Miami Beach', cities: ['Miami Beach', 'Miami'] }, { zip: '33130', city: 'Miami', cities: ['Miami'] }, { zip: '33313', city: 'Fort Lauderdale', cities: ['Fort Lauderdale', 'Lauderhill'] }];
test('a city or a ZIP finds the right place', () => {
  assert.deepEqual(place('miami, FL', zips), { zip: '33130', city: 'Miami' });
  assert.deepEqual(place('Lauderhill', zips), { zip: '33313', city: 'Lauderhill' });
  assert.deepEqual(place('33109', zips), { zip: '33109', city: null });
  assert.equal(place('Ft. Lauderdale', zips).zip, '33313');
  assert.equal(place('saint cloud', [{ zip: '34769', city: 'St. Cloud', cities: ['St. Cloud'] }]).city, 'St. Cloud');
  assert.equal(place('Atlanta', zips), null); assert.equal(place('', zips), null);
});
test('programs that need lender approval stay apart from the ones that fit', () => {
  const g = groups([{ result: 'POSSIBLE FIT' }, { result: 'NEEDS LENDER APPROVAL' }, { result: 'NO' }]);
  assert.deepEqual([g.fit.length, g.lender.length, g.no.length, g.info.length], [1, 1, 1, 0]);
});
test('only a combination both programs allow is called best', () => {
  assert.equal(bestStack([{ status: 'ASK FIRST' }]), null);
  assert.equal(bestStack([{ status: 'ASK FIRST' }, { status: 'ALLOWED BY BOTH', n: 1 }]).n, 1);
  assert.equal(num('$70,000'), 70000); assert.equal(num(''), null);
});
test('the watch list shows one line per program and kind, newest first', () => {
  const u = [{ program_slug: 'a', kind: 'closed', n: 2 }, { program_slug: 'a', kind: 'closed', n: 1 }, { program_slug: 'b', kind: 'opened', n: 3 }];
  assert.deepEqual(recent(u).map(x => x.n), [2, 3]);
});
