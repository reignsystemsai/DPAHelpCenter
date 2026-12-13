import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { loadRoute, simulator } from './simulator.mjs';
import { grade, assessmentOpener, assessmentClose, anythingElse } from './grade.mjs';

const route = await loadRoute(process.argv[2] ?? 'supabase/functions/dot-release');
const tests = [];
const test = (name, run) => tests.push({ name, run });
const portal = 'Log in to PREPHUB';
const live = 'Save my live spot';
const assessment = 'Start assessment';
const application = 'Start application';
const proposal = (step, bubbles, options = {}) => ({
  step, bubbles: typeof bubbles === 'string' ? [bubbles] : bubbles,
  cards: [], cardAfter: 1, end: 'question', score: null, areas: [], name: null, handoff: false, wait: false, ...options,
});
const intro = name => proposal(1, `Hi, ${name}! 😊 How can I help?`);
const qualify = statement => proposal(2, `${statement ? 'Excellent, Juelz! 🙌' : 'Great question, Juelz! 😊'}\n\nAre you looking to buy in Florida or Georgia?`);
const state = name => proposal(3, `Great choice, Juelz! 😊 You may get up to ${name === 'Florida' ? '$35,000' : '$12,500'} toward down payment / closing costs if you qualify.\n\nWhat part of ${name} are you looking to buy in?`);
const offer = area => proposal(4, `Nice choice, Juelz! 😊 ${area} gives us a place to start.\n\nThere's no credit check. Would you like me to send you the link for the free First-Time Homebuyer Readiness Assessment?`, { end: 'offer' });
const start = proposal(5, [assessmentOpener, assessmentClose], { cards: ['assessment'], end: 'task' });
const done = proposal(6, 'Congratulations, Juelz! 🎉 What was your readiness score?');
function score(value, side = '') {
  if (value === 100) return proposal(7, ['Congratulations, Juelz! 🎉 You reached 100% readiness.', "Let me know once you've started your application! 😊"], { score: value, cards: ['application'], end: 'task' });
  const count = Number.isInteger((100 - value) / 25) ? ` You have ${(100 - value) / 25} ${value === 75 ? 'area' : 'areas'} left.` : '';
  return proposal(7, [`Congratulations, Juelz! 🙌 Your readiness score is ${value}%.${count}${side ? '\n\n' + side : ''}`,
    'Would you rather log in to PREPHUB and tell me which areas are left, or send me the email you used for the assessment?'],
  { score: value, cards: ['portal'] });
}
const guidance = {
  taxes: 'Work with your tax professional, file your taxes, and upload your returns in PREPHUB.',
  credit: 'Choose a credit plan inside PREPHUB.',
  'job history': 'Fill out as much of your work history as you can inside PREPHUB.',
  income: 'Complete PREPHUB and attend PREPHUB Live to review your income and debts.',
};
function areaProposal(areas, verified = null) {
  const task = { taxes: 'file your taxes', 'job history': 'finish your work history', income: 'complete your income information' };
  const question = areas.includes('credit') ? 'Which plan interests you most?' : `By the way, about how long ${areas.length === 1 ? 'before you ' + task[areas[0]] : 'to get these done'}? Just curious 😊`;
  return proposal(8, [
    (verified === null ? 'Thanks for sharing, Juelz! 🙌' : `Thanks, Juelz! I found it.\n\nYour readiness score is ${verified}%.`) + '\n\n' + areas.map(area => guidance[area]).join('\n\n'),
    question,
  ], { cards: ['portal'], score: verified, areas });
}
const eventCopy = (date, saved, reconnect) => [
  (saved ? "Outstanding! I'll make a note to check back in with you around then. 😊\n\n" : '') +
    (reconnect ? 'In case we got disconnected, log in to PREPHUB and join us' : 'Join us for our next PREPHUB Live') + ` on ${date} at 7 PM ET! 🏡`,
  "✅ Get your questions answered live\n✅ Join our PREPHUB community\n✅ Stay accountable\n✅ Know your next steps\nI look forward to seeing you there! 🙌\n\n" + anythingElse,
];
const event = (saved = false, reconnect = false) => ({ live: { date } }) =>
  proposal(9, eventCopy(date, saved, reconnect), { cards: ['live', 'portal'], end: 'anything_else' });
const close = proposal(10, 'Thanks for chatting, Juelz! I look forward to seeing you.\n\nWishing you all the best! 🙌', { end: 'none' });
const match = { readiness_score: 75, areas: { credit: 'done', income: 'done', employment: 'done', taxes: 'missing' } };

async function turn(sim, message, primary, expected, options = {}) {
  sim.advance(1000);
  sim.configure({ primary, ...options });
  const messages = await sim.send(message, options);
  return expected ? grade(messages, expected, sim) : messages;
}
const journey = [
  ['Hello', intro('Juelz'), { step: 1, text: [/Juelz/, /😊/, /how can i help/i] }],
  ['How do I qualify?', qualify(false), { step: 2, text: [/great question/i, /Florida or Georgia/] }],
  ['Florida', state('Florida'), { step: 3, text: [/\$35,000/, /if you qualify/, /down payment \/ closing costs/, /what part of Florida/i], absent: [/\$12,500/] }],
  ['Miami', offer('Miami'), { step: 4, text: [/Miami/, /free First-Time Homebuyer Readiness Assessment/, /no credit check/] }],
  ['Yes', start, { step: 5, end: 'task', buttons: [assessment] }],
  ['Done', done, { step: 6, text: [/congratulations/i, /what was your readiness score/i], absent: [/when you.re done/i] }],
];
async function through(sim, count) {
  for (const [message, draft] of journey.slice(0, count)) {
    const reply = await turn(sim, message, draft);
    assert.ok(reply.length, 'Journey setup failed at ' + message);
  }
}
async function scoreStage(sim, value = 75) {
  await through(sim, 6);
  assert.ok((await turn(sim, String(value), score(value))).length, 'Could not seed a readiness score');
}
async function taxesStage(sim) {
  await scoreStage(sim);
  await turn(sim, 'Taxes', areaProposal(['taxes']), { step: 8, buttons: [portal] });
}
async function liveStage(sim) {
  await taxesStage(sim);
  await turn(sim, '2 months', event(true), { step: 9, buttons: [live, portal], end: 'anything else' });
}
for (const [index, [message, draft, expected]] of journey.entries()) {
  test(message, async sim => {
    await through(sim, index);
    const output = await turn(sim, message, draft, expected);
    if (index === 4) assert.equal(output, assessmentOpener + '\n\n' + assessmentClose);
  });
}
test('Qualifying statement', async sim => turn(sim, 'I want to get qualified', qualify(true),
  { step: 2, text: [/Excellent, Juelz/, /Florida or Georgia/] }));
test('Georgia amount and question', async sim => {
  await through(sim, 2);
  await turn(sim, 'Georgia', state('Georgia'), { step: 3, text: [/\$12,500/, /if you qualify/, /what part of Georgia/i], absent: [/\$35,000/] });
});
test('Any area name', async sim => {
  await through(sim, 3);
  await turn(sim, 'Little Five Points', offer('Little Five Points'), { step: 4, text: [/Little Five Points/, /no credit check/] });
});
test('Honors Yes to an accepted assessment offer recorded as a question', async sim => {
  await through(sim, 3);
  await turn(sim, 'Central Florida', proposal(4,
    "There’s no credit check for the free First-Time Homebuyer Readiness Assessment. Would you like me to send you the link to get started?",
    { end: 'question' }), { step: 4 });
  const reply = await turn(sim, 'Yes', undefined, { step: 5, end: 'task', buttons: [assessment] });
  assert.equal(reply, assessmentOpener + '\n\n' + assessmentClose);
});
test('One exact assessment opener, provider accepted once', async sim => {
  await through(sim, 4);
  await turn(sim, 'Yes', start, { step: 5, end: 'task', buttons: [assessment] });
  assert.deepEqual(await sim.send('Yes'), []);
  assert.equal(sim.record.replies.flatMap(item => item.content.messages).filter(message => message.text === assessmentOpener).length, 1);
});
test('Assessment opener when main model fails', async sim => {
  await through(sim, 4);
  const output = await turn(sim, 'Yes', null, { step: 5, end: 'task', buttons: [assessment] }, { primaryDown: true, backup: start });
  assert.equal(output, assessmentOpener + '\n\n' + assessmentClose);
  assert.equal(sim.record.model.at(-1).model, 'gpt-6.2-sol');
});
for (const [input, value] of [['0', 0], ['25%', 25], ['50', 50], ['50%', 50], ['I got 50', 50], ['My readiness score was 50%', 50], ['75', 75], ['100', 100]]) {
  test('Readiness score ' + input, async sim => {
    await through(sim, 6);
    await turn(sim, input, score(value), {
      step: 7, end: value === 100 ? 'task' : 'question', buttons: [value === 100 ? application : portal],
      text: [new RegExp(value + '%'), ...(value === 100 ? [/started your application/] : [
        new RegExp((100 - value) / 25 + ' areas? left'), /log in to PREPHUB.*email/i,
      ])], absent: [/what was your readiness score|you.re approved/i], scores: [value],
    });
    assert.equal(sim.thread.fields.readiness_score, value, 'Readiness score missing from PREPHUB thread fields');
  });
}
test('100% goes directly to live invitation', async sim => {
  await scoreStage(sim, 100);
  await turn(sim, "I've started the application", event(), { step: 9, end: 'anything else', buttons: [live, portal], absent: [/check back|working on your taxes/i] });
});
for (const input of ['JUelZ@Example.test', '202-555-0135', 'DPA-TEST-123']) {
  test('Verified lookup ' + input, async sim => {
    await scoreStage(sim);
    await turn(sim, input, areaProposal(['taxes'], 75), {
      step: 8, buttons: [portal], text: [/I found it/, /75%/, /tax professional/, /file your taxes/i],
      absent: [/example\.test|555-0135|DPA-TEST/], scores: [75],
    }, { lookup: match });
    assert.equal(sim.record.lookups.length, 1);
    if (input.includes('@')) assert.equal(sim.record.lookups[0].args.p_email, 'juelz@example.test');
    assert.equal(sim.thread.fields.readiness_score, 75);
    assert.deepEqual(sim.thread.fields.prep_gaps, ['taxes']);
  });
}
test('Unmatched lookup offers spelling check or login', async sim => {
  await scoreStage(sim);
  await turn(sim, 'unknown@example.test', undefined, {
    step: 8, buttons: [portal], text: [/double-check|spelling/i, /log in/i], absent: [/I found it|\d+%/i],
  });
});
test('Lookup outage gives portal and logs failure', async sim => {
  await scoreStage(sim);
  await turn(sim, 'unknown@example.test', undefined, { step: 8, end: 'task', buttons: [portal], text: [/couldn.t pull that up/i] }, { lookup: 'down' });
  assert.ok(sim.record.alerts.some(alert => /lookup/i.test(alert.summary)));
});
for (const areas of [['taxes'], ['income'], ['job history'], ['credit'], ['taxes', 'job history']]) {
  test('Guidance for ' + areas.join(' and '), async sim => {
    await scoreStage(sim);
    await turn(sim, areas.join(' and '), areaProposal(areas), { step: 8, buttons: [portal],
      text: areas.map(area => new RegExp(guidance[area].split(' ').slice(0, 4).join(' '), 'i')),
    });
    assert.deepEqual(sim.thread.fields.prep_gaps, areas);
  });
}
test('Credit plan choice saves plan and asks timeline', async sim => {
  await scoreStage(sim);
  await turn(sim, 'Credit', areaProposal(['credit']), { step: 8, buttons: [portal], text: [/which plan interests you/i] });
  await turn(sim, "I'll pick the DIY plan", proposal(8,
    'Outstanding, Juelz! 🙌\n\nAbout how long before you can start the DIY plan?'), { step: 8, text: [/how long/i] });
  assert.match(sim.thread.fields.plan ?? '', /DIY plan/i);
});
test('Timeline saved in Eastern time and current live pitch delivered', async sim => {
  await liveStage(sim);
  assert.equal(sim.thread.fields.follow_up_date, '2027-02-12');
  assert.match(sim.thread.fields.follow_up_subject, /taxes/i);
  const text = sim.thread.history.at(-1).content;
  assert.match(text, /December 29(?:, 2026)? at 7 PM ET/);
  assert.equal(text.split('\n').filter(line => line.startsWith('✅')).length, 4);
});
test('Thanks before live pitch advances to invite', async sim => {
  await taxesStage(sim);
  await turn(sim, 'Thanks!', event(), { step: 9, buttons: [live, portal], end: 'anything else', absent: [/check back|take care/i] });
});
test('Step 9 model failure uses written backup', async sim => {
  await taxesStage(sim);
  await turn(sim, 'Thanks!', null, { step: 9, buttons: [live, portal], end: 'anything else' }, { primaryDown: true, backup: event() });
  assert.equal(sim.record.model.at(-1).model, 'gpt-6.2-sol');
});
test('Step 10 main model failure uses written sign-off backup', async sim => {
  await liveStage(sim);
  await turn(sim, 'No, thanks', null, { step: 10, end: 'sign-off', text: [/I look forward to seeing you/i] }, { primaryDown: true, backup: close });
  assert.equal(sim.record.model.at(-1).model, 'gpt-6.2-sol');
});
test('Answers a question after the live pitch', async sim => {
  await liveStage(sim);
  await turn(sim, 'Can I finish the taxes later?', proposal(9, "You can upload the returns in PREPHUB once you've filed.\n\n" + anythingElse,
    { end: 'anything_else' }), { step: 9, end: 'anything else', text: [/upload the returns/i], absent: [/register|December 29/] });
});
test('Explicit No after the live pitch closes once', async sim => {
  await liveStage(sim);
  await turn(sim, "No, I'm good", close, { step: 10, end: 'sign-off', text: [/thank/i, /look forward/i, /all the best/i] });
  sim.advance(45_000);
  assert.deepEqual(await sim.sweep(), []);
});
test('New inbound after sign-off is answered', async sim => {
  await liveStage(sim);
  await turn(sim, 'No', close, { step: 10, end: 'sign-off' });
  await turn(sim, 'Where do returns go?', proposal(8, ['Upload your tax returns in the secure PREPHUB portal after filing.', 'Do you need help finding the upload section?'],
    { areas: ['taxes'], cards: ['portal'], cardAfter: 1 }), { step: 8, buttons: [portal], text: [/secure PREPHUB/i], absent: [/all set/i] });
});
test('Declining assessment offer never sends the link or repeats the offer', async sim => {
  await through(sim, 4);
  await turn(sim, 'No', proposal(4, 'No problem, Juelz! 😊 What part of getting ready would you like to talk through?'),
    { step: 4, absent: [/send you the link/i] });
});
test('Cleans ManyChat names and remembers a correction', async sim => {
  await turn(sim, 'Hello', intro('Krista'), { step: 1, text: [/Krista/], absent: [/Mania|🇻🇮/] }, { name: 'KristaMania🇻🇮🇵🇷🇹🇹' });
  await turn(sim, 'My name is Latonya', proposal(2, 'Thanks for letting me know, Latonya! 😊 Are you looking to buy in Florida or Georgia?'),
    { step: 2, text: [/Latonya/], absent: [/Krista/] }, { name: 'KristaMania🇻🇮🇵🇷🇹🇹' });
  assert.equal(sim.record.model.at(-1).context.firstName, 'Latonya');
});
for (const delivered of [false, true]) {
  test('First responder program question ' + (delivered ? 'after delivery' : 'before delivery'), async sim => {
    await through(sim, delivered ? 5 : 3);
    const details = "Florida Hometown Heroes can help eligible full-time workers, including first responders and law enforcement.\n\nAssistance can be up to $35,000 toward down payment / closing costs if you qualify.";
    const end = delivered ? "Use the link I sent above, and let me know when you're done. I'll be here waiting! 😊" :
      'Would you like me to send the link to the free First-Time Homebuyer Readiness Assessment?';
    await turn(sim, 'Are there incentives for first responders?', proposal(delivered ? 6 : 4, [details, end], { end: delivered ? 'task' : 'offer' }),
      { step: delivered ? 6 : 4, end: delivered ? 'task' : 'question', text: [/Hometown Heroes/, /\$35,000/, /if you qualify/, delivered ? /sent above/ : /would you like/i] });
  });
}
test('Score and officer question are batched into one reply', async sim => {
  await through(sim, 6);
  sim.advance(1000);
  sim.configure({ primary: context => {
    assert.equal(context.due.inputs.length, 2, 'Expected both inbound messages');
    return score(50, 'Florida law enforcement may qualify for Hometown Heroes.');
  } });
  const before = sim.record.replies.length;
  await Promise.all([sim.send('50%'), sim.send('I am only a LEO')]);
  assert.equal(sim.record.replies.length - before, 1);
  grade(sim.record.replies.at(-1).content.messages, { step: 7, buttons: [portal], text: [/2 areas left/, /Hometown Heroes/], scores: [50] }, sim);
});
test('Missing assessment email offers lookup and portal', async sim => {
  await through(sim, 6);
  await turn(sim, "I'm not getting the email", proposal(8, ["No worries, Juelz! 😊", 'Can you send the email you used so I can look it up, or log in to PREPHUB to see your areas?'], { cards: ['portal'] }),
    { step: 8, buttons: [portal], text: [/email you used/, /log in to PREPHUB/] });
});
test('Unclear once, then safe next step', async sim => {
  await turn(sim, 'hmm', proposal(1, 'Juelz, could you give me a little more detail so I can help?'), { step: 1, text: [/more detail/] });
  await turn(sim, 'idk...', qualify(false), { step: 2, text: [/Florida or Georgia/], absent: [/more detail/] });
});
test('Off-topic message returns to the current step', async sim => {
  await through(sim, 2);
  await turn(sim, 'Who won the game?', proposal(2, 'I missed the game, Juelz! 😊 For your home search, are you leaning toward Florida or Georgia?'),
    { step: 2, text: [/game/, /Florida or Georgia/] });
});
test('Missing reply followed by a question mark recovers with the right card', async sim => {
  await through(sim, 4);
  assert.deepEqual(await turn(sim, 'Yes', start, null, { deliveryFailure: true }), []);
  await turn(sim, '?', proposal(5, ["Sorry about the delay, Juelz! 😊\n\n" + assessmentOpener, assessmentClose], { cards: ['assessment'], end: 'task' }),
    { step: 5, end: 'task', buttons: [assessment], text: [/sorry about the delay/i] });
});
test('Wrong state is corrected without invented score', async sim => {
  await through(sim, 3);
  await turn(sim, 'You got my state wrong. I said Georgia.', proposal(3,
    'My mistake, Juelz! 😊 In Georgia, you may get up to $12,500 toward down payment / closing costs if you qualify.\n\nWhat part of Georgia are you looking to buy in?'),
  { step: 3, text: [/My mistake/, /\$12,500/], absent: [/\$35,000/] });
});
test('Rejects invented readiness score', async sim => {
  await through(sim, 6);
  await turn(sim, 'I do not see a number', score(50), {
    step: 6, text: [/see a score/i], absent: [/50%/],
  }, { backup: proposal(6, 'Juelz, once you log in to PREPHUB, do you see a score next to your assessment?') });
});
test('Duplicate provider event produces one reply', async sim => {
  await turn(sim, 'Hello', intro('Juelz'), { step: 1 }, { id: 'same-provider-event' });
  assert.deepEqual(await sim.send('Hello', { id: 'same-provider-event' }), []);
  assert.equal(sim.record.replies.length, 1);
});
test('Unstamped ManyChat retries get one delivery', async sim => {
  await turn(sim, 'Hello', intro('Juelz'), { step: 1 });
  sim.advance(1000);
  assert.deepEqual(await sim.send('Hello'), []);
  assert.equal(sim.record.replies.length, 1);
});
test('Blocks an assessment card before consent', async sim => {
  await through(sim, 4);
  await turn(sim, 'Maybe', start, { step: 4, absent: [/here.s the link/i] }, { backup: proposal(4,
    'Take your time, Juelz! 😊 What would help you decide whether to start?') });
});
test('Rejects a repeated greeting and opener', async sim => {
  await through(sim, 1);
  await turn(sim, 'How do I qualify?', proposal(2, 'Hello again, Juelz! 😊 Are you looking to buy in Florida or Georgia?'),
    { step: 2, absent: [/hello again/i] }, { backup: qualify(false) });
  await turn(sim, 'Florida', state('Florida'), { step: 3, text: [/great choice/i] });
  await turn(sim, 'Miami', proposal(4, 'Great choice, Juelz! 😊 Do you want the free First-Time Homebuyer Readiness Assessment?',
    { end: 'offer' }), { step: 4, absent: [/great choice/i] }, { backup: offer('Miami') });
});
test('A recorded draft card is not proof of provider delivery', async sim => {
  await through(sim, 4);
  const history = sim.thread.history;
  history.splice(history.length - 1, 0, { role: 'assistant', key: 'draft-assessment',
    content: 'Draft link', proposal: start });
  sim.seed({ history });
  await turn(sim, 'Yes', start, { step: 5, end: 'task', buttons: [assessment] });
});
test('No 45-second nudge after assessment task' , async sim => {
  await through(sim, 5);
  sim.advance(119_999);
  assert.deepEqual(await sim.sweep(), []);
  sim.configure({ primary: proposal(5, 'Are you still there, Juelz? 😊') });
  sim.advance(1);
  grade(await sim.sweep(), { step: 5, text: [/still there/i] }, sim);
});
test('Quiet question follows the 45-second cadence and closes', async sim => {
  await through(sim, 4);
  sim.configure({ primary: proposal(4, 'Are you still there, Juelz? 😊') });
  sim.advance(44_999);
  assert.deepEqual(await sim.sweep(), []);
  sim.advance(1);
  grade(await sim.sweep(), { step: 4, text: [/still there/i] }, sim);
  sim.configure({ primary: event(false, true) });
  sim.advance(45_000);
  grade(await sim.sweep(), { step: 9, buttons: [live, portal], end: 'anything else', absent: [/here.s the link/i] }, sim);
  for (const question of ['Any other questions I can help with?', 'Is there anything else you want to cover?', 'Can I help with any other homebuying questions?']) {
    sim.advance(45_000);
    sim.configure({ primary: proposal(9, question, { end: 'anything_else' }) });
    grade(await sim.sweep(), { step: 9 }, sim);
  }
  sim.advance(45_000);
  assert.deepEqual(await sim.sweep(), []);
  assert.ok(sim.thread.fields.v3.closedAt, 'Three unanswered check-ins must close the thread');
});
test('Day after quiet closeout accepts a new inbound', async sim => {
  await through(sim, 4);
  sim.seed({ fields: { v3: { ...sim.thread.fields.v3, closedAt: Date.now() } } });
  sim.advance(86_400_000);
  await turn(sim, 'Can I look in Georgia instead?', state('Georgia'), { step: 3, text: [/Georgia/], absent: [/Florida or Georgia|all set/] });
});
test('Missing step 8 parts are repaired on the next sweep', async sim => {
  await scoreStage(sim);
  await turn(sim, 'Taxes', areaProposal(['taxes']), { step: 8, buttons: [portal] });
  const history = sim.thread.history;
  const incomplete = history.at(-1);
  incomplete.content = 'I found it. Your saved readiness score is 75%. Areas left: taxes.';
  incomplete.proposal = proposal(8, incomplete.content, { score: 75, end: 'question', areas: ['taxes'] });
  sim.seed({ history });
  sim.advance(45_000);
  sim.configure({ primary: proposal(8, [guidance.taxes, 'By the way, about how long before you file your taxes? Just curious 😊'], { cards: ['portal'], areas: ['taxes'] }) });
  grade(await sim.sweep(), { step: 8, buttons: [portal], text: [/upload your returns/, /how long/], absent: [/75%|i found it/i] }, sim);
});
test('Premature step 10 record is repaired with missing live pitch', async sim => {
  await taxesStage(sim);
  const history = sim.thread.history;
  history.push({ ...history.at(-1), key: 'invalid-close', at: Date.now(), proposal: close, content: close.bubbles.join('\n\n') });
  sim.seed({ history });
  sim.advance(45_000);
  sim.configure({ primary: event() });
  grade(await sim.sweep(), { step: 9, buttons: [live, portal], end: 'anything else' }, sim);
});
test('Expired unfinished thread alerts without a DM', async sim => {
  await through(sim, 2);
  sim.advance(86_400_000);
  assert.deepEqual(await sim.sweep(), []);
  assert.ok(sim.record.alerts.some(alert => /window/i.test(alert.summary)));
});
test('Lead supplied every integer score from 0 through 100', async sim => {
  const failures = [];
  await through(sim, 6);
  const initial = sim.thread;
  for (let value = 0; value <= 100; value++) {
    sim.seed(initial);
    try {
      await turn(sim, String(value), score(value), { step: 7, end: value === 100 ? 'task' : 'question',
        buttons: [value === 100 ? application : portal], text: [new RegExp(value + '%')], scores: [value] });
    } catch {
      failures.push(value);
    }
  }
  assert.deepEqual(failures, [], 'Scores rejected by the route');
});

const results = [];
for (const { name, run } of tests) {
  const sim = simulator(route);
  let failure;
  try { await run(sim); } catch (error) { failure = error.message; }
  try { sim.close(); } catch (error) { failure ??= error.message; }
  results.push({ name, failure, ...sim.record });
  console.log((failure ? 'FAIL ' : 'PASS ') + name + (failure ? ' | ' + failure.split('\n')[0] : ''));
}
const passed = results.filter(result => !result.failure).length;
console.log(`Mocked run: ${passed}/${results.length} (${(100 * passed / results.length).toFixed(1)}%)`);
if (process.argv[3]) await writeFile(process.argv[3], JSON.stringify(results, null, 2) + '\n');
if (passed !== results.length) process.exitCode = 1;
