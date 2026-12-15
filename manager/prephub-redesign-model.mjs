import { dayColumn, rows } from './credit-journey-model.mjs';

const day = 86400000;
const timestamp = value => Date.parse(value || '') || 0;

export function prepStage(lead, crm) {
  const stage = crm.automaticGroup(lead);
  const move = lead.crmMove;
  if (stage === 'dpa') return stage;
  if (move?.atStage === stage && ['new', 'preparation'].includes(move.group) && move.board === 2) return move.group;
  return stage;
}

export function prepEntry(lead, buyer, crm, templates, journey, contact, now) {
  const automaticStage = crm.automaticGroup(lead);
  const section = prepStage(lead, crm);
  const { score, sections } = crm.progress(lead);
  const intakeTracks = crm.leadTracks(lead);
  const needs = score === 100 ? [] : crm.tracks.filter(track => sections[track.key] === 0 ||
    (sections[track.key] !== 25 && intakeTracks.includes(track)));
  const track = needs.find(item => item.key === lead.crmTrack) || needs[0];
  const isCredit = track?.key === 'credit';
  const last = isCredit && templates.get(journey?.last_template);
  const next = isCredit && templates.get(journey?.next_template);
  const anchor = isCredit && journey ? Math.max(timestamp(journey.last_step_at), timestamp(journey.reviewed_at), timestamp(journey.last_sent_at),
    timestamp(lead.claimedAt), timestamp(lead.crmFacts?.login), timestamp(lead.intakeCreatedAt)) : 0;
  const stalled = anchor ? Math.max(0, Math.floor((now - anchor) / day)) : 0;
  const stalledDays = stalled >= 2 ? stalled : 0;
  const lastTouch = Math.max(contact.lastContact || 0, timestamp(contact.reply?.occurred_at || contact.reply?.created_at),
    isCredit ? timestamp(journey?.last_sent_at) : 0);
  const checkpoint = last || next;
  const dayPosition = checkpoint && dayColumn(checkpoint.day_label);
  const dayLabel = isCredit ? dayPosition || (anchor && !last ? 'Day 0' : '') : '';
  const scenario = checkpoint && rows[checkpoint.row_code] || '';
  const priorityKey = JSON.stringify([track?.key || '', section, anchor, lastTouch, journey?.next_template || '']);
  const handoff = lead.nurture?.handoff ? 'Handoff done' :
    (lead.nurture?.call_at || lead.nurture?.call_completed || lead.nurture?.application) ? 'Handoff in progress' : 'Hit 100%';

  return { lead, buyer, automaticStage, section, score, track, alsoNeeds: needs.filter(item => item !== track),
    stalledDays, lastTouch, dayLabel, scenario, priorityKey, handoff, moving: Boolean(anchor) && !stalledDays,
    nextMessage: next ? `${next.channel === 'text' ? 'Text' : next.channel === 'call' ? 'Call' : 'Email'} · ${next.subject || next.label}` : '',
    nextDue: next ? timestamp(journey.next_due_at) : 0 };
}

export function worstFirst(a, b) {
  return b.stalledDays - a.stalledDays || Number(Boolean(a.lastTouch)) - Number(Boolean(b.lastTouch)) ||
    a.lastTouch - b.lastTouch || a.lead.name.localeCompare(b.lead.name);
}
