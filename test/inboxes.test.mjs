import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { split } from '../manager/inboxes.mjs';

const b64 = s => Buffer.from(s).toString('base64url');
const now = String(Date.now() - 36e5);
const load = threads => {
  const box = { Gmail: { Users: { Threads: { get: (_, id) => threads[id] } } }, console,
    Utilities: { base64DecodeWebSafe: d => Buffer.from(d, 'base64url'), newBlob: b => ({ getDataAsString: () => Buffer.from(b).toString() }) } };
  vm.createContext(box); vm.runInContext(readFileSync(new URL('../scripts/google-mail/Code.gs', import.meta.url), 'utf8'), box); return box;
};
const msg = (from, to, body, o = {}) => ({ internalDate: o.at || now, labelIds: o.labels || ['INBOX'], payload: { mimeType: o.type || 'text/plain', body: { data: b64(body) },
  headers: [['From', from], ['To', to], ['Subject', o.subject || 'Hello'], ...(o.headers || [])].map(([name, value]) => ({ name, value })) } });
const same = (a, b) => assert.deepEqual(JSON.parse(JSON.stringify(a)), b);

test('mail lands in its own inbox and people waiting on an answer are marked', () => {
  const s = load({ a: { messages: [msg('"Client One" <One@example.com>', 'info@fthomebuyers.com', 'Can I see it?')] },
    b: { messages: [msg('Client Two <two@example.com>', 'info@leadleve.com', 'Hi'), msg('Owner <owner@example.com>', 'two@example.com', 'Yes', { labels: ['SENT'] })] },
    c: { messages: [msg('News <hi@example.org>', 'douglas@dpahelpcenter.com', '<style>x{}</style><p>Deal &amp; more</p>', { type: 'text/html', headers: [['List-Unsubscribe', '<x>']] })] } });
  const a = s.read('a'), b = s.read('b'), c = s.read('c');
  same([a.box, a.from_name, a.from_email, a.needs], ['ft', 'Client One', 'one@example.com', true]);
  same([b.box, b.from_name, b.needs, b.messages[1].mine], ['leadleve', 'Client Two', false, true]);
  same([c.box, c.needs, c.messages[0].body], ['dpa', false, 'Deal & more']);
});
test('automatic password and code emails stay in Gmail; a person asking about a password does not get lost', () => {
  const s = load({ a: { messages: [msg('no-reply@example.org', 'douglas@dpahelpcenter.com', 'Your code is 111111')] },
    b: { messages: [msg('Client <c@example.com>', 'info@dpahelpcenter.com', 'I forgot my password, can you help?')] },
    c: { messages: [msg('Client <c@example.com>', 'owner@example.com', 'personal')] } });
  assert.equal(s.read('a'), null); assert.equal(s.read('b').needs, true); assert.equal(s.read('c'), null);
});
test('inbox split', () => {
  const m = [{ box: 'dpa', needs: true }, { box: 'ft', needs: false }];
  same(split(m, 'all').map(x => x.length), [1, 1]); same(split(m, 'ft').map(x => x.length), [0, 1]);
});
