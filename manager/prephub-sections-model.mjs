import { planCreditJourney } from '../supabase/functions/_shared/credit-journey-plan.mjs';

export const actions = [
  'Opened an email', 'Clicked an email link', 'Replied to an email',
  'Replied to a text', 'Replied on Instagram', 'Answered Daisy', 'Called back',
  'Watched the webinar', 'Logged in to PrepHub', 'Opened a track', 'Finished a track step',
  'Uploaded a document', 'Booked a call with Doug', 'Spoke with Doug',
  'Attended the live PrepHub event', 'Started the application', 'Live call with agent',
  'Agent Connect', 'Lender approval'
];
// DPA Ready handoff steps replace the preparation tracks once a lead reaches DPA Ready.
export const handoffSteps = [
  {action:16, letter:'A', label:'Application'},
  {action:17, letter:'L', label:'Live call'},
  {action:19, letter:'P', label:'Lender approval'},
  {action:18, letter:'C', label:'Agent Connect'}
];
export const handoffDone = (entry, step) => Boolean(entry.evidence?.actions?.[step.action]);
const eastern = new Intl.DateTimeFormat('en-CA', {timeZone:'America/New_York', year:'numeric', month:'2-digit', day:'2-digit'});
const dateLabel = new Intl.DateTimeFormat('en-US', {timeZone:'America/New_York', month:'short', day:'numeric', year:'numeric'});
const dayMs = 86400000;
const dateMs = value => Date.parse(value || '');
const easternDay = value => {
  const at = new Date(value);
  return value && Number.isFinite(+at) ? eastern.format(at) : '';
};
const midnight = value => Date.parse(value + 'T00:00:00Z');
const arrivalLabel = new Intl.DateTimeFormat('en-US', { month:'short', day:'numeric', hour:'numeric', minute:'2-digit', timeZone:'America/New_York' });
export const arrivedLabel = value => easternDay(value) ? arrivalLabel.format(new Date(value)) : 'Unknown';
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

export function archiveWhen(created, now, evidence, section) {
  if (section !== 'new' || !easternDay(created) || Object.keys(evidence.actions).length || daysSince(created, now) < 30) return '';
  return new Date(midnight(easternDay(created)) + 30 * dayMs).toISOString().slice(0,10);
}

export function checksInRange(evidence, range) {
  return new Set(Object.entries(evidence.actions).filter(([, action]) =>
    action.days.some(day => day >= range.from && day <= range.through)).map(([id]) => Number(id)));
}

export function summarizeCohort(entries) {
  const groups = {new:[], preparation:[], dpa:[], archive:[]};
  const sources = {google:0, instagram:0, other:0};
  for (const entry of entries) {
    groups[entry.archive ? 'archive' : entry.section].push(entry);
    const source = entry.evidence.source;
    sources[source === 'Google' ? 'google' : source === 'Instagram' ? 'instagram' : 'other']++;
  }
  return {groups, sources, total:entries.length};
}

export function archiveMonths(entries) {
  const months = new Map();
  for (const {archive} of entries) {
    const month = archive.slice(0,7);
    months.set(month, (months.get(month) || 0) + 1);
  }
  const label = new Intl.DateTimeFormat('en-US', {month:'short', year:'numeric', timeZone:'UTC'});
  return [...months].sort(([a],[b]) => a.localeCompare(b)).map(([key,count]) =>
    ({key, count, label:label.format(new Date(key + '-01T00:00:00Z'))}));
}

export function sectionEntry(entry, crm, contact, journey, evidence, now, range) {
  const {lead} = entry;
  const logged = evidence.actions[9]?.first;
  const application = evidence.actions[16]?.first;
  const automaticStage = application || entry.score === 100 ? 'dpa' : logged ? 'preparation' : 'new';
  const move = lead.crmMove;
  const section = move?.atStage === automaticStage && move.board === 2 &&
    Boolean(move.atApplication) === Boolean(application) &&
    ['new','preparation','dpa'].includes(move.group) ? move.group : automaticStage;
  const checks = checksInRange(evidence, range);
  const lastAction = Math.max(0, ...Object.values(evidence.actions).map(action => dateMs(action.last) || 0));
  const recent = Math.max(dateMs(lead.intakeCreatedAt) || 0, lastAction);
  const stalled = daysSince(recent, now);
  const stalledDays = stalled >= 2 ? stalled : 0;
  const priorityKey = JSON.stringify([entry.track?.key || '', section, lastAction, entry.nextTemplate || '']);
  const saved = lead.crmPriorityDone;
  const priorityDone = saved === priorityKey || (saved === entry.priorityKey &&
    !application && section === entry.section && lastAction <= entry.lastTouch);
  return {...entry,automaticStage,section,application,checks,lastAction,logged,days:daysSince(lead.intakeCreatedAt,now),
    tracks:tracksFor(lead,crm),trackCount:trackCount(entry.score),stalled:stalledDays,stalledDays,priorityKey,priorityDone,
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
