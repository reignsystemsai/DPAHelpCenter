import test from 'node:test';
import assert from 'node:assert/strict';
import { FROM, isEmail, letterHtml, letterText, replyTo, threadId } from '../supabase/functions/manager-mail/letter.mjs';
import { readMail } from '../supabase/functions/mail-ingest/mail.mjs';

test('sends from info@ and signs as the company, never a person', () => {
  assert.match(FROM, /<info@dpahelpcenter\.com>$/);
  for (const v of [letterHtml('Hi'), letterText('Hi')]) { assert.match(v, /\(833\) 302-8953/); assert.doesNotMatch(v, /Doug|Thompson|689/); }
});
test('numbered lines become one list and typed code stays text', () => {
  const h = letterHtml('Hi,\n\nPlease answer:\n\n1. One\n2. Two <b>\n\n3. Three\n\nThank you');
  assert.equal(h.match(/<ol/g).length, 1); assert.equal(h.match(/<li/g).length, 3); assert.ok(h.includes('Two &lt;b&gt;'));
});
test('a reply goes only to the person who wrote, and only from the DPA inbox', () => {
  const t = { box: 'dpa', subject: 'Taxes', messages: [{ mid: '<a@x>', email: 'h@x.com', name: 'H' }, { mid: 'resend:1', mine: true, email: 'info@dpahelpcenter.com' }] };
  assert.deepEqual(replyTo(t), { to: 'h@x.com', name: 'H', subject: 'Re: Taxes', headers: { 'In-Reply-To': '<a@x>', References: '<a@x>' } });
  assert.equal(replyTo({ ...t, box: 'leadleve' }), null); assert.equal(replyTo(null), null);
});
test('an answer to a new email lands in the same conversation', async () => {
  const root = '<11111111-1111-4111-8111-111111111111@dpahelpcenter.com>';
  const back = await readMail({ recipients: ['info@dpahelpcenter.com'], from: { value: [{ address: 'h@x.com', name: 'H' }] }, subject: 'Re: Hi', text: 'Yes', date: new Date(0).toISOString(), messageId: '<b@x>', headerLines: [{ key: 'references', line: 'References: ' + root + ' <real@resend>' }] });
  assert.equal(back.p_thread, await threadId('dpa', root));
});
test('addresses are checked', () => { assert.ok(isEmail('a@b.co')); for (const v of ['a@b', 'a b@c.com', 'a@b.com,c@d.com', 'X <a@b.com>']) assert.ok(!isEmail(v)); });
