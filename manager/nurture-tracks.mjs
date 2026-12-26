// PrepHub > Nurture tracks: every track in one place. Tap a track to see each step, tap a step to read the exact words.
// The words come from the same files and tables that send them, so this page can't drift from what people really get.
import { templates } from './nurture-templates.mjs?v=5';
import { smsSteps } from './prephub-sms-plan.mjs';
import { rows as PATHS } from './credit-journey-model.mjs';
import { DPA_READINESS_STAGES } from './dpa-readiness-templates.mjs';
import { EVENT, TOPICS, PROGRAMS } from './event-track.mjs?v=2';
const H = (t, c, ...k) => { const e = document.createElement(t); if (c) e.className = c; k.flat().forEach(x => x != null && e.append(x)); return e; };
const NAME = { email: 'Email', text: 'Text', call: 'Daisy calls', note: 'Note' };
const mail = (k, when, sent, extra = {}) => { const [subject, , body] = templates[k]; return { when, ch: 'email', subject, body, sent, ...extra }; };
const text = (k, when) => { const s = smsSteps.find(q => q[0] === k); return { when: when || s[2], ch: 'text', subject: 'Text', body: 'DPA Help Center: ' + s[3] + ' Reply STOP to opt out.', sent: new RegExp('^prephub_sms_' + k + '$') }; };
const call = (when, subject, body) => ({ when, ch: 'call', subject, body });
const section = (area, tool) => [
  mail('engaged', 'When this is their next step', new RegExp('engaged-start-' + tool)), text('step_7', 'Day 7 on the same step'),
  call('7 days with no activity', 'Daisy checks in', 'She asks what’s holding them up on ' + area + ' and helps them take the next step.'), text('step_14', 'Day 14 on the same step'),
  call('14 days with no activity', 'Daisy checks in again', 'A second try if they still haven’t moved on ' + area + '.'), text('step_30', 'Day 30 on the same step'), mail('completed', 'When they finish it', /autopilot_completed/)];
export const TRACKS = [
  { id: 'start', name: 'Getting started', who: 'New people, until they log in', people: x => !x.D && !x.lg, steps: () => [text('welcome'), mail('welcome', 'Right after signup', /autopilot_welcome$|intake_(welcome|lets_talk)/), call('Right after signup', 'Daisy’s welcome call', 'She welcomes them, tells them about PREPHUB and offers the link.'), text('missed'), text('login_2', 'Day 2, if they haven’t logged in'), mail('day-2', 'Day 2', /autopilot_day-2$/), call('Day 3', 'Daisy calls', 'Second try, at a different time of day.'), text('login_4', 'Day 4, if they haven’t logged in'), mail('day-5', 'Day 5', /autopilot_day-5$/), text('login_7', 'Day 7, if they haven’t logged in'), call('Day 10', 'Daisy calls', 'Third try.'), mail('day-14', 'Day 14', /autopilot_day-14$/), text('login_14', 'Day 14, last login reminder'), mail('day-21', 'Day 21', /autopilot_day-21$/), mail('day-30', 'Day 30', /autopilot_day-30$/), mail('monthly', 'Every month after that', /autopilot_month-email/)] },
  { id: 'credit', name: 'Credit', who: 'Credit is what they need to work on', people: x => x.C && !x.D, credit: true },
  { id: 'taxes', name: 'Taxes', who: 'Missing one or both tax returns', people: x => x.T && !x.D, thin: true, steps: () => section('taxes', 'taxes') },
  { id: 'income', name: 'Income', who: 'Income, debts and job history', people: x => (x.I || x.J) && !x.D, thin: true, steps: () => section('income and debts', '(dti|job)') },
  { id: 'ready', name: 'DPA ready', who: '100% ready, until they apply', people: x => x.D, steps: () => [text('dpa_start', 'When they reach 100%'), ...[['ready', 'When they reach 100%'], ['unwatched', '24 hours, workshop not watched'], ['watched', 'After they watch the workshop'], ['day2', 'Day 2 of an open application'], ['day5', 'Day 5 of an open application'], ['submitted', 'When they submit']].map(([k, when]) => ({ when, ch: 'email', subject: DPA_READINESS_STAGES[k].label, body: DPA_READINESS_STAGES[k].preheader + '\n\nThe full email is built for each person, with their own links.', sent: new RegExp('dpa_journey_' + { ready: 'ready', unwatched: 'workshop_unwatched_24h', watched: 'workshop_watched', day2: 'application_open_2d', day5: 'application_open_5d', submitted: 'application_submitted' }[k]) })), text('dpa_resume', 'Day 3 of an unfinished application')] },
  { id: 'event', name: 'PREPHUB Live', who: 'Everyone, every month, until they buy', people: () => true, event: true },
];
// Sample name, date and topic, so each message reads the way a person will see it.
const next = Object.keys(TOPICS).filter(d => Date.parse(d + 'T23:59:00-05:00') > Date.now()).sort(), long = d => d ? new Date(d + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }) : 'the last Tuesday of the month';
const SAMPLE = { first: 'Maria', first_name: 'Maria', date: long(next[0]), next: long(next[1]), topic: TOPICS[next[0]] || 'this month’s topic', join: '[their link]', programs: PROGRAMS.FL, prephub_link: '[their link]', application_link: '[their link]', score: '75', section: 'their next step' };
const fill = v => String(v || '').replace(/\{\{?([a-z_]+)\}?\}/g, (m, k) => SAMPLE[k] ?? m);
const month = Date.now() - 30 * 864e5;
export function nurture({ people, client, redraw }) {
  let open = null, credit = null, asked = false, ev = null, evAt = 0;
  const L = () => people().filter(x => !x.arc), sent = s => s.sent ? L().concat(people().filter(x => x.arc)).reduce((n, x) => n + x.m.filter(q => q.out && +q.t > month && s.sent.test(q.key)).length, 0) : null;
  const load = async () => { asked = true; const { data, error } = await client.from('prephub_credit_journey_templates').select('*').order('position'); credit = error ? [] : data; redraw(); };
  const loadEvent = async () => { evAt = Date.now(); const { data, error } = await client.rpc('manager_event_track'); if (!error) { ev = data; redraw(); } };
  // The words after any edit saved here.
  const said = s => ({ ...s, subject: ev?.edits?.[s.id]?.subject || s.subject, body: ev?.edits?.[s.id]?.body || s.body, edited: !!ev?.edits?.[s.id] });
  const editor = (s, words) => {
    const box = H('form', 'nt-e'), sub = s.ch === 'email' ? H('input') : null, body = H('textarea'), msg = H('p', 'nt-s'), save = H('button', '', 'Save'), stop = H('button', 'n', 'Cancel'), orig = s.edited ? H('button', 'n', 'Use the original') : null;
    if (sub) { sub.value = s.subject; sub.maxLength = 150; sub.setAttribute('aria-label', 'Subject'); } body.value = s.body; body.rows = s.ch === 'text' ? 5 : 12; body.maxLength = 2500; body.setAttribute('aria-label', 'Message'); msg.setAttribute('role', 'status');
    msg.textContent = 'Leave {first}, {date} and {topic} as they are. They fill in for each person.';
    const send = async b => { [save, orig].forEach(q => { if (q) q.disabled = true; }); const { error } = await client.rpc('manager_event_track_edit', { p_step: s.id, p_subject: sub?.value || null, p_body: b }); if (error) { msg.textContent = error.message; [save, orig].forEach(q => { if (q) q.disabled = false; }); } else { shut(); await loadEvent(); } };
    const shut = () => { box.remove(); words.hidden = false; };
    stop.type = 'button'; stop.onclick = shut; if (orig) { orig.type = 'button'; orig.onclick = () => send(null); } box.onsubmit = e => { e.preventDefault(); void send(body.value); };
    box.append(...[sub, body, msg, H('div', 'nt-b2', save, stop, orig)].filter(Boolean)); words.hidden = true; words.after(box); body.focus();
  };
  const creditSteps = () => (credit || []).filter(q => q.channel !== 'note').map(q => ({ path: q.row_code, when: q.day_label === 'Any day' ? q.label : q.day_label.replace('Day 0 +3h', '3 hours after').replace('Later/Monthly', 'Every month'), title: q.label, ch: q.channel, subject: q.subject || (q.channel === 'call' ? 'Daisy calls' : 'Text'), body: q.body, sent: q.day_label && q.row_code ? new RegExp('prephub_credit_' + q.id + '$', 'i') : null }));
  const stepsOf = t => t.credit ? creditSteps() : t.event ? EVENT.filter(s => !s.once) : t.steps();
  const count = (s, ch) => s.filter(q => q.ch === ch).length;
  const shown = new Set();
  const node = raw => {
    const event = 'side' in raw, s = event ? said(raw) : raw, n = event ? (ev ? ev.sent[s.id] || 0 : null) : sent(s), id = (open || '') + (s.id || s.when + s.subject), b = H('button', 'nt-t'), words = H('div', 'nt-w', fill(s.body)), box = H('div', 'nt-n', b, words);
    b.type = 'button'; const show = on => { words.hidden = !on; b.setAttribute('aria-expanded', on); shown[on ? 'add' : 'delete'](id); }; show(shown.has(id));
    if (s.buttons) words.append(H('div', 'nt-b', s.buttons.map(([t]) => H('span', '', t))));
    if (event && s.ch !== 'call') { const e = H('button', 'nt-x', 'Edit the words'); e.type = 'button'; e.onclick = () => editor(s, words); words.append(e); }
    b.append(H('span', 'nt-c', NAME[s.ch] + (s.about ? ' · ' + s.about : '')), H('strong', '', s.ch === 'text' && s.about ? s.about : s.ch === 'text' ? (s.title || 'Text message') : fill(s.subject)), H('em', '', (n == null ? 'Tap to read' : n ? n + (s.ch === 'call' ? ' called' : ' sent') + ' in the last 30 days' : 'None ' + (s.ch === 'call' ? 'called' : 'sent') + ' in the last 30 days') + (s.edited ? ' · edited' : '')));
    b.onclick = () => show(words.hidden && !box.querySelector('.nt-e'));
    return box;
  };
  const arrow = () => H('div', 'nt-a', '↓');
  const flow = (steps, live) => { const out = []; let last = null; steps.forEach(s => { if (s.when !== last) { if (last !== null) out.push(arrow()); out.push(H('div', 'nt-d', s.when)); last = s.when; } out.push(node(s)); }); return H('div', 'nt-one', out); };
  const eventFlow = () => {
    const STEPS = EVENT.filter(s => !s.once || s.once === ev?.event), days = [...new Set(STEPS.filter(s => !s.once).map(s => s.when))], once = STEPS.filter(s => s.once), out = once.length ? [H('div', 'nt-d', once[0].when), H('div', 'nt-one', once.map(s => node(s))), arrow()] : []; let split = false;
    days.forEach((d, i) => {
      const S = STEPS.filter(s => s.when === d), lane = k => H('div', '', S.filter(s => s.side === k).length ? S.filter(s => s.side === k).map(s => node(s)) : H('p', 'nt-q', 'Nothing here'));
      if (i) out.push(arrow());
      if (!split && S[0].side !== 'all') { split = true; out.push(H('div', 'nt-g nt-h', H('b', '', 'Not signed up yet'), H('b', '', 'Signed up'))); }
      out.push(H('div', 'nt-d', d), S[0].side === 'all' ? H('div', 'nt-one', node(S[0])) : H('div', 'nt-g', lane('out'), lane('in')));
    });
    return H('div', '', H('p', 'nt-s', 'When someone signs up, they move to the right side.'), out, arrow(), H('div', 'nt-k', H('strong', '', 'PREPHUB Live · 7 PM Eastern'), H('span', '', 'Wins, motivation, teaching, questions')), arrow(), H('div', 'nt-k nt-l', H('strong', '', 'Back to the top next month'), H('span', '', 'They stay on this track until they buy. Then we invite them back to tell their story.')));
  };
  // Who is coming, and the wins to read out loud.
  const board = () => {
    if (!ev) return [];
    const row = (...k) => H('div', 'nt-r', ...k), ph = p => { const d = String(p || '').replace(/\D/g, '').slice(-10), a = H('a', '', d.length === 10 ? '(' + d.slice(0, 3) + ') ' + d.slice(3, 6) + '-' + d.slice(6) : 'No phone'); if (d.length === 10) a.href = 'tel:+1' + d; return a; };
    const list = (id, name, note, rows, empty) => { const d = H('details', 'card nt-p', H('summary', '', H('strong', '', name + ' '), H('span', '', note)), rows.length ? H('div', 'nt-rows', rows) : H('p', 'nt-s', empty)); d.open = shown.has(id); d.ontoggle = () => shown[d.open ? 'add' : 'delete'](id); return d; };
    const ok = ev.wins.filter(w => w.ok), quiet = ev.wins.filter(w => !w.ok);
    return [list('signed', 'Signed up for ' + long(ev.event), ev.signed.length + (ev.signed.length === 1 ? ' person' : ' people'), ev.signed.map(p => row(H('strong', '', p.n), ph(p.ph), H('span', '', p.q ? 'Asks: ' + p.q : 'No question yet'))), 'Nobody yet.'),
      list('wins', 'Wins to read out loud', ok.length + ' okay to share', [...ok.map(w => row(H('strong', '', w.n), H('span', '', w.w))), ...quiet.map(w => row(H('strong', '', 'Keep private'), H('span', '', w.w)))], 'None yet. They come from the Share my win page and from Daisy’s calls.')];
  };
  const card = t => {
    const s = stepsOf(t), b = H('button', 'nt-card'), n = L().filter(t.people).length; b.type = 'button';
    b.append(H('h3', '', t.name), H('p', '', t.who), H('div', 'nt-m', [['email', 'emails'], ['text', 'texts'], ['call', 'calls']].map(([c, w]) => H('span', '', H('b', '', t.credit && !credit ? '–' : count(s, c)), w))), H('div', 'nt-f', H('span', '', n + (n === 1 ? ' person' : ' people') + ' on it now'), t.event ? H('i', 'nt-new', ev ? ev.signed.length + ' signed up' : '') : t.thin ? H('i', '', 'Only a few steps') : null));
    b.onclick = () => { open = t.id; redraw(); scrollTo(0, 0); }; return b;
  };
  return { close: () => { open = null; }, page() {
    if (!asked) void load();
    if (Date.now() - evAt > 60000) void loadEvent();
    const t = TRACKS.find(q => q.id === open);
    if (!t) return [H('div', 'card nt-top', H('h2', 'cv-wm', 'NURTURE ', H('span', '', 'TRACKS')), H('p', 'nt-s', 'Tap a track to see every step. Tap a step to read the words.')), H('div', 'nt-cards', TRACKS.map(card))];
    const back = H('button', 'nt-back', '‹ All tracks'); back.type = 'button'; back.onclick = () => { open = null; redraw(); scrollTo(0, 0); };
    const head = H('div', 'card nt-top', back, H('h2', 'cv-wm', t.name), H('p', 'nt-s', t.who + ' · ' + L().filter(t.people).length + ' on it now'));
    if (t.event) return [head, ...board(), eventFlow()];
    if (!t.credit) return [head, flow(t.steps(), true)];
    if (!credit) return [head, H('p', 'nt-s', 'Loading…')];
    const all = creditSteps();
    return [head, ...Object.entries(PATHS).map(([k, name]) => { const s = all.filter(q => q.path === k); if (!s.length) return null; const d = H('details', 'card nt-p', H('summary', '', H('strong', '', name), H('span', '', s.length + (s.length === 1 ? ' step' : ' steps'))), flow(s, true)); return d; }).filter(Boolean)];
  } };
}
