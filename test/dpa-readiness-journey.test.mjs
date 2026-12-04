import assert from 'node:assert/strict';
import test from 'node:test';
import { plan, readinessJourneySteps } from '../supabase/functions/prephub-autopilot/policy.mjs';
import { renderDpaReadinessEmail, renderDpaReadinessSms, dpaReadinessSmsSegments } from '../manager/dpa-readiness-templates.mjs';

const ready = Date.parse('2026-12-04T22:00:00Z');
const day = 24 * 60 * 60 * 1000;
const stamp = offset => new Date(ready + offset).toISOString();
const journey = { readyAt: stamp(0) };
const steps = (delta, events = {}) => readinessJourneySteps({ ...journey, ...events }, ready + delta)
  .map(([step]) => step);

test('unwatched leads get one reminder starting at 24 hours', () => {
  assert.deepEqual(steps(day - 1), ['ready']);
  assert.deepEqual(steps(day), ['ready', 'unwatched']);
  assert.deepEqual(steps(day, { watchedAt: stamp(1000) }), ['ready', 'watched']);
});

test('application reminders are timed from opening and end after submission', () => {
  const events = { openedAt: stamp(day) };
  assert.deepEqual(steps(3 * day - 1, events), ['ready']);
  assert.deepEqual(steps(3 * day, events), ['ready', 'day2']);
  assert.deepEqual(steps(6 * day, events), ['ready', 'day5']);
  assert.deepEqual(steps(6 * day, { ...events, submittedAt: stamp(4 * day) }), ['submitted']);
});

test('the readiness journey queues both channels without Daisy calls or tasks', () => {
  const jobs = plan({ track: 'dpa', createdAt: stamp(0), creditRequestAt: stamp(0), journey }, ready + day + 5*60000);
  assert.deepEqual(jobs.map(job => [job.key, job.channel]), [
    ['dpa-journey-ready', 'email'], ['dpa-journey-ready-sms', 'sms'],
    ['dpa-journey-unwatched', 'email'], ['dpa-journey-unwatched-sms', 'sms'],
  ]);
});

test('approved email copy includes stage-specific links and publisher details', () => {
  const context = {
    firstName: 'Doug',
    workshopUrl: 'https://www.dpahelpcenter.com/webinar/',
    applicationUrl: 'https://www.dpahelpcenter.com/application/',
    unsubscribeUrl: 'https://www.dpahelpcenter.com/unsubscribe/',
    address: 'Wyoming address fixture',
  };
  const first = renderDpaReadinessEmail('ready', context);
  assert.equal(first.ctas.length, 2);
  for (const section of ['Credit', 'Income', 'Employment', 'Taxes']) assert.match(first.text, new RegExp('✅ ' + section));
  assert.match(first.html, /Wyoming address fixture/);
  assert.match(first.html, /Unsubscribe/);
  assert.match(renderDpaReadinessEmail('day2', context).text, /it's been 2 days/);
  assert.match(renderDpaReadinessEmail('unwatched', context).text, /Dgb3AwNxzg7/);
  assert.equal(renderDpaReadinessEmail('submitted', context).ctas.length, 0);
});

test('each readiness SMS fits two segments with the real secure-link shapes', () => {
  const id = '00000000-0000-4000-8000-000000000000';
  const workshop = 'https://www.dpahelpcenter.com/prephub/video.html#' + id;
  const application = 'https://www.dpahelpcenter.com/prephub/open.html?ref=' + id + '#' + id;
  const expected = {
    ready: [workshop, application],
    watched: [application],
    unwatched: [workshop, 'Dgb3AwNxzg7'],
    day2: [application, "it's been 2 days"],
    day5: [application, 'Dgb3AwNxzg7'],
    submitted: [],
  };
  for (const [stage, links] of Object.entries(expected)) {
    for (const firstName of ['Doug', 'Étienne', 'မြန်မာ', 'W'.repeat(60)]) {
      const sms = renderDpaReadinessSms(stage, {firstName,workshopUrl:workshop,applicationUrl:application});
      assert.match(sms, /^DPA Help Center:/);
      assert.match(sms, / Reply STOP to opt out\.$/);
      assert.ok(dpaReadinessSmsSegments(sms).segments <= 2, stage + ': ' + firstName);
      for (const link of links) assert.ok(sms.toLowerCase().includes(link.toLowerCase()), stage);
    }
  }
});
