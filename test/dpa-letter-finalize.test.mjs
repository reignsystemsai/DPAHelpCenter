import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readLetter } from '../supabase/functions/home-track/letter-pdf.mjs';
const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const sql = read('supabase/migrations/20270102010000_dpa_letter.sql'), fn = read('supabase/functions/home-track/index.ts'), docs = read('supabase/functions/prephub-documents/index.ts'), ok = { names: ' Maria  Test ', price: '$325,000', loan: '319113', down: '3.5', program: 'FHA, 30-year fixed', assist: '', until: '2027-03-31', credit: true, income: true, assets: true };
test('the form is checked before it becomes a letter', () => {
  assert.deepEqual(readLetter(ok, '2027-01-01'), { names: 'Maria Test', price: 325000, loan: 319113, ltv: 96.5, program: 'FHA, 30-year fixed', assist: 0, property: '', down: '3.5', until: '2027-03-31', helper: '', home: '', credit: true, income: true, assets: true, aus: false });
  for (const [down, loan, ltv] of [['20%', '260000', 80], ['3', '315250', 97], ['5', '308750', 95], ['0', '325000', 100]]) assert.equal(readLetter({ ...ok, down, loan }, '2027-01-01').ltv, ltv);
  for (const bad of [{ names: '' }, { price: 'abc' }, { price: '325000.50' }, { loan: '400000' }, { down: '' }, { down: '20' }, { down: '110' }, { program: '' }, { assist: '-5' }, { until: '2026-12-31' }, { income: false }, { credit: 'yes' }, { until: '2028-12-31' }]) assert.ok(readLetter({ ...ok, ...bad }, '2027-01-01').error, JSON.stringify(bad));
});
test('only the owner can look at, sign or finalize a letter, and only finalizing signs it', () => {
  assert.match(fn, /"letter_form" \|\| b\.action === "letter_look" \|\| b\.action === "finalize"\) \{\s+if \(\(await manager\(req\)\)\?\.role !== "owner"\)/);
  assert.match(fn, /=== "signature"\) \{ if \(\(await manager\(req\)\)\?\.role !== "owner"\)/);
  assert.match(fn, /letterPdf\(PDF, fontkit, \{ \.\.\.d, issued: today\(\) \}\)\)/); assert.match(fn, /letterPdf\(PDF, fontkit, full, sig\)/);
});
test('a client can only send a letter that is theirs, final and in date', () => {
  assert.match(docs, /prephub_letter_send',\{p_lead:leadId/); assert.match(sql, /approved_at is not null and not_yet_at is null and letter_path is not null for update/); assert.match(sql, /good_until < /);
  assert.match(sql, /revoke all on function[^;]+prephub_letter_send\(uuid,text,text\)[^;]+from public, anon, authenticated/);
});
