// Lead to closing, step by step. Each step shows what goes out when they are engaged, when they are not, and when they are on hold.
// The words come from the same file that sends them, with a sample client filled in. The timing matches home_ladder() in the database.
import { CALLS, HOLDS, ROAD, STAFF, trackLetter, trackText } from './home-track.mjs?v=4';
import { shownNo } from './road.mjs?v=6';
import { SPECIALIST_TEXT } from './specialist-signature.mjs';
const H = (t, c, ...k) => { const e = document.createElement(t); if (c) e.className = c; k.flat().forEach(x => x != null && x !== '' && e.append(x)); return e; };
const X = { first: 'Maria', last: 'Lopez', phone: '3055550100', city: 'Miami', price: 400000, realtor: 'Ana Diaz', in_house: false, papers: [['Photo ID', 1], ['Pay stubs', 0], ['W-2s', 0], ['Bank statements', 0]].map(([label, done]) => ({ label, done: !!done })), book: '[their booking page]', docs: '[their documents]', meet: '[pick a time with the realtor]', home: '[their home purchase page]', app: '[their application]', called: '[tap when called]' };
const D = { due: '2027-01-12', at: '2027-01-28T15:00:00Z', day: '2027-01-28', needs: 'your newest bank statement', said: 'Saturday at 11 AM' };
const NAME = { call: 'Daisy calls', text: 'Text', email: 'Email' };
const item = (k, ch, when, about = '', d = {}) => { const data = { ...D, ...d }, sent = new RegExp('^home_' + k + '$');
  if (ch === 'call') return { k, ch, when, about, body: '“' + CALLS[k](X, data).say + '”' };
  if (ch === 'text') return { k, ch, when, about, body: trackText(k, X, data).body, sent };
  const w = trackLetter(k, X, data); return { k, ch, when, about, subject: w.subject, body: [w.greeting, ...w.paragraphs, SPECIALIST_TEXT].join('\n\n'), buttons: w.buttons.map(b => b[0]), sent }; };
const team = (who, k, when, d = {}) => ({ k, ch: 'text', when, about: who === 'owner' ? 'To you' : 'To the realtor', body: STAFF[who][k](X, { ...D, ...d }) });
const note = say => ({ say });
const again = n => item('again', 'text', '48 hours, any time after the first 3 days', '', { step: n }), monthly = item('checkin', 'text', 'Once a month after that');
const ME = [5, 8, 11, 13, 15]; // on these, the check back goes to the team
// [what they pick up at, engaged, not engaged, more]
const PLAN = (n, ready) => { const r = (...i) => i.map(q => ready[q]).filter(Boolean); return [null,
  ['Never opened the application, or missed Daisy’s call', r(0, 1, 6), [...r(7, 9, 11, 13, 14, 16), again(1), ...r(19, 20, 21, 29, 30)], [['If savings or price is the problem', r(2, 3, 4, 5)]]],
  ['The exact page they stopped on', r(17, 18, 31), [...r(8, 10, 12, 15), again(2), ...r(22, 23, 24, 25, 26, 27, 28)]],
  ['No call booked, or they missed it', [note('They book: the confirmation and reminders come from your booking page.')], [item('book2', 'text', 'The next day'), item('book3', 'call', 'The next day · 6 PM'), item('book5', 'email', 'Day 4'), monthly]],
  ['The papers still missing, by name', [item('papers1', 'text', 'Right after your call', 'Papers missing'), item('papersin', 'text', 'When every paper is in')], [item('papers2', 'text', '24 hours'), item('papers4', 'call', '48 hours'), item('papers6', 'text', 'Day 4'), monthly]],
  ['Sent to the lender, no answer yet', [item('approved', 'email', 'You push Send congratulations', 'The letter is attached'), item('approved', 'text', 'You push Send congratulations'), item('approvedcall', 'call', '10 minutes later')], [team('owner', 'stucklender', '48 hours')]],
  ['Approved, but hasn’t talked with the realtor', [item('meetday', 'text', 'The morning they meet')], [item('meet2', 'text', '24 hours'), item('meet3', 'call', '48 hours'), item('meet4', 'text', 'Day 4'), monthly], [['To your team', [team('realtor', 'approved', 'You push Send congratulations'), team('realtor', 'called1', '1 hour, no call yet'), team('realtor', 'time', 'They give Daisy a day and time'), team('owner', 'calledeod', '6 PM, still no call')]]]],
  ['No showing booked since the last one', [item('homes', 'text', 'The evening after showings')], [item('quiet', 'text', '48 hours'), item('homecall', 'call', 'Day 4'), item('quiet', 'text', 'Every 7 days, two more times'), monthly], [['To your team', [team('owner', 'expires', '30 days before the letter runs out', { day: '2027-03-28' })]]]],
  ['Offer is in, waiting on the signed contract', [item('contract', 'text', 'The contract is signed'), item('contractcall', 'call', 'Same day')], [team('owner', 'stuckcontract', '48 hours')]],
  ['Deposit not received', [item('deposit', 'text', '30 minutes after the contract'), item('depositin', 'text', 'The deposit is in')], [item('deposit2', 'text', '24 hours'), item('depositcall', 'call', 'The day before it’s due')]],
  ['No inspector booked', [item('report', 'text', 'The report is in')], [item('inspect', 'text', '24 hours'), item('inspectcall', 'call', '48 hours')], [['To your team', [team('realtor', 'decide', '2 days before the deadline'), team('owner', 'decide', '2 days before the deadline')]]]],
  ['Title is waiting on them', [item('title', 'text', 'The contract goes to title')], [item('title2', 'text', '24 hours'), team('owner', 'stucktitle', '48 hours')]],
  ['No policy yet', [item('insured', 'text', 'The policy is in')], [item('inspect', 'text', '24 hours', 'Same text as the inspection'), item('insure2', 'text', '48 hours'), item('insurecall', 'call', 'Day 4')]],
  ['Ordered, no results yet', [item('ordered', 'text', 'Appraisal ordered'), item('good', 'text', 'Appraisal came in good')], [team('owner', 'stuckappraisal', '5 days')]],
  ['The one thing the lender asked for', [item('review', 'text', 'Every 5 quiet days in review'), item('need', 'text', 'The lender needs something')], [item('needcall', 'call', '24 hours'), team('owner', 'stuckneed', '48 hours')]],
  ['Closing Disclosure not signed', [item('clear', 'text', 'Clear to close'), item('disclosure', 'email', 'Closing Disclosure is ready'), item('wire', 'text', '2 days before closing'), item('lastcall', 'call', 'The day before · 6 PM')], [item('sign2', 'text', '24 hours'), team('owner', 'stucksign', 'About 30 hours')]],
  ['Done', [item('closed', 'text', 'The day they close'), item('week1', 'email', 'Day 7'), item('month1', 'text', 'Day 30'), item('homestead', 'email', 'The January after they close')], [note('Nothing to chase. They made it home.')]]][n]; };
const held = n => { const h = HOLDS[n]; if (!h) return [note('Nothing to hold.')]; const why = Object.keys(h.why); return [{ chips: why }, ME.includes(n) ? team('owner', 'back', '11 AM on the date you set', { step: n, reason: why[0] }) : item('back', 'text', '11 AM on the date you set', '', { step: n, reason: why[0] })]; };
export const planOf = (n, ready) => { const [at, yes, no, more = []] = PLAN(n, ready); return { at, yes, no, more, hold: held(n) }; };
export const countOf = p => { const all = [...p.yes, ...p.no, ...p.hold, ...p.more.flatMap(m => m[1])]; return ['call', 'text', 'email'].map(ch => all.filter(q => q.ch === ch).length); };

const card = ({ sent = () => null, clean = t => t } = {}) => q => { if (q.say) return H('p', 'sp-s', q.say); if (q.chips) return H('div', 'sp-w', q.chips.map(t => H('span', '', t)));
    const b = H('button', 'sp-m'), c = q.sent ? sent(q) : null, words = H('div', 'sp-t', (q.ch === 'email' ? clean(q.subject) + '\n\n' : '') + clean(q.body) + (q.buttons?.length ? '\n\nButton: ' + q.buttons.flat().join(', ') : '')); b.type = 'button'; words.hidden = true; b.setAttribute('aria-expanded', 'false');
    b.append(...[H('em', '', NAME[q.ch]), H('small', '', [q.about, q.when].filter(Boolean).join(' · ')), c ? H('small', '', c + ' sent in the last 30 days') : null, words].filter(Boolean)); b.onclick = () => { words.hidden = !words.hidden; b.setAttribute('aria-expanded', !words.hidden); }; return b; };
// Everything that goes out on one track, by call, text or email. Used under the map.
export const trackPlan = (steps, ready, lane, ch, opts = {}) => { const msg = card(opts), seen = new Set(), say = { call: 'calls', text: 'texts', email: 'emails' }[ch];
  const list = steps.flatMap(n => planOf(n, ready)[lane].filter(q => q.ch === ch && !seen.has(q.when + q.body) && seen.add(q.when + q.body)));
  return H('div', 'sp-b', H('h5', '', 'What goes out: ' + say), ...(list.length ? list.map(msg) : [H('p', 'sp-s', 'No ' + say + ' on this track.')])); };

export function stepBody(n, ready, { sent = () => null, clean = t => t } = {}) {
  const p = planOf(n, ready), box = H('div', 'sp-b'), late = ME.includes(n) && ![11, 15].includes(n) ? 'Not moving' : 'Not engaged';
  const msg = card({ sent, clean });
  const lanes = [['yes', 'Engaged', p.yes], ['no', late, p.no], ['hold', 'On hold', p.hold]], tabs = H('div', 'sp-tabs'), grid = H('div', 'sp-g'); box.dataset.lane = 'yes';
  lanes.forEach(([k, t, list]) => { const b = H('button', 'sp-h ' + k, t); b.type = 'button'; b.setAttribute('aria-pressed', k === 'yes'); b.onclick = () => { box.dataset.lane = k; [...tabs.children].forEach(z => z.setAttribute('aria-pressed', z === b)); }; tabs.append(b); grid.append(H('div', 'sp-l ' + k, H('div', 'sp-h ' + k, t), list.map(msg))); });
  box.append(H('p', 'sp-a', H('b', '', 'Picks up at: '), p.at), tabs, grid, ...p.more.flatMap(([t, l]) => [H('h5', '', t), H('div', 'sp-x', l.map(msg))])); return box;
}
export const RULE = () => H('div', 'sp-r', ...[['They land on a step', 'Any movement restarts the clock: finishing something, opening their page, adding a paper, writing or talking with us, booking.', ''], ['Engaged', 'They get the messages for that step, then the next step.', 'yes'], ['Not engaged', '24 hours with no movement and no reason. Text, then Daisy, then “Waiting on something?”. After 7 days they are marked Needs you.', 'no'], ['On hold', 'A reason and a date. Follow-ups pause until 11 AM that day. Deadlines never pause.', 'hold']].map(([h, t, c]) => H('div', 'sp-rb ' + c, H('b', '', h), H('span', '', t))));
// The whole road, closed. Opening one step closes the last.
export function stepsCard(ready, { people = () => [], ...opts } = {}) {
  const box = H('div', 'card sp', H('h3', '', 'Lead to closing'), RULE()), at = people();
  ROAD.map((r, n) => [r, n]).filter(q => q[0]).sort((a, b) => shownNo(a[1]) - shownNo(b[1])).forEach(([r, n]) => { const c = countOf(planOf(n, ready)), here = at.filter(q => q.step === n), b = H('button', 'sp-row'), body = H('div'), wrap = H('div', 'sp-step', b, body); b.type = 'button'; b.setAttribute('aria-expanded', 'false');
    b.append(H('span', 'sp-n', String(shownNo(n))), H('span', 'sp-nm', H('strong', '', r[0]), H('span', '', 'On ' + (r[1] === 'you' ? 'you' : r[1] === 'title' ? 'title' : 'the ' + r[1]) + (here.length ? ' · ' + here.length + ' here now' : ''))), H('span', 'sp-c', ['call', 'text', 'email'].map((t, i) => H('span', c[i] ? '' : 'z', H('b', '', String(c[i])), ' ' + t + (c[i] === 1 ? '' : 's')))), H('span', 'sp-v', '⌄'));
    b.onclick = () => { const on = !wrap.classList.contains('open'); box.querySelectorAll('.sp-step.open').forEach(z => { z.classList.remove('open'); z.lastChild.replaceChildren(); z.firstChild.setAttribute('aria-expanded', 'false'); }); if (on) { wrap.classList.add('open'); b.setAttribute('aria-expanded', 'true'); body.append(stepBody(n, ready, opts)); wrap.scrollIntoView({ block: 'nearest' }); } }; box.append(wrap); });
  return box;
}
