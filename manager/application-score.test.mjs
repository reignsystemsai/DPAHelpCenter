import test from 'node:test';
import assert from 'node:assert/strict';
import { housing, score } from './application-score.mjs';
const lead = { income: 120000, price: 400000, credit: 728 };
const app = (o = {}) => ({ step: 11, loan: {}, people: [{ jobs: [{ monthly: '10000' }], debts: [{ payment: '450', balance: '9000' }] }], ...o });
test('payment matches a hand check', () => {
  // 386,000 * 1.0175 = 392,755 at 7.15% / 30y = 2,652.68; MIP 176.92; taxes + insurance 666.67
  assert.ok(Math.abs(housing({ price: 400000 }) - 3496.3) < 1.5, String(housing({ price: 400000 })));
});
test('prime needs debts on the application', () => {
  assert.equal(score({ app: app(), lead, submitted: true }).label, 'Prime candidate');
  assert.equal(score({ app: null, lead }).label, 'Strong so far');
  assert.equal(score({ app: app({ people: [{ jobs: [{ monthly: 10000 }] }] }), lead }).label, 'Strong so far');
});
test('dti counts housing plus debts', () => { const s = score({ app: app(), lead }); assert.ok(Math.abs(s.dti - (s.house + 450) / 100) < 1e-9); });
test('yearly income typed as monthly is caught, never prime', () => {
  const s = score({ app: app({ people: [{ jobs: [{ monthly: 120000 }], debts: [{ payment: 400 }] }] }), lead });
  assert.notEqual(s.label, 'Prime candidate'); assert.ok(s.check.some(c => /match/.test(c)));
});
test('low credit, high dti, and missing numbers', () => {
  assert.equal(score({ app: app(), lead: { ...lead, credit: 590 } }).label, 'Needs work');
  const high = score({ app: null, lead: { income: 95000, price: 600000, credit: 648 } }); assert.equal(high.label, 'Needs work'); assert.ok(high.fits > 300000 && high.fits < 600000);
  assert.equal(score({ app: null, lead: {} }).label, 'Not enough info');
});
