// What each DPA Ready person needs next. Pure rules, no network: the page shows the same scripts and rhythm this follows.
import { JOURNEY, RHYTHM } from "../../../manager/call-journey-scripts.mjs";
const HOUR = 36e5, DAY = 24 * HOUR;
export const CALLS = Object.fromEntries(JOURNEY.flatMap((t) => t.calls.map((c) => [c.id, { ...c, track: t.id }])));
const PACE = Object.fromEntries(RHYTHM.map((r) => [r.id, r.steps]));
const ms = (v) => v ? new Date(v).getTime() : 0;
const hours = (t) => /^Day (\d+)/.test(t) ? Number(t.slice(4)) * 24 : /hour/.test(t) ? parseInt(t, 10) : t === "Same day" ? 4 : /Monthly/.test(t) ? Infinity : 0;
const channel = (w) => /call/i.test(w) ? "call" : /text/i.test(w) ? "sms" : "email";

function local(now, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }).formatToParts(new Date(now)).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) };
}
// Part of the Florida panhandle is an hour behind. Where a zip could be either, both clocks must agree.
export function zones(state, zip) {
  if (state === "GA") return ["America/New_York"];
  if (state !== "FL") return [];
  const z = String(zip || "").slice(0, 5);
  return /^325/.test(z) ? ["America/Chicago"] : /^3[2-4]\d{3}$/.test(z) && !/^324/.test(z) ? ["America/New_York"] : ["America/New_York", "America/Chicago"];
}
export function holiday(day) {
  const y = Number(day.slice(0, 4)), iso = (d) => d.toISOString().slice(0, 10);
  const fixed = (yy, m, d) => { const v = new Date(Date.UTC(yy, m - 1, d)), w = v.getUTCDay(); return [iso(v), iso(new Date(v.getTime() + (w === 6 ? -DAY : w === 0 ? DAY : 0)))]; };
  const nth = (m, w, n) => { const v = new Date(Date.UTC(y, m - 1, 1)); v.setUTCDate(1 + (w + 7 - v.getUTCDay()) % 7 + (n - 1) * 7); return iso(v); };
  const last = new Date(Date.UTC(y, 5, 0)); last.setUTCDate(last.getUTCDate() - (last.getUTCDay() + 6) % 7);
  return [...fixed(y, 1, 1), ...fixed(y + 1, 1, 1), ...fixed(y, 6, 19), ...fixed(y, 7, 4), ...fixed(y, 11, 11), ...fixed(y, 12, 25), nth(1, 1, 3), nth(2, 1, 3), iso(last), nth(9, 1, 1), nth(10, 1, 2), nth(11, 4, 4)].includes(day);
}
// Calls 10am to 7pm their time, texts 9am to 8pm, seven days a week, holidays off. Email any time.
export function open(ch, p, now) {
  if (ch === "email") return true;
  const z = zones(p.state, p.zip), [a, b] = ch === "call" ? [10, 19] : [9, 20];
  return z.length > 0 && z.every((tz) => { const t = local(now, tz); return t.hour >= a && t.hour < b && !holiday(t.day); });
}
export function spot(p) {
  if (p.met_at) return null;
  return p.realtor_at ? "D6" : p.approved_at ? "D5" : p.submitted_at ? "D4" : p.started_at ? "D3" : p.asked_at ? "D2" : "D1";
}
const began = (p, id) => ms({ D1: p.ready_at, D2: p.asked_at, D3: p.started_at, D4: p.submitted_at, D5: p.approved_at, D6: p.realtor_at }[id]) || ms(p.ready_at);

// Returns what is due now, or why nothing is. on = when the rhythm was switched on, so nobody gets a pile of late messages.
export function next(p, now, on) {
  const id = spot(p); if (!id) return { id: null, wait: "Already met the realtor" };
  const from = Math.max(began(p, id), ms(on)), touches = (p.touches || []).map((t) => ({ ...t, at: ms(t.at) })), ours = touches.filter((t) => t.out), theirs = touches.filter((t) => !t.out);
  const since = ours.filter((t) => t.at >= from), sent = (c) => since.filter((t) => t.ch === c).length, latest = (a) => Math.max(0, ...a.map((t) => t.at));
  const out = { id, from, person: false };
  if (id === "D5" || id === "D6") return { ...out, person: true, wait: "A person books the realtor for now" };
  if (p.next_call_at && ms(p.next_call_at) > now) return { ...out, wait: "Already has a call booked" };
  if (latest(theirs) > latest(ours)) return { ...out, person: true, wait: "They replied and need an answer from a person" };
  if (ours.some((t) => t.hand && now - t.at < DAY)) return { ...out, wait: "A person is working with them" };
  if (p.person_wanted && !ours.some((t) => t.hand && t.at > ms(p.person_wanted))) return { ...out, person: true, wait: "They asked for a person" };
  const calls = ours.filter((t) => t.ch === "call"), z = zones(p.state, p.zip)[0] || "America/New_York", today = local(now, z).day, callsToday = calls.filter((t) => local(t.at, z).day === today);
  const mayCall = () => p.can_call && open("call", p, now) && calls.filter((t) => now - t.at < 14 * DAY).length < 6 && !callsToday.some((t) => now - t.at < 3 * HOUR);
  // A time they asked for comes before the rhythm.
  if (p.callback_at && !calls.some((t) => t.at >= ms(p.callback_at) - 5 * 60000)) return ms(p.callback_at) > now ? { ...out, wait: "They picked a time for Daisy to call" } : mayCall() ? { ...out, ch: "call", callback: true } : { ...out, person: !p.can_call, wait: "Waiting for calling hours" };
  const seen = { call: 0, sms: 0, email: 0 }, firstDay = CALLS[id].pace === "new" && local(from, z).day === today; let later = 0, person = false;
  for (const [t, what] of PACE[CALLS[id].pace]) {
    const ch = channel(what); if (++seen[ch] <= sent(ch)) continue;
    const due = from + hours(t) * HOUR;
    if (due > now) { later ||= due; break; }
    if (ch === "call" && !p.can_call) { person = true; continue; }
    if (ch === "sms" && !p.can_text || ch === "email" && !p.can_email) continue;
    if (ch === "call" ? !mayCall() || callsToday.length >= (firstDay ? 2 : 1) : !open(ch, p, now) || now - latest(ours.filter((q) => q.ch === ch)) < 20 * HOUR) continue;
    if (t === "No answer" && p.can_call && !sent("call")) continue; // this text follows a call nobody answered
    return { ...out, ch, person };
  }
  return { ...out, person, wait: later ? "Next step is not due yet" : person ? "A person has to make this call" : "Waiting for the next open hour" , later: later || null };
}
export const AMOUNT = { FL: "$35,000", GA: "$12,500" }, STATE = { FL: "Florida", GA: "Georgia" };
// Saved wording from the Manager wins over the original.
export function words(id, edits = {}) {
  const c = CALLS[id], e = (k, v) => edits[`${id}.${k}`] ?? v;
  return { ...c, say: e("say", c.say), vm: e("vm", c.vm).replace(/\s+/g, " ").trim(), hear: c.hear.map(([k, v], i) => [k, e(String(i), v)]), txt: e("txt", c.txt || ""), mail: (c.mail || []).map((v, i) => e("mail" + i, v)) };
}
export const fill = (text, p, link = "") => String(text || "").replaceAll("{first_name}", p.first_name).replaceAll("{state_name}", STATE[p.state] || "your state").replaceAll("{amount}", AMOUNT[p.state] || "$35,000").replaceAll("{link}", link);
