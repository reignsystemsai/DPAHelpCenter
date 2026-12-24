import test from 'node:test';
import assert from 'node:assert/strict';
import { applyCallResult, callDeleted } from '../supabase/functions/_shared/action-results.ts';

const ID = '11111111-1111-4111-8111-111111111111', SID = 'CA' + 'a'.repeat(32);
function client(seed) {
  const t = structuredClone(seed);
  return { t, from(name) {
    const rows = (t[name] ??= []); let match = [], op = null, val;
    const q = {
      select() { return q; }, eq(k, v) { match.push([k, v]); return q; },
      update(v) { op = 'update'; val = v; return q; },
      insert(v) { op = 'insert'; val = v; return q; },
      upsert(v) { op = 'upsert'; val = v; return q; },
      hit: () => rows.filter(r => match.every(([k, v]) => r[k] === v)),
      async single() { const h = q.hit(); return h.length === 1 ? { data: h[0] } : { error: { code: 'PGRST116', message: '0 rows' } }; },
      async maybeSingle() { return { data: q.hit()[0] ?? null }; },
      then(ok, no) {
        let data = q.hit();
        if (op === 'update') data.forEach(r => Object.assign(r, val));
        if (op === 'insert') { rows.push(val); data = [val]; }
        if (op === 'upsert') { const old = rows.find(r => r.id === val.id); old ? Object.assign(old, val) : rows.push(val); data = [val]; }
        return Promise.resolve({ data }).then(ok, no);
      } };
    return q;
  } };
}
const seed = payload => ({
  daisy_crm_actions: [{ id: ID, kind: 'call', lead_id: 'L', status: 'submitted', provider_id: SID, payload, result: {}, updated_at: 'u', created_by: 'doug', executed_at: '2026-12-24T07:00:00Z' }],
  prephub_leads: [{ id: 'L', initial_readiness_score: 50 }],
  lead_operations: [{ lead_id: 'L', next_action: 'Keep me', department_status: {}, updated_at: 'u' }],
});
const report = { action_id: ID, call_sid: SID, status: 'completed', provider_updated_at: '2026-12-24T07:05:00Z', transcript: [{ role: 'client', text: 'Hi' }], result: { summary: 'Spoke with client.' } };

test('an automatic call without saved script words reaches the lead record', async () => {
  const c = client(seed({ script_id: 's', call_mode: 'prephub_followup' }));
  assert.deepEqual(await applyCallResult(c, report), { ok: true });
  assert.equal(c.t.lead_communications[0].subject, 'Daisy follow-up call');
  assert.match(c.t.lead_notes[0].body, /Spoke with client/);
  assert.equal(c.t.lead_operations[0].next_action, 'Keep me');
});
test('a call with its script words keeps its own subject, and re-sending adds nothing', async () => {
  const c = client(seed({ content: { objective: 'Credit check-in' } }));
  await applyCallResult(c, report); await applyCallResult(c, report);
  assert.equal(c.t.lead_communications.length, 1);
  assert.equal(c.t.lead_notes.length, 1);
  assert.equal(c.t.lead_communications[0].subject, 'Credit check-in');
});
test('only a call that is really gone counts as deleted', async () => {
  assert.equal(await callDeleted(client({}), report), true);
  assert.equal(await callDeleted(client(seed({})), report), false);
  assert.equal(await callDeleted(client({}), { action_id: 'bad' }), false);
  const down = { from: () => ({ select() { return this; }, eq() { return this; }, maybeSingle: async () => ({ error: { message: 'database offline' } }) }) };
  await assert.rejects(callDeleted(down, report), /database offline/);
});
