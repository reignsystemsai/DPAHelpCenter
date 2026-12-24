import test from 'node:test';
import assert from 'node:assert/strict';
import { libraryAction } from '../supabase/functions/_shared/call-scripts.ts';

function client(t) {
  const asked = [];
  return { asked, t, from(name) {
    const rows = (t[name] ??= []), where = []; let add = null;
    const hit = () => rows.filter(r => where.every(([k, v]) => r[k] === v));
    const q = { select: () => q, order: () => q, limit: () => q, eq(k, v) { where.push([k, v]); return q; },
      upsert(v) { add = { id: 'new-' + rows.length, ...v }; rows.push(add); return q; },
      maybeSingle: async () => { asked.push(name); return { data: add ?? hit()[0] ?? null }; },
      then: (ok, no) => Promise.resolve({ data: hit() }).then(ok, no) };
    return q;
  } };
}
const owner = { role: 'owner', user_id: 'doug' };
const call = (id, payload) => ({ id, kind: 'call', created_by: 'doug', reason: 'Call ' + id, payload });

test('automatic calls without wording do not stop the Scripts page', async () => {
  const c = client({ daisy_crm_actions: [call('a', { credit_template_id: 'x', recipient: {} }), call('b', { script_id: 'gone' }), call('c', null)], daisy_call_scripts: [{ id: 's1', source_action_id: null }] });
  const r = await libraryAction(c, owner, { action: 'script_library' }, () => {});
  assert.equal(r.ok, true); assert.equal(r.scripts.length, 1);
});
test('new call wording is saved once and known calls cost no lookups', async () => {
  const content = { opening: 'Hi', objective: 'Say hi' };
  const c = client({ daisy_crm_actions: [call('new', { content, recipient: { name: 'Sam Lee' } }), call('old', { content }), call('linked', { content, script_id: 's1' })], daisy_call_scripts: [{ id: 's1', source_action_id: null }, { id: 's2', source_action_id: 'old' }] });
  await libraryAction(c, owner, { action: 'script_library' }, () => {});
  assert.equal(c.t.daisy_call_scripts.length, 3);
  const before = c.asked.length;
  await libraryAction(c, owner, { action: 'script_library' }, () => {});
  assert.equal(c.asked.length, before); assert.equal(c.t.daisy_call_scripts.length, 3);
});
