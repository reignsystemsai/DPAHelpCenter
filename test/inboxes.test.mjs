import test from 'node:test';
import assert from 'node:assert/strict';
import { split } from '../manager/inboxes.mjs';
import { readMail } from '../supabase/functions/mail-ingest/mail.mjs';

const mail = (to, address, o = {}) => ({ recipients: [to], from: { value: [{ address, name: o.name || 'Client' }] }, subject: o.subject || 'Hello', text: o.text ?? 'Hi there', html: o.html,
  date: '2026-12-26T15:00:00.000Z', messageId: o.id || '<a@example.com>', headerLines: Object.entries(o.heads || {}).map(([key, v]) => ({ key, line: key + ': ' + v })) });

test('each address lands in its own inbox; anything else is not saved', async () => {
  for (const [to, box] of [['Info@dpahelpcenter.com', 'dpa'], ['douglas@dpahelpcenter.com', 'dpa'], ['info@fthomebuyers.com', 'ft'], ['leadleve@dpahelpcenter.com', 'leadleve']]) {
    const m = await readMail(mail(to, 'one@example.com')); assert.deepEqual([m.p_box, m.p_needs], [box, true]); assert.match(m.p_thread, /^[0-9a-f]{32}$/);
  }
  assert.deepEqual(await readMail(mail('bobby@dpahelpcenter.com', 'one@example.com')), { skip: 'address' });
  assert.deepEqual(await readMail({ ...mail('x@example.org', 'one@example.com'), to: { text: 'info@fthomebuyers.com' } }), { skip: 'address' });
  assert.deepEqual(await readMail(null), { skip: 'address' });
});
test('a reply stays with its conversation', async () => {
  const a = await readMail(mail('info@fthomebuyers.com', 'one@example.com')), b = await readMail(mail('info@fthomebuyers.com', 'one@example.com', { id: '<b@example.com>', heads: { References: '<a@example.com> <z@example.com>' } }));
  assert.equal(a.p_thread, b.p_thread); assert.notEqual(a.p_message.mid, b.p_message.mid);
});
test('automatic mail is not marked as needing a reply, and automatic codes are not saved', async () => {
  const news = await readMail(mail('info@dpahelpcenter.com', 'hi@example.org', { text: '', html: '<style>x{}</style><p>Deal &amp; more</p>', heads: { 'List-Unsubscribe': '<x>' } }));
  assert.deepEqual([news.p_needs, news.p_message.body], [false, 'Deal & more']);
  assert.deepEqual(await readMail(mail('info@dpahelpcenter.com', 'no-reply@example.org', { text: 'Your code is 111111' })), { skip: 'code' });
  assert.equal((await readMail(mail('info@dpahelpcenter.com', 'one@example.com', { text: 'I forgot my password' }))).p_needs, true);
});
test('inbox split', () => {
  const m = [{ box: 'dpa', needs: true }, { box: 'ft', needs: false }];
  assert.deepEqual(split(m, 'all').map(x => x.length), [1, 1]); assert.deepEqual(split(m, 'ft').map(x => x.length), [0, 1]);
});
