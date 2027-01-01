import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { recentTaxYears, intakeTaxYears } from '../supabase/functions/_shared/prephub-guide.ts';
const taxes = createRequire(import.meta.url)('../prephub/taxes.js');
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const site = new Function(html.match(/function dpaTaxYears[\s\S]*?\n}\n/)[0] + 'return dpaTaxYears;')();
const NOW = new Date('2026-12-24T09:00:00Z');

test('website, PREPHUB and Daisy agree on the two years a lender needs, through the April 15 change', () => {
  for (const [when, years] of [['2026-12-24T09:00:00Z', [2025, 2024]], ['2027-01-01T06:00:00Z', [2025, 2024]], ['2027-04-15T20:00:00Z', [2025, 2024]], ['2027-04-16T05:00:00Z', [2026, 2025]]]) {
    const now = new Date(when);
    assert.deepEqual(site(now).needed, years); assert.deepEqual(taxes.years(now), years); assert.deepEqual(recentTaxYears(now), years);
    assert.ok(years.every(y => site(now).offered.includes(y)));
  }
});
function choose(now, ...taps) {
  const card = d => { const c = new Set(); return { dataset: d, setAttribute() {}, classList: { contains: x => c.has(x), toggle: (x, on) => on ? c.add(x) : c.delete(x), remove: x => c.delete(x) } }; };
  const cards = [...site(now).offered.map(y => card({ taxYear: String(y) })), card({ taxOther: 'not_filed_recently' })];
  const lead = {}, next = { classList: { toggle() {} } }, win = {};
  const body = html.match(/window\.dpaSelectTaxes=function[\s\S]*?\n};\n/)[0];
  new Function('window', 'document', 'leadData', 'dpaTaxYears', 'dpaUpdateScore', body)(win, { querySelectorAll: () => cards, getElementById: () => next }, lead, () => site(now), () => {});
  for (const t of taps) win.dpaSelectTaxes(cards.find(c => c.dataset.taxYear === String(t) || c.dataset.taxOther === t));
  return { ...lead, disabled: next.disabled };
}
test('only the needed years earn the tax points', () => {
  assert.equal(choose(NOW, 2025, 2024).tax_returns_2yrs, true);
  assert.equal(choose(NOW, 2025, 2024).tax_return_history, 'filed_2_years');
  const one = choose(NOW, 2024); assert.equal(one.tax_returns_2yrs, false); assert.equal(one.tax_return_history, 'filed_1_year'); assert.deepEqual(one.tax_years_filed, [2024]);
  for (const day of ['2027-01-01T15:00:00Z', '2027-01-31T15:00:00Z']) { assert.deepEqual(site(new Date(day)).offered, [2024, 2025]); assert.equal(choose(new Date(day), 2025).tax_returns_2yrs, false); assert.equal(choose(new Date(day), 2025, 2024).tax_returns_2yrs, true); }
  assert.deepEqual(site(new Date('2027-02-01T15:00:00Z')).offered, [2024, 2025, 2026]); assert.deepEqual(site(new Date('2027-05-01T15:00:00Z')).offered, [2025, 2026]);
  assert.equal(choose(new Date('2027-02-10T15:00:00Z'), 2026, 2025).tax_returns_2yrs, true);
  assert.equal(choose(new Date('2027-05-01T15:00:00Z'), 2025).tax_returns_2yrs, false);
});
test('The form shows only years people can have filed, and Didn’t file clears them, and un-tapping everything blocks the button', () => {
  const none = choose(NOW, 2025, 'not_filed_recently'); assert.deepEqual([none.tax_years_filed, none.tax_return_history, none.tax_returns_2yrs], [[], 'not_filed_recently', false]);
  assert.deepEqual(none.tax_years_asked, [2024, 2025]);
  assert.equal(choose(NOW, 'not_filed_recently', 2025).tax_return_history, 'filed_1_year');
  assert.equal(choose(NOW, 2025, 2025).disabled, true);
});
test('PREPHUB shows the website answer until they choose for themselves', () => {
  const intake = { asked: [2025, 2024, 2023], filed: [2024] };
  const shown = taxes.prefill({}, 'p1', intake); assert.equal(taxes.status(shown, 'p1', 2024), 'filed'); assert.equal(taxes.status(shown, 'p1', 2025), 'not_filed');
  assert.equal(taxes.status(taxes.prefill({ people: { p1: { 2025: { filed: true } } } }, 'p1', intake), 'p1', 2025), 'filed');
  assert.equal(taxes.status(taxes.prefill({}, 'p1', { asked: [], filed: [] }), 'p1', 2025), 'unknown');
  assert.equal(taxes.status(shown, 'p2', 2024), 'unknown');
});
test('Daisy knows which needed year is missing', () => {
  assert.deepEqual(intakeTaxYears({ tax_years_asked: [2025, 2024, 2023], tax_years_filed: [2024] }, NOW), { filed: [2024], missing: [2025] });
  assert.equal(intakeTaxYears({}, NOW), null);
});
