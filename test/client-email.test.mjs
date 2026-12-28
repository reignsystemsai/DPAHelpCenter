import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clientEmailHtml } from '../supabase/functions/manager-actions/client-email.mjs';
test('a client email keeps its numbered list, quote line and safe text', () => {
  const html = clientEmailHtml('Hi <b>,\n\n1. One?\n\n2. Two?\n\n“I authorize”\n\nDoug\nDPA');
  assert.equal(html.match(/<ol/g).length, 1);
  assert.equal(html.match(/<li/g).length, 2);
  assert.match(html, /Hi &lt;b&gt;,/);
  assert.match(html, /border-left[^>]+>“I authorize”/);
  assert.match(html, /Doug<br>DPA/);
});
