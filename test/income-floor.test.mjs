// One income mark, $70,000, the same everywhere. If somebody changes one place and not the others, this fails.
import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync, readdirSync } from 'node:fs'; import vm from 'node:vm';
const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const floorSql = readdirSync(new URL('../supabase/migrations/', import.meta.url)).sort().map(f => read('supabase/migrations/' + f)).join('\n').match(/income_floor\(\) returns numeric[^$]*\$f\$ select (\d+)/g).at(-1).match(/(\d+)$/)[1];
test('website, PREPHUB and database use the same number', () => {
  assert.equal(floorSql, '70000');
  assert.equal(read('index.html').match(/const INCOME_FLOOR=(\d+)/)[1], floorSql);
  assert.equal(read('assets/program-match.js').match(/INCOME_FLOOR = (\d+)/)[1], floorSql);
  assert.equal(read('prephub/preparation.js').match(/incomeFloor=(\d+)/)[1], floorSql);
  assert.equal(read('prephub/workbook.js').match(/incomeFloor\|\|(\d+)/)[1], floorSql);
  for (const f of ['index.html', 'assets/program-match.js', 'prephub/preparation.js', 'manager/program-tracks.mjs']) assert(!/household_income\)?\s*[<>]=?\s*60000|\$60,000/.test(read(f)), f + ' still has the old mark');
});
// The match with a server that says yes to everybody, so only the page's own rules are tested.
function page(apply = true) { const window = {}; vm.runInNewContext(read('assets/program-match.js'), { window, document: {}, AbortController, setTimeout, clearTimeout, fetch: async () => ({ ok: true, json: async () => ({ count: 3, programs: [], apply }) }) }); return window.DpaProgramMatch; }
const buyer = { state: 'FL', zip: '33301', city: 'Fort Lauderdale', household_size: 2, savings_range: '20000-30000', home_price: 250000, credit_score: 660, household_income: 90000, job_history_2yrs: true, tax_returns_2yrs: true, pay_type: 'w2' };
test('$70,000 goes to the application, $69,000 goes to PREPHUB', async () => {
  assert.equal((await page().find({ ...buyer, household_income: 70000 })).apply, true);
  assert.equal((await page().find({ ...buyer, household_income: 69000 })).apply, false);
});
test('no way around it with an FHA score or 1099 bank statements', async () => {
  assert.equal((await page().find({ ...buyer, credit_score: 590 })).track, 'fha');
  assert.equal((await page().find({ ...buyer, credit_score: 590, household_income: 69000 })).apply, false);
  const b = { ...buyer, pay_type: '1099', tax_returns_2yrs: false, savings_range: '30000-50000' };
  assert.equal((await page(false).find(b)).track, 'bank'); assert.equal((await page(false).find({ ...b, household_income: 69000 })).apply, false);
});
