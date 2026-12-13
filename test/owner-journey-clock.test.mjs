import assert from 'node:assert/strict';
import {test} from 'node:test';
import {ownerJourneyPlan} from '../supabase/functions/prephub-autopilot/owner-journey-clock.mjs';

const startedAt = '2026-12-05T03:20:00.000Z';
const start = Date.parse(startedAt);
const at = minutes => start + minutes * 60_000;
const stuck = {stage:'new',track:'prephub',state:'GA',score:75};
const mover = {stage:'ready',track:'dpa',state:'FL',score:100};
const get = (lead, minutes, key) => ownerJourneyPlan(lead, startedAt, at(minutes)).find(job => job.key===key);

test('stalled lead sees relative production steps at days two, three and thirty', () => {
  assert.equal(get(stuck,3,'day-2'),undefined);
  assert.equal(get(stuck,4,'day-2').day,2);
  assert.equal(Date.parse(get(stuck,6,'day-3').due),at(6));
  assert.equal(get(stuck,60,'day-30').day,30);
  assert.ok(get(stuck,60,'day-30').expires>at(60));
  assert.equal(get(stuck,61,'day-30'),undefined);
});
test('the mover enters ready and transitions to the existing application step', () => {
  assert.equal(get(mover,0,'dpa-welcome').day,0);
  assert.equal(get(mover,0,'ready-call').channel,'call');
  const applied = {...mover,stage:'applied',applicationAt:new Date(at(2)).toISOString()};
  assert.equal(get(applied,4,'ready-call'),undefined);
  assert.equal(get(applied,4,'application').due,new Date(at(4)).toISOString());
});
test('scheduled broadcasts and evidence predating this rehearsal are excluded', () => {
  const jobs = ownerJourneyPlan({...stuck,watchedAt:'2026-12-04T00:00:00.000Z'},startedAt,at(10));
  assert.ok(jobs.every(job=>!job.key.startsWith('webinar-live-')));
  assert.ok(jobs.some(job=>job.key==='day-5'));
  assert.ok(jobs.every(job=>job.key!=='watch-no-login'));
});
