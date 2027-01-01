// One income mark, $70,000, the same everywhere. If somebody changes one place and not the others, this fails.
import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync, readdirSync } from 'node:fs'; import vm from 'node:vm';
const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const floorSql = readdirSync(new URL('../supabase/migrations/', import.meta.url)).sort().map(f => read('supabase/migrations/' + f)).join('\n').match(/income_floor\(\) returns numeric[^$]*\$f\$ select (\d+)/g).at(-1).match(/(\d+)$/)[1];
test('website, PREPHUB and database use the same number', () => {
  assert.equal(floorSql, '70000');
  assert.equal(read('index.html').match(/const INCOME_FLOOR=(\d+)/)[1], floorSql);
  assert.equal(read('assets/program-score.js').match(/INCOME_FLOOR = (\d+)/)[1], floorSql);
  for (const m of read('prephub/index.html').matchAll(/(?:total\*12|lead\.income)>=(\d+)/g)) assert.equal(m[1], floorSql);
  assert.match(read('prephub/index.html'), /total\*12>=70000/);
  for (const f of ['index.html', 'assets/program-score.js', 'prephub/index.html', 'manager/program-tracks.mjs']) assert(!/household_income\)?\s*[<>]=?\s*60000|\$60,000/.test(read(f)), f + ' still has the old mark');
});
// The matrix with money for everybody from 600, so only the page's own rules are tested.
function page() { const el = () => ({ style: {}, append() {} }), window = {}; vm.runInNewContext(read('assets/program-score.js'), { window, document: { createElement: el, head: { append() {} } }, AbortController, setTimeout, clearTimeout, Intl, Date, fetch: async () => ({ ok: true, json: async () => ({ fit: [{ amt: 30000, c: 600, need: 3500 }, { amt: 9000, c: 600, need: 3500 }, { amt: 12000, c: 640, need: 3500 }, { amt: 5000, c: 600, need: 3500 }], soon: [], fha_limit: 541287 }) }) }); return window.DpaProgramMatch; }
const buyer = { state: 'FL', zip: '33301', city: 'Fort Lauderdale', household_size: 2, savings_range: '20000-30000', home_price: 250000, credit_score: 660, household_income: 90000, job_history_2yrs: true, tax_returns_2yrs: true, pay_type: 'w2' };
test('$70,000 and 640 open the application, anything less goes to PREPHUB first', async () => {
  assert.equal((await page().find({ ...buyer, household_income: 70000 })).apply, true);
  assert.equal((await page().find({ ...buyer, household_income: 69000 })).apply, false);
  assert.equal((await page().find({ ...buyer, credit_score: 639 })).apply, false);
});
test('three at most, biggest first, and no savings means not ready', async () => {
  const m = await page().find(buyer); assert.deepEqual([...m.list].map(x => x.amt), [30000, 12000, 9000]);
  assert.equal((await page().find({ ...buyer, savings_range: '0' })).ready, undefined);
  assert.equal((await page().find({ ...buyer, credit_score: 560 })).list.length, 0);
});
test('FHA from 580, and 1099 bank statements still open the application', async () => {
  assert.equal((await page().find({ ...buyer, credit_score: 590 })).track, 'fha');
  const b = { ...buyer, pay_type: '1099', tax_returns_2yrs: false, savings_range: '30000-50000' };
  assert.equal((await page().find(b)).track, 'bank'); assert.equal((await page().find(b)).apply, true); assert.equal((await page().find({ ...b, household_income: 69000 })).apply, false);
});
