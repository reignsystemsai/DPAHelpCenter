import { dayColumn, days, rows } from './credit-journey-model.mjs';
import { planCreditJourney } from '../supabase/functions/_shared/credit-journey-plan.mjs';

const day = 86400000;
const timestamp = value => Date.parse(value || '') || 0;

export function prepStage(lead, crm) {
  const stage = crm.automaticGroup(lead);
  const move = lead.crmMove;
  if (stage === 'dpa') return stage;
  if (move?.atStage === stage && ['new', 'preparation'].includes(move.group) && move.board === 2) return move.group;
  return stage;
}

const ageOfDay = label => label === 'Day 0 +3h' ? 3 / 24 : Number(label.match(/^Day (\d+)$/)?.[1]);

function creditPosition(lead, templates, journey, now) {
  const facts = journey?.facts || {};
  const created = lead.intakeCreatedAt;
  const login = facts.login_at || lead.claimedAt || lead.crmFacts?.login;
  const choice = facts.events?.findLast(event => event.kind === 'path');
  const paid = facts.paid_at || lead.creditPlanRequest?.requested_at;
  const entry = timestamp(choice?.occurred_at || paid || login || created);
  const age = entry ? Math.max(0, (now - entry) / day) : -1;
  const current = days.filter(label => ageOfDay(label) <= age).at(-1);
  const last = templates.get(journey?.last_template);
  const lastDay = last && timestamp(journey.last_sent_at) >= entry && dayColumn(last.day_label);
  const monthly = days.indexOf('Later/Monthly');
  const index = Math.max(days.indexOf(current), days.indexOf(lastDay));
  const dayLabel = index >= 0 ? days[Math.min(index, monthly)] : '';
  const queued = templates.get(journey?.next_template);
  const eligible = facts.released && facts.can_plan && (facts.credit_only || login);
  const receipts = new Set((facts.receipts || []).map(receipt => JSON.stringify([receipt.template, receipt.key])));
  const forecast = planCreditJourney({
    ...facts, created_at: created, login_at: login, paid_at: paid, analysis_at: journey?.reviewed_at,
    state:lead.nurtureState, credit_only: facts.credit_only || !login
  }, now, { forecast:true }).find(job => {
    const template = templates.get(job.id);
    return template && !(facts.sms_stopped && template.channel === 'text') &&
      !receipts.has(JSON.stringify([job.id, job.key])) && (facts.receipts || job.id !== journey?.last_template || job.key.startsWith('cycle-'));
  });
  const next = queued || templates.get(forecast?.id);
  const nextDue = queued ? timestamp(journey.next_due_at) : forecast?.due || 0;
  const nextMessage = next ? `${next.day_label} · ${next.channel === 'text' ? 'Text' : next.channel === 'call' ? 'Call' : 'Email'} · ${next.label || next.subject}` : '';
  const nextNote = queued ? '' : !journey?.facts ? 'Marketing forecast · enrollment unverified' :
    !facts.released ? 'Marketing forecast · outside live rollout' :
    !eligible ? 'Marketing forecast · outreach ineligible' : nextDue <= now ? 'Due in Marketing · waiting for queue' : 'Marketing forecast';
  const anchor = Math.max(entry, timestamp(journey?.last_step_at), timestamp(journey?.reviewed_at), timestamp(journey?.last_sent_at));
  const scenario = rows[(next || last)?.row_code] || rows[choice?.data?.path === 'outside' ? 'B' : paid ? 'A' : login ? 'D' : 'N'];
  return { anchor, dayLabel, scenario, nextMessage, nextDue, nextNote: next && nextNote, nextTemplate:next?.id };
}

export function prepEntry(lead, buyer, crm, templates, journey, contact, now) {
  const automaticStage = crm.automaticGroup(lead);
  const section = prepStage(lead, crm);
  const { score, sections } = crm.progress(lead);
  const intakeTracks = crm.leadTracks(lead);
  const needs = score === 100 ? [] : crm.tracks.filter(track => sections[track.key] === 0 ||
    (sections[track.key] !== 25 && intakeTracks.includes(track)));
  const track = crm.tracks.find(item => item.key === lead.crmTrack && score < 100 && sections[item.key] !== 25) || needs[0];
  const credit = track?.key === 'credit' ? creditPosition(lead, templates, journey, now) : {};
  const stalled = credit.anchor ? Math.max(0, Math.floor((now - credit.anchor) / day)) : 0;
  const stalledDays = stalled >= 2 ? stalled : 0;
  const lastTouch = Math.max(contact.lastContact || 0, timestamp(contact.reply?.occurred_at || contact.reply?.created_at),
    track?.key === 'credit' ? timestamp(journey?.last_sent_at) : 0);
  const priorityKey = JSON.stringify([track?.key || '', section, credit.anchor || 0, lastTouch, credit.nextTemplate || '']);
  const handoff = lead.nurture?.handoff ? 'Handoff done' :
    (lead.nurture?.call_at || lead.nurture?.call_completed || lead.nurture?.application) ? 'Handoff in progress' : 'Hit 100%';

  return { lead, buyer, automaticStage, section, score, track, alsoNeeds: needs.filter(item => item !== track),
    stalledDays, lastTouch, ...credit, priorityKey, handoff, moving: Boolean(credit.anchor) && !stalledDays };
}

export function worstFirst(a, b) {
  return b.stalledDays - a.stalledDays || Number(Boolean(a.lastTouch)) - Number(Boolean(b.lastTouch)) ||
    a.lastTouch - b.lastTouch || a.lead.name.localeCompare(b.lead.name);
}
