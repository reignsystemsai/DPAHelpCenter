import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { html } = createRequire(import.meta.url)('../prephub/letter.js');
test('the sample can never pass for a real pre-approval', () => {
  const s = html({ names: 'Ann Lee', price: 300000, loan: 290000, until: '2027-04-01', issued: '2027-01-01', signature: 'x.png', assist: 14000 });
  assert.match(s, /SAMPLE/); assert.match(s, /Your name here/); assert.doesNotMatch(s, /<img|Ann Lee|January 1, 2027|\$\d/);
});
test('the real letter carries the terms, the licenses and the limits', () => {
  const r = html({ final: true, names: 'Ann <b>Lee</b>', price: 300000, loan: 290000, program: 'FHA', until: '2027-04-01', issued: '2027-01-01' });
  for (const x of [/\$300,000/, /\$290,000/, /NMLS #2927423/, /MBR8865/, /NMLS #1577487/, /April 1, 2027/, /not a loan commitment/, /Equal Housing Opportunity/, /Ann &lt;b&gt;Lee/]) assert.match(r, x);
  assert.doesNotMatch(r, /SAMPLE|closing cost help/); assert.match(r, /class="palw"/);
});
