import {intervals, plan} from './policy.mjs';

export const MINUTES_PER_DAY = 2;
const realDay = MINUTES_PER_DAY * 60_000;
const ratio = intervals.DAY / realDay;
const journeyLength = 30 * realDay;
const finalClaimWindow = 60_000;
const anchors = ['readyAt', 'dpaEnteredAt', 'applicationAt', 'lastActivity', 'watchedAt', 'welcomeBackSentAt'];

export function ownerJourneyPlan(lead, startedAt, now, options) {
  const start = Date.parse(startedAt);
  if (!Number.isFinite(start) || !Number.isFinite(now) || now < start || now > start + journeyLength) return [];
  const virtual = time => start + (time - start) * ratio;
  const real = time => start + (time - start) / ratio;
  const projected = {...lead, createdAt: startedAt, legacyAt: null};
  for (const key of anchors) {
    const stamp = Date.parse(lead[key]);
    projected[key] = stamp >= start && stamp <= now ? new Date(virtual(stamp)).toISOString() : null;
  }

  return plan(projected, virtual(now), options).flatMap(job => {
    // Calendar broadcasts retain their real dates and are outside this relative journey.
    if (job.key.startsWith('webinar-live-')) return [];
    const due = real(Date.parse(job.due));
    if (due > start + journeyLength) return [];
    return [{
      ...job, due: new Date(due).toISOString(),
      ...(job.expires ? {expires: Math.min(real(job.expires), start + journeyLength + finalClaimWindow)} : {}),
      day: Math.floor(Math.max(0, due-start) / realDay),
      callNote: null,
    }];
  });
}
