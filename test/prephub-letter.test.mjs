import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const sql = read('supabase/migrations/20270102000000_prephub_letter.sql'), fn = read('supabase/functions/prephub-documents/index.ts'), page = read('prephub/index.html');
test('a pre-approval letter only reaches the client after Send congratulations, and only through the server', () => {
  assert.match(sql, /h\.approved_at is not null and h\.not_yet_at is null and h\.letter_path is not null/);
  assert.match(sql, /revoke all on function public\.prephub_letter\(uuid\) from public, anon, authenticated/);
  assert.match(fn, /rpc\('prephub_letter',\{p_lead:leadId\}\)/); // the lead comes from who is signed in, never from the request
  assert.match(fn, /const \{path,\.\.\.letter\}=/); assert.match(fn, /if\(action==='letter'\)return reply\(letter\)/); // the file path never leaves the server
});
test('the menu keeps programs, the journey and PREPHUB Live apart, and a phone reaches the letter too', () => {
  const side = page.match(/^ return `<div class="stk">.*$/m)[0], at = (x) => side.indexOf(x);
  assert.ok(at('My programs') < at('Next on my journey') && at('Next on my journey') < at('My application') && at('My application') < at('My pre-approval letter') && at('My pre-approval letter') < at('PREPHUB Live'));
  assert.match(page, /class="wn"><button data-page="app">.*<button data-page="letter">/);
});
