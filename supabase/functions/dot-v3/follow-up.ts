import type {Thread} from "./types.ts";

const zone = "America/New_York";
const numbers: Record<string,number> = {one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,eleven:11,twelve:12};
export function followUp(row: Thread, now = new Date()) {
  const lead = row.history.findLast(turn=>turn.role==="user");
  const before = row.history.slice(0,lead?row.history.lastIndexOf(lead):0).findLast(turn=>turn.role==="assistant");
  const prior = row.history.findLast(turn=>turn.role==="assistant" && (turn.proposal?.step===8 || turn.step===8));
  if (!lead || !before || !prior || (!/how long|timeline|when (?:do|can|will|are)/i.test(before.content) && before!==prior)) return;
  const timeline = lead.content.trim();
  if (/\b(?:maybe|or|between|not sure|depending)\b/i.test(timeline)) return;
  const today = new Date(new Intl.DateTimeFormat("en-CA",{timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit"}).format(now)+"T00:00:00Z");
  if (!Number.isFinite(+today)) return;
  const explicit = timeline.match(/\b\d{4}-\d{2}-\d{2}\b/)?.[0];
  const relative = /\b(\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+(day|week|month|year)s?\b/i.exec(timeline);
  const due = new Date(today);
  if (explicit) {
    due.setTime(Date.parse(explicit+"T00:00:00Z"));
    if (!Number.isFinite(+due) || due.toISOString().slice(0,10)!==explicit) return;
  } else if (/\btomorrow\b/i.test(timeline)) due.setUTCDate(due.getUTCDate()+1);
  else if (relative) {
    const n=numbers[relative[1].toLowerCase()]??Number(relative[1]), unit=relative[2].toLowerCase();
    if (unit==="month" || unit==="year") {
      const day=due.getUTCDate();
      due.setUTCDate(1);
      due.setUTCMonth(due.getUTCMonth()+n*(unit==="year"?12:1));
      const last=new Date(Date.UTC(due.getUTCFullYear(),due.getUTCMonth()+1,0)).getUTCDate();
      due.setUTCDate(Math.min(day,last));
    } else due.setUTCDate(due.getUTCDate()+n*(unit==="week"?7:1));
  } else return;
  const areas=prior.proposal?.areas.length?prior.proposal.areas:row.fields.prep_gaps;
  if (!(+due>+today) || !Array.isArray(areas) || !areas.length ||
    !areas.every(area=>["taxes","credit","income","job history"].includes(area))) return;
  return {follow_up_date:due.toISOString().slice(0,10),follow_up_subject:"PREPHUB: "+areas.join(", "),timeline};
}
