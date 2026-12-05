import assert from 'node:assert/strict';
import test from 'node:test';
import {simulateScenario, syntheticContext} from './lab-simulation.mjs';

const scenario = {
  key: 'A-01', first_line: 'Speaking.', persona: 'skeptical', hidden_goal: 'Learn the next step',
  profile: {first_name: 'Avery', last_name: 'Synthetic', state: 'FL', mode: 'outbound',
    next_section: 'credit', current_score: 75, estimated_dpa: 15000, home_price: 400000,
    phone: 'never sent', email: 'never sent', real_lead_id: 'never sent'},
};

test('builds synthetic context from allowlisted fields and rejects a non-synthetic lead', () => {
  const {payload} = syntheticContext(scenario);
  assert.equal(payload.prephub_snapshot.current_score, 75);
  assert.equal(payload.preparation_context.intake.estimated_dpa, 15000);
  assert.doesNotMatch(JSON.stringify(payload), /never sent/);
  assert.throws(() => syntheticContext({...scenario, profile: {...scenario.profile, last_name: 'Real'}}));
});

test('simulates the approved opening line, then follows the caller AI until Daisy closes', async () => {
  const calls = [];
  const result = await simulateScenario(scenario, {
    prepare() {},
    async practice(body) {
      calls.push(body);
      assert.equal(body.test_only, true);
      assert.equal(body.payload.test_only, true);
      assert.equal(body.payload.lead_id, 'DPA-TEXT-TEST');
      return {ok: true, test_only: true, mode: 'outbound', text: 'Daisy turn', revision: '1',
        actions: [], stage: 'next', ended: calls.length === 3};
    },
    async callerReply({caller}) {
      assert.equal(caller.persona, 'skeptical');
      return {end: false, message: 'I can talk now.'};
    },
  });
  assert.equal(result.status, 'awaiting_grade');
  assert.equal(calls[1].history.at(-1).text, 'Speaking.');
  assert.equal(calls[2].stage, 'next');
  assert.deepEqual(result.transcript.map((turn) => turn.role),
    ['assistant', 'user', 'assistant', 'user', 'assistant']);
});

test('keeps the partial transcript and does not certify an unverified practice response', async () => {
  const result = await simulateScenario(scenario, {
    prepare() {},
    async practice({history}) {
      return {ok: true, test_only: history.length === 0, mode: 'outbound',
        text: 'Daisy turn', revision: '1', actions: []};
    },
  });
  assert.equal(result.status, 'unknown');
  assert.equal(result.transcript.length, 2);
  assert.match(result.issue, /test-only/);
});
