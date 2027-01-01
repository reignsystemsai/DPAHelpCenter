import test from 'node:test';
import assert from 'node:assert/strict';
import { CLOSER, mayReply, nextStep, scrub, settle, textBody } from '../supabase/functions/daisy-texts/brain.mjs';

test('each person gets the next step from their own record', () => {
  const id = p => nextStep({ found: true, track: 'prephub', logged_in: true, section: 'credit', ...p }).id;
  assert.deepEqual([nextStep({ found: false }).id, id({ logged_in: false }), id({}), id({ reports: 1 }), id({ reports: 3 }), id({ section: 'taxes' }), id({ section: 'dti' }), id({ section: 'job' }), id({ section: null })],
    ['start', 'login', 'credit_reports', 'credit_reports_rest', 'credit_review', 'taxes', 'income', 'job', 'open']);
  assert.deepEqual([id({ track: 'dpa' }), id({ track: 'dpa', app_started: true }), id({ track: 'dpa', app_started: true, app_submitted: true }), id({ track: 'dpa', app_submitted: true, preapproved: true })], ['application', 'finish_application', 'preapproval', 'realtor']);
  assert.equal(id({ track: 'dpa', missed_call_at: 'x' }), 'rebook'); assert.equal(id({ missed_call_at: 'x' }), 'credit_reports'); // calls are only for people at 100%
});
test('private details never reach the model', () => {
  const s = scrub('Pat Sample\npat@example.com\n1 Test St Tampa 33600\n8135550100\n1234\n01/02/1980');
  assert.ok(s.private); assert.doesNotMatch(s.text, /1234|1980|example|0100/);
  assert.deepEqual(scrub('Password: Sample123!'), { text: '[private details removed]', private: true });
  assert.deepEqual(scrub('Can I call at 3:30 on Tuesday?'), { text: 'Can I call at 3:30 on Tuesday?', private: false });
  assert.doesNotMatch(scrub('my last 4 is 9876').text, /9876/);
});
test('no promises, no goodbye before the closing question, no repeated link', () => {
  const t = [{ who: 'person', text: 'hi' }];
  for (const reply of ['Great news, you’re approved!', 'I guarantee it', 'Text me your password', 'Go to evil.com']) assert.equal(settle({ reply, action: 'continue', link: 'none' }, t).action, 'handoff');
  for (const reply of ['That doesn’t mean you’re approved yet.', 'It is not guaranteed.', 'I can’t say whether you are approved.']) assert.equal(settle({ reply, action: 'continue', link: 'none' }, t).action, 'continue', reply);
  const early = settle({ reply: 'Have a great day.', action: 'end', link: 'none' }, t); assert.equal(early.action, 'continue'); assert.ok(early.reply.endsWith(CLOSER));
  assert.equal(settle({ reply: 'Have a great day.', action: 'end', link: 'none' }, [...t, { who: 'daisy', text: CLOSER }, { who: 'person', text: 'no' }]).action, 'end');
  assert.equal(settle({ reply: 'Go ahead.', action: 'continue', link: 'prephub' }, [...t, { who: 'daisy', text: 'a', link: 'prephub' }, { who: 'person', text: 'ok' }]).link, 'none');
});
test('Daisy stays out when the team is already texting or they opted out', () => {
  assert.equal(mayReply({ team_texted_at: new Date().toISOString() }), 'team_is_on_it'); assert.equal(mayReply({ stopped: true }), 'opted_out'); assert.equal(mayReply({ team_texted_at: '2020-01-01' }), 'yes');
});
test('the first text never rushes them off, and the wording keeps the slash', () => {
  const t = [{ who: 'person', text: 'Hello' }];
  const a = settle({ reply: 'Hi Pat. Your next step is to log in. ' + CLOSER, action: 'continue', link: 'prephub' }, t);
  assert.ok(!a.reply.includes(CLOSER) && a.reply.endsWith('?')); assert.equal(textBody(a).split('\n')[1], 'https://www.dpahelpcenter.com/prephub/');
  assert.match(settle({ reply: 'Up to $35,000 toward your down payment and closing costs.', action: 'continue', link: 'none' }, t).reply, /down payment \/ closing costs/);
});
test('a new conversation after goodbye starts fresh', () => {
  const t = [{ who: 'daisy', text: CLOSER, link: 'prephub', action: 'continue' }, { who: 'person', text: 'no' }, { who: 'daisy', text: 'Bye', action: 'end' }, { who: 'person', text: 'hey one more thing' }];
  assert.equal(settle({ reply: 'Sure, here it is.', action: 'continue', link: 'prephub' }, t).link, 'prephub'); assert.equal(settle({ reply: 'Bye now.', action: 'end', link: 'none' }, t).action, 'continue');
});
