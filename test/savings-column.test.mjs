import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const html = readFileSync(new URL('../manager/index.html', import.meta.url), 'utf8'), css = readFileSync(new URL('../manager/boards.css', import.meta.url), 'utf8');
const src = html.match(/const SAVED_RANGES=[^\n]+\n\s*function savedCell[^\n]+/)[0];
const savedCell = new Function(src + ';return savedCell')();

test('savings shows the exact amount, then the range, then Not on file', () => {
  assert.equal(savedCell({ savings_range: '5000-10000', savings_amount: 7000 }), '$7,000');
  assert.equal(savedCell({ savings_range: '2500-5000' }), '$2,500–$5,000');
  assert.equal(savedCell({ savings_range: '0', savings_amount: 0 }), '$0');
  assert.equal(savedCell({ savings_range: '50000+', savings_amount: 50000 }), '$50,000+');
  assert.equal(savedCell({ savings_range: '10000-15000', savings_amount: 7000 }), '$10,000–$15,000');
  assert.equal(savedCell({}), 'Not on file');
  assert.equal(savedCell(undefined), 'Not on file');
});
test('headers, values and grid columns line up, with Savings right after Estimated DPA', () => {
  const headers = JSON.parse(html.match(/const headers=(\["Name","Owner","Came_In".*?\])/)[1]);
  assert.equal(headers[headers.indexOf('Estimated_Dpa') + 1], 'Savings');
  for (const m of css.matchAll(/#kanbanBoard \.crm-grid:not\(\.workflow-grid\)\{grid-template-columns:([^}]+)\}/g)) assert.equal(m[1].split(' ').length, headers.length + 1);
  assert.equal(html.match(/#kanbanBoard \.crm-grid\{grid-template-columns:([^}]+)\}/)[1].split(' ').length, headers.length + 1);
  assert.equal(headers[19], 'Readiness_Score'); assert.equal(headers[20], 'App_started_confirm');
});
