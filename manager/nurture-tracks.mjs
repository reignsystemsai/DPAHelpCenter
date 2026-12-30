// PrepHub > Nurture tracks: every track in one place. Tap a track to see each step, tap a step to read the exact words.
// The words come from the same files and tables that send them, so this page can't drift from what people really get.
import { templates, taxHelpButton, startButton, creditCall, offersCreditCall, strongCall } from './nurture-templates.mjs?v=16';
import { firstText } from './first-text.mjs?v=2';
import { renderWelcomeV2 } from './dpa-welcome-v2.mjs?v=3';
import { helpText, partnerText } from './tax-help-words.mjs?v=2';
import { spaceText } from './text-spacing.mjs?v=1';
import { smsSteps, taxSmsSteps, incomeSmsSteps } from './prephub-sms-plan.mjs?v=6';
import { rows as PATHS } from './credit-journey-model.mjs?v=2';
import { stopAt } from './application-stops.mjs';
import { CALLS, trackLetter, trackText } from './home-track.mjs?v=1';
import { READY_LETTERS, FIRST_DAYS, firstDaysText, MATCH_LETTERS, letterWords, loanMatch, priceHigh, renderCompactDpaReadinessSms } from './dpa-readiness-templates.mjs?v=17';
import { SPECIALIST_TEXT } from './specialist-signature.mjs';
import { EVENT, TOPICS, PROGRAMS, BOOK } from './event-track.mjs?v=7';
const H = (t, c, ...k) => { const e = document.createElement(t); if (c) e.className = c; k.flat().forEach(x => x != null && e.append(x)); return e; };
const NAME = { email: 'Email', text: 'Text', call: 'Daisy calls', note: 'Note' };
const mail = (k, when, sent, extra = {}) => { const [subject, , body] = templates[k]; return { when, ch: 'email', subject, body, sent, ...extra }; };
const text = (k, when) => { const s = [...smsSteps, ...taxSmsSteps, ...incomeSmsSteps].find(q => q[0] === k); return { when: when || s[2], ch: 'text', subject: 'Text', body: 'DPA Help Center: ' + s[3] + ' Reply STOP to opt out.', sent: new RegExp('^prephub_sms_' + k.replace(/^(?:tax|income|job)_/, '') + '$') }; };
const call = (when, subject, body) => ({ when, ch: 'call', subject, body });
const section = (area, tool, tx = tool === 'taxes' ? 'tax_' : '') => [
  mail('engaged', 'When this is their next step', new RegExp('engaged-start-' + tool)), text(tx + 'step_7', '7 quiet days'),
  call('7 quiet days', 'Daisy checks in', 'She asks what’s holding them back on ' + area + ' and helps them take the next step.'), text(tx + 'step_14', '14 quiet days'),
  call('14 quiet days', 'Daisy checks in again', 'A second try if they still haven’t moved on ' + area + '.'), text(tx + 'step_30', '30 quiet days'), mail('completed', 'When they finish it', /autopilot_completed/)];
// Income and Taxes run two versions of days 3, 10 and 21. Each person gets the one that fits them.
const buttons = (key, main) => [[main], ...(taxHelpButton(key) ? [[taxHelpButton(key)]] : [])];
const helped = (area, tool, id, two, button) => { const [start, t7, c7, t14, c14, t30, done] = section(area, tool), pair = d => two.map(([k, who, b]) => mail(id + '-' + k + '-' + d, d + ' quiet days', new RegExp(id + '-' + k + '-' + d + '$'), { about: who, buttons: buttons(id + '-' + k + '-' + d, b || button) }));
  return [start, ...pair(3), t7, c7, ...pair(10), t14, c14, ...pair(21), t30, mail(id + '-month', 'Every month they stay quiet', new RegExp(id + '-month-'), { buttons: buttons(id + '-month', button) }), done]; };
const income = () => { const DTI = 'If it’s their income and debts', JOB = 'If it’s their work history', list = helped('income and debts', '(dti|job)', 'income', [['dti', DTI], ['job', JOB, 'Open my work history']], 'Open my calculator');
  return list.flatMap((s, i) => { if (i === 0) return [['dti', DTI, 'Open my calculator'], ['job', JOB, 'Open my work history']].map(([k, about, b]) => mail('income-' + k + '-start', 'When this is their next step', new RegExp('engaged-.+-' + k + '-'), { about, buttons: [['Watch the video'], [b]] }));
    const d = s.ch === 'text' && /^\d+/.exec(s.when)?.[0]; return d ? [['income', DTI], ['job', JOB]].map(([k, about]) => ({ ...text(k + '_step_' + d, s.when), about })) : [s]; }); };
const taxes = () => [...helped('taxes', 'taxes', 'taxes', [['copy', 'If they filed and need their copy'], ['file', 'If they haven’t filed both years']], 'Open my tax page'), mail('taxes-season', 'Once a year, in late January', /taxes-season-/, { buttons: buttons('taxes-season', 'Open my tax page') }), { when: 'The moment they tap Help me file my taxes', ch: 'text', subject: 'Text', about: 'To the client', body: helpText({ first: '{first_name}' }) }, { when: 'The moment they tap Help me file my taxes', ch: 'text', subject: 'Text', about: 'To your tax professional', body: partnerText({ name: 'Maria Lopez', phone: '3055550100' }) }];
// Getting started: the welcome text and email shown here are the ones that really go out at signup.
const welcomeEmail = () => renderWelcomeV2({ firstName: 'Maria', score: 75, state: 'FL', nextStep: 'credit', bookUrl: 'https://www.dpahelpcenter.com/', unsubscribeUrl: 'https://www.dpahelpcenter.com/' }).text.split('\n\n').filter(l => !/^Unsubscribe/.test(l)).map(l => l.replace(/: https:\S+$/, ' [their booking page]')).join('\n\n');
const first = (k, when) => mail(k, when, new RegExp('autopilot_' + k + '$'), { ...(offersCreditCall(k, 'credit') ? { body: templates[k][2] + '\n\nIf credit is their next step, it also says:\n' + creditCall[0] } : {}), buttons: [...(k === 'day-5' ? [['Watch the video']] : []), startButton(k, 'credit'), ...(offersCreditCall(k, 'credit') ? [[creditCall[1]]] : [])] });
// People the website matched to a loan get one of these in place of the general welcome email.
const MATCHED = { fha: [300000, '5000-10000', 'fha'], fhasave: [450000, '5000-10000', 'fha'], bank: [300000, '30000-50000', 'bank'] };
const HIGH = priceHigh({ home_price: 700000, household_income: 65000 });
const matched = () => Object.entries(MATCH_LETTERS).filter(([k]) => k !== 'price').map(([k, l]) => { const [home_price, savings_range, track] = MATCHED[k], w = letterWords(k, { firstName: 'Maria', loan: loanMatch({ home_price, savings_range, program_match: { track } }) });
  return { when: 'Right after signup', ch: 'email', subject: w.subject, about: l.label + ', in place of the welcome email', body: [w.greeting, ...w.paragraphs, SPECIALIST_TEXT].join('\n\n'), buttons: w.buttons.map(b => [b]) }; });
const starting = () => [{ when: 'Right after signup', ch: 'text', subject: 'Text', body: firstText('Maria', 75, 'FL', '[their booking page]'), sent: /^prephub_sms_welcome$/ },
  { when: 'Right after signup', ch: 'email', subject: 'Maria, your match plan is ready', body: welcomeEmail(), sent: /intake_(welcome|lets_talk)$/, buttons: [['Book your call']] }, ...matched(),
  call('Right after signup', 'Daisy’s welcome call', 'She welcomes them, tells them about PREPHUB and offers the link.'), text('missed'), text('login_2', 'Day 2, if they haven’t logged in'), first('day-2', 'Day 2'),
  call('Day 3', 'Daisy calls', 'Second try, at a different time of day.'), text('login_4', 'Day 4, if they haven’t logged in'), first('day-5', 'Day 5'), text('login_7', 'Day 7, if they haven’t logged in'),
  call('Day 10', 'Daisy calls', 'Third try.'), first('day-14', 'Day 14'), text('login_14', 'Day 14, last login reminder'), first('day-21', 'Day 21'), first('day-30', 'Day 30'), mail('monthly', 'Every month after that', /autopilot_month-email/)];
// DPA ready: letters from the company. The words are the ones that send. Two paths, by what they do with the application.
const JOURNEY = { ready: 'ready', nosave: 'with_no_savings', unwatched: 'workshop_unwatched_24h', watched: 'workshop_watched', start4: 'application_start_4d', start10: 'application_start_10d', start21: 'application_start_21d', day2: 'application_open_2d', day5: 'application_open_5d', day10: 'application_open_10d', day21: 'application_open_21d', month: 'check_in_', submitted: 'application_submitted' };
const pricey = () => { const l = MATCH_LETTERS.price, w = letterWords('price', { firstName: 'Maria', high: HIGH }), when = l.label + ' · ' + l.when;
  return [{ when, ch: 'email', subject: w.subject, body: [w.greeting, ...w.paragraphs, SPECIALIST_TEXT].join('\n\n'), buttons: w.buttons.map(b => [b]) }, { when, ch: 'text', subject: 'Text', body: renderCompactDpaReadinessSms('price', { firstName: 'Maria', high: HIGH }), one: true }]; };
// The first 3 days, in order, as if they stopped at Employment and income. The tip changes with the page they stopped on.
const NEW = 'Not started', OPEN = 'Started, not finished', STOP = { ...stopAt(4), n: 4 };
const day = (k, when, about, ch, key) => { if (ch === 'text') return { when, ch, about, subject: 'Text', body: firstDaysText(k, { firstName: 'Maria', stop: STOP, applicationUrl: '[their application link]', bookUrl: '[their booking page]', booked: 'Friday, January 8 at 3:00 PM Eastern' }), sent: new RegExp('^first_days_' + key + '$'), one: true };
  const w = letterWords(k, { firstName: 'Maria', stop: STOP }); return { when, ch, about, subject: w.subject, body: [w.greeting, ...w.paragraphs, SPECIALIST_TEXT].join('\n\n'), sent: new RegExp('^first_days_' + key + '$'), one: true, buttons: w.buttons.map(b => [b]) }; };
const firstDays = () => [call('Day 1 · about 2 minutes after signup', 'Daisy’s welcome call', 'She says where their application is and what comes next. If they are already in it, she gives them 10 quiet minutes first.'),
  day('missed', 'Day 1 · right after a missed call', NEW, 'text', 'missed'), day('missedopen', 'Day 1 · right after a missed call', OPEN, 'text', 'missed'),
  day('d2new', 'Day 2 · 11 AM', NEW, 'text', 'day2'), day('d2open', 'Day 2 · 11 AM', OPEN, 'text', 'day2'), day('d2new', 'Day 2 · 11 AM', NEW + ', didn’t agree to texts', 'email', 'day2'), day('d2open', 'Day 2 · 11 AM', OPEN + ', didn’t agree to texts', 'email', 'day2'),
  call('Day 2 · 6 PM', 'Daisy’s second try', 'Only if they never picked up and never wrote back.'), day('d3new', 'Day 3 · 10 AM', NEW, 'email', 'day3'), day('d3open', 'Day 3 · 10 AM', OPEN, 'email', 'day3'),
  day('back', 'Any day · they miss the call back they picked', null, 'text', 'back'), day('done', 'Any day · right after they finish', 'Everything else stops', 'text', 'done'), day('donebooked', 'Any day · right after they finish', 'Already have a call booked', 'text', 'done')];
const OLD = ['unwatched', 'watched', 'start4']; // replaced by the first 3 days
const letters = () => Object.entries(READY_LETTERS).filter(([k]) => !OLD.includes(k)).flatMap(([k, l]) => { const w = letterWords(k, { firstName: 'Maria', state: 'FL', short: k === 'nosave' ? { said: '$0', price: 300000, hold: true } : null }), sent = new RegExp((k === 'ready' ? 'intake_dpa_welcome$|' : '') + 'dpa_journey_' + JOURNEY[k]), when = l.label + ' · ' + l.when;
  return [{ when, ch: 'email', subject: w.subject, body: [w.greeting, ...w.paragraphs, SPECIALIST_TEXT].join('\n\n'), sent, one: true, buttons: w.buttons.map(b => [b]) },
    ...(l.text ? [{ when: ['ready', 'nosave', 'submitted'].includes(k) ? when : l.label + ' · a day after that email', ch: 'text', subject: 'Text', body: renderCompactDpaReadinessSms(k, { firstName: 'Maria', bookUrl: '[their booking page]', savingsUrl: '[Savings & Fees]', applicationUrl: '[their application link]' }), sent, one: true }] : [])]; });
// From a finished application to the keys. A sample file fills in the names and dates.
const HOMEFILE = { first: 'Maria', last: 'Lopez', phone: '3055550100', realtor: 'Ana Diaz', in_house: false, papers: [['Photo ID', 1], ['Pay stubs', 0], ['W-2s', 0], ['Bank statements', 0]].map(([label, done]) => ({ label, done: !!done })), book: '[their booking page]', docs: '[their documents]', meet: '[pick a time with the realtor]', home: '[their home purchase page]' };
const HOMEDATA = { due: '2027-01-12', at: '2027-01-28T15:00:00Z', day: '2027-01-28', needs: 'your newest bank statement' };
const homeRoad = () => [['book2', 'text', 'Day 2 after they apply · 11 AM', 'No call booked'], ['book3', 'call', 'Day 3 · 6 PM', 'No call booked'], ['book5', 'email', 'Day 5 · 10 AM', 'No call booked'], ['papers1', 'text', 'Right after your call', 'Papers missing'], ['papers2', 'text', 'Day 2 · 11 AM', 'Papers still missing'], ['papers4', 'call', 'Day 4 · 6 PM', 'Papers still missing'], ['papersin', 'text', 'When every paper is in'],
  ['approved', 'email', 'You push Send congratulations', 'The letter is attached'], ['approved', 'text', 'You push Send congratulations'], ['approvedcall', 'call', '10 minutes later'], ['meet2', 'text', 'Day 2 · 11 AM', 'Hasn’t talked with the realtor'], ['meet3', 'call', 'Day 3 · 6 PM', 'Hasn’t talked with the realtor'], ['meetday', 'text', 'The morning they meet'], ['homes', 'text', 'The evening after showings'], ['quiet', 'text', '7 days with no showing'],
  ['contract', 'text', 'Offer accepted'], ['deposit', 'text', '30 minutes later'], ['contractcall', 'call', 'Same day'], ['depositcall', 'call', 'The day before it’s due', 'No deposit yet'], ['depositin', 'text', 'The deposit is in'], ['inspect', 'text', 'The day after the offer'], ['inspectcall', 'call', 'Day 3 · 6 PM', 'No inspector yet'], ['report', 'text', 'The report is in'], ['ordered', 'text', 'Appraisal ordered'], ['good', 'text', 'Appraisal came in good'], ['need', 'text', 'The lender needs something'], ['needcall', 'call', 'The next day · 6 PM', 'Still missing'], ['review', 'text', 'Every 5 quiet days in final review'],
  ['clear', 'text', 'Clear to close'], ['disclosure', 'email', 'Closing Disclosure is ready'], ['wire', 'text', '2 days before closing · 11 AM'], ['lastcall', 'call', 'The day before · 6 PM'], ['closed', 'text', 'The day they close'], ['week1', 'email', 'Day 7'], ['month1', 'text', 'Day 30'], ['homestead', 'email', 'The January after they close']].map(([k, ch, when, about]) => {
  const sent = new RegExp('^home_' + k + '$'); if (ch === 'call') return { ...call(when, 'Daisy calls', '“' + CALLS[k](HOMEFILE, HOMEDATA).say + '”'), about };
  if (ch === 'text') return { when, ch, about, subject: 'Text', body: trackText(k, HOMEFILE, HOMEDATA).body, sent, one: true };
  const w = trackLetter(k, HOMEFILE, HOMEDATA); return { when, ch, about, subject: w.subject, body: [w.greeting, ...w.paragraphs, SPECIALIST_TEXT].join('\n\n'), sent, one: true, buttons: w.buttons.map(([l]) => [l]) }; });
export const TRACKS = [
  { id: 'start', name: 'Getting started', who: 'New people, until they log in', people: x => !x.D && !x.lg, steps: () => starting() },
  { id: 'credit', name: 'Credit', who: 'Logged in, and credit is what they need to work on', people: x => x.C && !x.D && x.lg, credit: true },
  { id: 'taxes', name: 'Taxes', who: 'Missing one or both tax returns', people: x => x.T && !x.D, steps: () => taxes() },
  { id: 'income', name: 'Income', who: 'Income, debts and job history', people: x => (x.I || x.J) && !x.D, steps: () => income() },
  { id: 'ready', name: 'Ready to be matched', who: 'At 100%, until they apply', people: x => x.D, steps: () => { const l = letters(); return [...l.slice(0, 4), ...pricey(), ...firstDays(), ...l.slice(4)]; } },
  { id: 'home', name: 'Application to closing', who: 'From a finished application to the keys', people: x => !!x.sb, steps: () => homeRoad() },
  { id: 'event', name: 'PREPHUB Live', who: 'Everyone, every month, until they buy', people: () => true, event: true },
];
// Sample name, date and topic, so each message reads the way a person will see it.
const next = Object.keys(TOPICS).filter(d => Date.parse(d + 'T23:59:00-05:00') > Date.now()).sort(), long = d => d ? new Date(d + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }) : 'the last Tuesday of the month';
const SAMPLE = { chosen_plan: 'Credit Review + Plan', check_back_date: 'January 30', readiness_score: '75', first: 'Maria', first_name: 'Maria', date: long(next[0]), next: long(next[1]), topic: TOPICS[next[0]] || 'this month’s topic', join: '[their link]', programs: PROGRAMS.FL, prephub_link: '[their link]', tax_link: '[their tax page]', tax_help_link: '[one tap for help]', income_link: '[their calculator link]', job_link: '[their work history link]', application_link: '[their link]', score: '75', section: 'their next step', step_next: 'your credit', next_step: 'your credit', standing: 'Your match score is 75%.', score_line: 'your match score is 75%', step_link: '[their link]' };
const fill = v => String(v || '').replace(/\{\{?([a-z_]+)\}?\}/g, (m, k) => (m.startsWith('{{') && SAMPLE['step_' + k]) || (SAMPLE[k] ?? m));
const month = Date.now() - 30 * 864e5;
export function nurture({ people, client, redraw }) {
  const openTracks = new Set(); let lane = 'out', credit = null, asked = false, ev = null, evAt = 0;
  const L = () => people().filter(x => !x.arc), sent = s => s.sent ? L().concat(people().filter(x => x.arc)).reduce((n, x) => n + x.m.filter(q => q.out && +q.t > month && s.sent.test(q.key) && (!s.one || (q.ch === 'email') === (s.ch === 'email'))).length, 0) : null;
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
  const creditSteps = () => (credit || []).filter(q => q.channel !== 'note' && PATHS[q.row_code] && q.state_variant !== 'GA').map(q => ({ path: q.row_code, when: q.day_label === 'Any day' ? q.label : q.day_label.replace('Day 0 +3h', '3 hours after').replace('Later/Monthly', 'Every month'), title: q.label, ch: q.channel, ...(q.id === 'a-day-3-text' ? { about: 'Only when you have a credit partner' } : {}), subject: q.subject || (q.channel === 'call' ? 'Daisy calls' : 'Text'), body: String(q.body || '').replace(/\*\*/g, '').replace(/\nQuestions\?/, () => q.channel === 'text' && q.buttons?.[0] ? (/call_url/.test(q.buttons[0].url) ? '\n[their booking page]' : '\n[their link]') + '\n\nQuestions?' : '\nQuestions?'), ...(q.channel === 'email' ? { buttons: (q.buttons || []).map(z => [z.label]) } : {}), sent: q.day_label && q.row_code ? new RegExp('prephub_credit_' + q.id + '$', 'i') : null }));
  const stepsOf = t => t.credit ? creditSteps() : t.event ? EVENT.filter(s => !s.once) : t.steps();
  const count = (s, ch) => s.filter(q => q.ch === ch).length;
  const shown = new Set();
  let where = '';
  const node = raw => {
    const event = 'side' in raw, s = event ? said(raw) : raw, n = event ? (ev ? ev.sent[s.id] || 0 : null) : sent(s), id = where + (s.id || s.when + s.subject), b = H('button', 'nt-t'), words = H('div', 'nt-w', s.ch === 'text' ? spaceText(fill(s.body)).replace(/(\[[^\]]*link\])/g, '\n$1').replace(/\n\n(\[)/g, '\n$1') : fill(s.body)), box = H('div', 'nt-n', b, words);
    b.type = 'button'; const show = on => { words.hidden = !on; b.setAttribute('aria-expanded', on); shown[on ? 'add' : 'delete'](id); }; show(shown.has(id));
    if (s.call) words.append('\n\n' + s.call);
    if (s.buttons) words.append(H('div', 'nt-b', [...(s.call ? [BOOK] : []), ...s.buttons].map(([t]) => H('span', '', t))));
    if (event && s.ch !== 'call') { const e = H('button', 'nt-x', 'Edit the words'); e.type = 'button'; e.onclick = () => editor(s, words); words.append(e); }
    b.append(H('span', 'nt-c', NAME[s.ch] + (s.about ? ' · ' + s.about : '')), H('strong', '', s.ch === 'text' && s.about ? s.about : s.ch === 'text' ? (s.title || 'Text message') : fill(s.subject)), H('em', '', (n == null ? 'Tap to read' : n ? n + (s.ch === 'call' ? ' called' : ' sent') + ' in the last 30 days' : 'None ' + (s.ch === 'call' ? 'called' : 'sent') + ' in the last 30 days') + (s.edited ? ' · edited' : '')));
    b.onclick = () => show(words.hidden && !box.querySelector('.nt-e'));
    return box;
  };
  const arrow = () => H('div', 'nt-a', '↓');
  const flow = (steps, live) => { const out = []; let last = null; steps.forEach(s => { if (s.when !== last) { if (last !== null) out.push(arrow()); out.push(H('div', 'nt-d', s.when)); last = s.when; } out.push(node(s)); }); return H('div', 'nt-one', out); };
  // On a phone these two are buttons that show one side at a time. On a computer both sides show and these are the headings.
  const tabs = () => { const box = H('div', 'nt-g nt-h'), pick = k => { lane = k; box.closest('.nt-ev').dataset.lane = k; [...box.children].forEach(b => b.setAttribute('aria-pressed', b.dataset.k === k)); };
    [['out', 'Not signed up yet'], ['in', 'Signed up']].forEach(([k, t]) => { const b = H('button', '', t); b.type = 'button'; b.dataset.k = k; b.setAttribute('aria-pressed', k === lane); b.onclick = () => pick(k); box.append(b); }); return box; };
  const eventFlow = () => {
    const STEPS = EVENT.filter(s => !s.once || s.once === ev?.event), days = [...new Set(STEPS.filter(s => !s.once).map(s => s.when))], once = STEPS.filter(s => s.once), out = once.length ? [H('div', 'nt-d', once[0].when), H('div', 'nt-one', once.map(s => node(s))), arrow()] : []; let split = false;
    days.forEach((d, i) => {
      const S = STEPS.filter(s => s.when === d), side = k => H('div', 'nt-' + k, S.filter(s => s.side === k).length ? S.filter(s => s.side === k).map(s => node(s)) : H('p', 'nt-q', 'Nothing here'));
      if (i) out.push(arrow());
      if (!split && /^(in|out)$/.test(S[0].side)) { split = true; out.push(tabs()); }
      out.push(H('div', 'nt-d', d), !/^(in|out)$/.test(S[0].side) ? H('div', 'nt-one', S.map(s => node(s))) : H('div', 'nt-g', side('out'), side('in')));
    });
    const w = H('div', 'nt-ev', H('p', 'nt-s', 'When someone signs up, they move to the Signed up side.'), out, arrow(), H('div', 'nt-k', H('strong', '', 'PREPHUB Live · 7 PM Eastern'), H('span', '', 'Wins, motivation, teaching, questions')), arrow(), H('div', 'nt-k nt-l', H('strong', '', 'Back to the top next month'), H('span', '', 'They stay on this track until they buy.')));
    w.dataset.lane = lane; return w;
  };
  // Who is coming.
  const board = () => {
    if (!ev) return [];
    const row = (...k) => H('div', 'nt-r', ...k), ph = p => { const d = String(p || '').replace(/\D/g, '').slice(-10), a = H('a', '', d.length === 10 ? '(' + d.slice(0, 3) + ') ' + d.slice(3, 6) + '-' + d.slice(6) : 'No phone'); if (d.length === 10) a.href = 'tel:+1' + d; return a; };
    const list = (id, name, note, rows, empty) => { const d = H('details', 'nt-p', H('summary', '', H('strong', '', name + ' '), H('span', '', note)), rows.length ? H('div', 'nt-rows', rows) : H('p', 'nt-s', empty)); d.open = shown.has(id); d.ontoggle = () => shown[d.open ? 'add' : 'delete'](id); return d; };
    return [list('signed', 'Signed up for ' + long(ev.event), ev.signed.length + (ev.signed.length === 1 ? ' person' : ' people'), ev.signed.map(p => row(H('strong', '', p.n), ph(p.ph), H('span', '', p.q ? 'Asks: ' + p.q : 'No question yet'))), 'Nobody yet.')];
  };
  const inside = t => {
    where = t.id;
    if (t.event) return [...board(), eventFlow()];
    if (t.id === 'ready') return [...[['These come from you.', 'Every email is a plain letter with your name and photo. Texts say it’s you.'], ['When they answer, you take over.', 'A text or email back stops everything, and their reply goes straight to your phone.'], ['Call on your calendar? It stays quiet.', 'Nothing goes out until after the call. Then the count starts over.']].map(([h, w]) => H('div', 'nt-k', H('strong', '', h), H('span', '', w))), arrow(), flow(t.steps())];
    if (!t.credit) return [...(/^(taxes|income)$/.test(t.id) ? [H('div', 'nt-k', H('strong', '', 'Working on it? We leave them alone.'), H('span', '', 'Opening PREPHUB, finishing a step, or texting or calling us back starts the count over.')), H('div', 'nt-k', H('strong', '', '640+ credit and $70K+ income? They get your calendar.'), H('span', '', 'Every email here adds “' + strongCall[0] + '” with a Book my call button.')), arrow()] : []), flow(t.steps())];
    if (!credit) return [H('p', 'nt-s', 'Loading…')];
    const all = creditSteps();
    const note = (t, w) => H('div', 'nt-k', H('strong', '', t), H('span', '', w));
    return [note('Nobody gets all of these.', 'Each person only gets the set that fits where they are. Someone who goes quiet gets about 5 emails and 3 texts in their first month, and never more than 3 in a week.'),
      note('Working on it, or call booked? We leave them alone.', 'Opening PREPHUB, finishing a step, answering us, or booking a call with the credit team starts the count over. Once they are a credit repair client, it stops.'), ...Object.entries(PATHS).map(([k, name]) => { const q = all.filter(z => z.path === k); if (!q.length) return null; const d = H('details', 'nt-p', H('summary', '', H('strong', '', name), H('span', '', q.length + (q.length === 1 ? ' step' : ' steps'))), flow(q)); d.open = shown.has('path' + k); d.ontoggle = () => shown[d.open ? 'add' : 'delete']('path' + k); return d; }).filter(Boolean)];
  };
  // One full-width row for each track. Tap it and it drops down.
  const row = t => {
    const s = stepsOf(t), on = openTracks.has(t.id), n = L().filter(t.people).length, b = H('button', 'nt-row'), body = H('div', 'nt-in2'), box = H('div', 'card nt-track' + (on ? ' open' : ''), b, body); b.type = 'button'; b.setAttribute('aria-expanded', on);
    const num = (c, w) => H('span', '', H('b', '', t.credit && !credit ? '–' : count(s, c)), ' ' + w), tag = t.event && ev ? ev.signed.length + ' signed up' + (ev.on ? '' : ' · sending is off') : t.thin ? 'Only a few steps' : '';
    b.append(H('div', 'nt-name', H('strong', '', t.name), H('span', '', t.who)), H('div', 'nt-m', num('email', 'emails'), num('text', 'texts'), num('call', 'calls')), H('div', 'nt-f', H('span', '', n + (n === 1 ? ' person' : ' people')), tag ? H('i', '', tag) : null), H('span', 'nt-v', '⌄'));
    if (on) body.append(...inside(t));
    b.onclick = () => { openTracks[on ? 'delete' : 'add'](t.id); redraw(); }; return box;
  };
  return { close: () => openTracks.clear(), page() {
    if (!asked) void load();
    if (Date.now() - evAt > 60000) void loadEvent();
    return [H('div', 'card nt-top', H('h2', 'cv-wm', 'NURTURE ', H('span', '', 'TRACKS')), H('p', 'nt-s', 'Tap a track to open it. Tap a step to read the words.')), ...TRACKS.map(row)];
  } };
}
