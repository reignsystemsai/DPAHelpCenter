import assert from 'node:assert/strict';

const links = {
  'Start assessment': 'https://www.dpahelpcenter.com/',
  'Log in to PREPHUB': 'https://www.dpahelpcenter.com/prephub/',
  'Start application': 'https://www.dpahelpcenter.com/application/',
  'Save my live spot': 'https://www.dpahelpcenter.com/webinar/prephub-live/?utm_source=instagram',
};
export const assessmentOpener = "Outstanding! Here's the link. It'll only take about 1 to 2 minutes.";
export const assessmentClose = "When you're done, let me know you're finished. I'll be here waiting for you! 😊";
export const anythingElse = 'Is there anything else I can help you with?';

export function grade(messages, { step, end = 'question', buttons = [], text = [], absent = [], scores = [] } = {}, simulation) {
  assert.ok(messages.length, 'No reply was delivered');
  const cards = messages.filter(message => message.buttons?.length);
  const bubbles = messages.filter(message => !message.buttons?.length);
  assert.ok(bubbles.length > 0 && bubbles.length <= 2, 'Expected one or two plain bubbles');
  assert.ok(cards.length <= 1, 'Expected at most one separate button card');
  const prose = bubbles.map(message => message.text).join('\n\n');
  for (const message of messages) assert.equal(message.type, 'text');
  for (const message of bubbles) {
    assert.equal(message.text, message.text.trim());
    assert.doesNotMatch(message.text, /https?:\/\/|www\.|\b(?:system message|test message|debug log|as an ai)\b/i);
    assert.doesNotMatch(message.text, /\[[^\]]*\]|\bthe free assessment\b/i);
    for (const paragraph of message.text.split('\n\n')) {
      if (paragraph.includes('✅') || paragraph.includes('@') || paragraph === assessmentOpener) continue;
      const sentences = paragraph.match(/[.!?]+(?=\s+\p{L}|$)/gu) ?? [];
      assert.ok(sentences.length <= 2, 'More than two consecutive sentences in a paragraph');
    }
  }
  for (const card of cards) {
    assert.match(card.text, /^Tap.{1,32}$/iu);
    assert.equal(new Set(card.buttons.map(button => button.caption)).size, card.buttons.length);
    for (const button of card.buttons) {
      assert.equal(button.type, 'url');
      assert.equal(button.url, links[button.caption]);
    }
  }
  assert.deepEqual(cards.flatMap(card => card.buttons.map(button => button.caption)), buttons);
  for (const pattern of text) assert.match(prose, pattern);
  for (const pattern of absent) assert.doesNotMatch(prose, pattern);
  const last = messages.at(-1)?.text ?? '';
  if (end === 'question') assert.match(last, /\?(?:\s*Just curious)?[^\p{L}\p{N}]*$/iu);
  if (end === 'sign-off') assert.doesNotMatch(prose, /\?|save my live spot|register/i);
  if (end === 'anything else') assert.ok(last.endsWith(anythingElse));
  for (const match of prose.matchAll(/\b(\d{1,3})\s*%/g)) {
    assert.ok(scores.includes(Number(match[1])), 'Readiness percentage was not supplied or verified');
  }
  if (step !== undefined) {
    const turn = simulation.thread.history.at(-1);
    assert.equal(turn.delivery, 'accepted');
    assert.equal(turn.proposal.step, step);
    const prior = simulation.thread.history.filter(turn => turn.role === 'assistant').at(-2)?.content ?? '';
    const opener = /^(great choice|awesome|excellent|outstanding)\b/i;
    const previous = prior.match(opener)?.[1].toLowerCase();
    if (previous) assert.notEqual(prose.match(opener)?.[1].toLowerCase(), previous, 'Repeated acknowledgment');
  }
  return prose;
}
