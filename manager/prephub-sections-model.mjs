import { planCreditJourney } from '../supabase/functions/_shared/credit-journey-plan.mjs';

export const actions = [
  'Opened an email', 'Clicked an email link', 'Replied to an email',
  'Replied to a text', 'Replied on Instagram', 'Answered Daisy', 'Called back',
  'Watched the webinar', 'Logged in to PrepHub', 'Opened a track', 'Finished a track step',
  'Uploaded a document', 'Booked a call with Doug', 'Spoke with Doug',
  'Attended the live PrepHub event', 'Started the application', 'Spoke with agent',
  'Met agent in person'
];
const eastern = new Intl.DateTimeFormat('en-CA', {timeZone:'America/New_York', year:'numeric', month:'2-digit', day:'2-digit'});
const dateLabel = new Intl.DateTimeFormat('en-US', {timeZone:'America/New_York', month:'short', day:'numeric', year:'numeric'});
const dayMs = 86400000;
const dateMs = value => Date.parse(value || '');
const easternDay = value => {
  const at = new Date(value);
  return value && Number.isFinite(+at) ? eastern.format(at) : '';
};
const midnight = value => Date.parse(value + 'T00:00:00Z');
export const createdLabel = value => easternDay(value) ? dateLabel.format(new Date(value)) : 'Unknown';
export const daysSince = (value, now) => {
  const start = midnight(easternDay(value));
  return Number.isFinite(start) ? Math.max(0, (midnight(easternDay(now)) - start) / dayMs) : null;
};
export const meter = (count, total) => total ? 100 * count / total : 0;
export const percent = value => new Intl.NumberFormat('en-US', {maximumFractionDigits:0}).format(value) + '%';

const trackCount = score => Math.max(0, Math.min(4, Math.ceil((100 - score) / 25)));

export function tracksFor(lead, crm) {
  const {score, sections} = crm.progress(lead);
  const requested = new Set(crm.leadTracks(lead).map(track => track.key));
  const remaining = trackCount(score);
  const scoreTrack = track => sections[track.key] === 0 ? 2 : requested.has(track.key) ? 1 : 0;
  const candidates = crm.tracks.filter(track => sections[track.key] !== 25);
  const ranked = (candidates.length === remaining ? candidates : candidates.filter(track=>scoreTrack(track)>0))
    .sort((a,b) => scoreTrack(b) - scoreTrack(a));
  return crm.tracks.filter(track => ranked.slice(0, remaining).includes(track));
}

export function archiveWhen(created, now, evidence, ready) {
  if (!ready || !evidence || !easternDay(created)) return '';
  const start = midnight(easternDay(created));
  const today = midnight(easternDay(now));
  const date = new Date(start);
  const nextMonth = Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1);
  const rollover = (nextMonth - start) / dayMs > 7 ? nextMonth : Infinity;
  const cutoff = Math.min(start + 30 * dayMs, rollover);
  const before = Object.values(evidence.actions || {}).some(action => midnight(easternDay(action.first)) < cutoff);
  const returned = [2,9].some(id => midnight(easternDay(evidence.actions?.[id]?.last)) >= cutoff);
  return today >= cutoff && !before && !returned ? new Date(cutoff).toISOString().slice(0,10) : '';
}

export function archiveMonths(now, entries) {
  const current = new Date(midnight(easternDay(now)));
  const year = current.getUTCFullYear();
  return Array.from({length:12}, (_, i) => {
    const date = new Date(Date.UTC(year,i,1));
    const key = date.toISOString().slice(0,7);
    return {key, label:date.toLocaleDateString('en-US',{month:'short',timeZone:'UTC'}),
      count:entries.filter(entry => entry.archive?.startsWith(key)).length};
  });
}

export function sectionEntry(entry, crm, contact, journey, evidence, now) {
  const {lead} = entry;
  const logged = evidence.actions?.[9]?.first || lead.claimedAt;
  const automaticStage = entry.score === 100 ? 'dpa' : logged ? 'preparation' : 'new';
  const move = lead.crmMove;
  const section = move?.atStage === automaticStage && move.board === 2 &&
    ['new','preparation','dpa'].includes(move.group) ? move.group : automaticStage;
  const checks = new Set(Object.keys(evidence.actions || {}).map(Number));
  const recent = Math.max(dateMs(lead.intakeCreatedAt) || 0, ...Object.values(evidence.actions || {}).map(action => dateMs(action.last) || 0));
  const stalled = daysSince(recent, now);
  return {...entry,automaticStage,section,checks,logged,days:daysSince(lead.intakeCreatedAt,now),
    tracks:tracksFor(lead,crm),trackCount:trackCount(entry.score),stalled:stalled >= 2 ? stalled : 0,
    next:contact.next || crm.checkpoint(lead,contact.task),journey,evidence};
}

export function creditMarkers(entry, templates, now) {
  const templateMap = new Map(templates.map(template => [template.id, template]));
  const created = entry.lead.intakeCreatedAt;
  const start = midnight(easternDay(created));
  const points = [];
  const receipts = entry.evidence.deliveries || [];
  const facts = entry.journey?.facts;
  const seen = new Set((facts?.receipts || []).map(item => JSON.stringify([item.template,item.key])));
  const queued = new Set();
  function add(id, at, sent, queued = false) {
    const template = templateMap.get(id);
    const time = dateMs(at);
    const day = (midnight(easternDay(at)) - start) / dayMs;
    if (!template || template.channel === 'note' || !Number.isFinite(day) || day < 0 || day > 30 || (sent ? time > now : !queued && time < now)) return;
    points.push({day,label:template.label || template.subject || id,sent,at});
  }
  for (const item of receipts) {
    if (item.sent) add(item.template,item.at,true);
    else {
      queued.add(JSON.stringify([item.template,item.key]));
      add(item.template,item.at,false,true);
    }
  }
  if (facts?.released && facts.can_plan && (facts.credit_only || facts.login_at)) {
    const planned = planCreditJourney({...facts,created_at:created,analysis_at:entry.journey.reviewed_at,
      state:entry.lead.nurtureState},now,{forecast:true});
    for (const step of planned) {
      const key = JSON.stringify([step.id,step.key]);
      if (seen.has(key) || queued.has(key) || (facts.sms_stopped && templateMap.get(step.id)?.channel === 'text')) continue;
      add(step.id,new Date(step.due).toISOString(),false);
    }
  }
  const grouped = new Map();
  for (const point of points) {
    const key = JSON.stringify([point.day,point.sent]);
    if (!grouped.has(key)) grouped.set(key,{day:point.day,sent:point.sent,labels:new Set()});
    grouped.get(key).labels.add(point.label);
  }
  return [...grouped.values()].sort((a,b)=>a.day-b.day || Number(b.sent)-Number(a.sent));
}
