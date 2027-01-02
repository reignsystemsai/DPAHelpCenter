import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deliveryWindow } from '../supabase/functions/prephub-sms/policy.mjs';
const at = s => Date.parse(s), ny = 'America/New_York';

test('the welcome text goes out on holidays and Sundays, between 9 AM and 8 PM', () => {
  for (const day of ['2027-01-01T13:31:00-05:00', '2027-01-03T10:00:00-05:00']) {
    assert.equal(deliveryWindow(at(day), ny, 9, true), at(day));
    assert.notEqual(deliveryWindow(at(day), ny, 9), at(day));
  }
  assert.equal(deliveryWindow(at('2027-01-01T01:22:00-05:00'), ny, 9, true), at('2027-01-01T09:00:00-05:00'));
  assert.equal(deliveryWindow(at('2027-01-02T20:00:00-05:00'), ny, 9, true), at('2027-01-03T09:00:00-05:00'));
  assert.equal(deliveryWindow(at('2027-01-03T09:30:00-05:00'), 'Florida/Conservative', 9, true), at('2027-01-03T10:00:00-05:00'));
  assert.equal(deliveryWindow(at('2027-01-03T10:00:00-05:00'), null, 9, true), null);
});
test('only the welcome texts get it', () => {
  const src = readFileSync(new URL('../supabase/functions/prephub-sms/index.ts', import.meta.url), 'utf8');
  assert.match(src, /job\.kind==="welcome"\|\|job\.context\?\.dpa_journey===true&&job\.context\.step==="ready"\)/);
});
