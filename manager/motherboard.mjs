// Motherboard: Today, Inbox, and the live PREPHUB / Credit / Taxes / Review / DPA panels that sit above the existing boards.
// Every number comes from the database at load and refreshes each minute. If loading fails, the original Manager is left as it was.
import FLC from './florida-cities.mjs?v=1';

const H = (t, c, ...k) => { const e = document.createElement(t); if (c) e.className = c; k.forEach(x => x != null && e.append(x)); return e; };
const $ = s => document.querySelector(s), nav = v => $('.nav-btn[data-view=' + v + ']');
const btn = (c, ...k) => { const b = H('button', c, ...k); b.type = 'button'; return b; };
const get = async (t, c) => { let o = [], i = 0; for (;;) { const r = await supabaseClient.from(t).select(c).range(i, i + 999); if (r.error) throw Error(t + ': ' + r.error.message); o = o.concat(r.data); if (r.data.length < 1000) return o; i += 1000; } };
const rpc = async (n, a) => { const r = await supabaseClient.rpc(n, a); if (r.error) throw Error(r.error.message); return r.data; };

const AR = {
  'Fort Lauderdale area': /lauderdale|lauderhill|tamarac|sunrise|plantation|hollywood|oakland park|coconut creek|pompano|coral springs|davie|miramar|pembroke|margate|weston|deerfield|cooper city|hallandale|dania/,
  'Jacksonville area': /jacksonville|orange park|st\.? augustine|fernandina|ponte vedra/,
  'Tallahassee area': /tallahassee|quincy|crawfordville/,
  'Miami area': /miami|homestead|hialeah|doral|kendall|opa.?locka|florida city|cutler/,
  'Tampa area': /tampa|riverview|lakeland|brandon|st\.? pete|clearwater|plant city|wesley chapel|largo/,
  'Orlando area': /orlando|kissimmee|altamonte|deltona|deba|sanford|apopka|ocoee|winter|clermont|lake mary/,
};
const cap = s => String(s || '').trim().replace(/\S+/g, w => w === w.toLowerCase() || w === w.toUpperCase() && w.length > 2 ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w);
let P = [], CL = {}, mid, PER, asOf, linked = false;
const F = { loc: 'All Florida', cur: '30 days' };

async function load() {
  const [LD, OP, AU, TS, AC] = await Promise.all([
    get('prephub_leads', 'id,first_name,last_name,email,phone,city,zip,credit_score,home_price,estimated_dpa,focus_areas,nurture_state,nurture_track,assessment,created_at,claimed_at,household_income'),
    get('lead_operations', 'lead_id,app_started,application_submitted_at,archived_at,deleted_at,pipeline_stage'),
    get('prephub_audit_leads', 'lead_id,activity'),
    get('preparation_tasks', 'lead_id,task_key,completed'),
    rpc('manager_motherboard_activity').catch(e => { console.warn('CreditLeve activity unavailable:', e.message); return null; }),
  ]);
  const op = {}, au = {}, ts = {}; CL = {}; linked = !!AC;
  OP.forEach(x => op[x.lead_id] = x); AU.forEach(x => au[x.lead_id] = x.activity || {});
  TS.forEach(x => { if (x.completed) (ts[x.lead_id] ||= {})[x.task_key] = true; });
  const D = v => v ? new Date(v) : null;
  (AC || []).forEach(a => CL[a.id] = { bk: D(a.bk), nx: D(a.nx), pu: D(a.pu), rc: D(a.rc), rv: D(a.rv), pd: D(a.pd), tx: D(a.tx), tn: a.tn || 0 });
  asOf = new Date(); mid = new Date(); mid.setHours(0, 0, 0, 0);
  PER = { 'Today': 0, '7 days': 6, '30 days': 29, 'This month': mid.getDate() - 1, '12 months': 364 };
  P = LD.filter(l => {
    const a = l.assessment || {};
    return !/drtglobal/i.test(l.email || '') && !a.test_cohort && !(a.owner_test && a.owner_test !== 'false') && a.is_test !== true
      && !/^(test|release)$/i.test((l.first_name || '').trim()) && !/^testprep/i.test(l.last_name || '') && a.source !== 'Release QA' && !op[l.id]?.deleted_at;
  }).map(l => {
    const o = op[l.id] || {}, a = au[l.id] || {}, c = CL[l.id] || {}, k = ts[l.id] || {}, f = l.focus_areas || [], z = String(l.zip || '');
    const st = l.nurture_state || l.assessment?.state || (/^(30|31|398|399)/.test(z) ? 'GA' : /^3[2-4]/.test(z) ? 'FL' : '');
    const city = cap(l.city).replace(/ (Florida|Georgia|Ga|Fl)$/i, ''), lg = a.login_or_claim_at || a.last_prephub_visit_at || l.claimed_at;
    const x = {
      id: l.id, n: cap(l.first_name) + ' ' + cap(l.last_name), em: (l.email || '').toLowerCase(), ph: String(l.phone || '').replace(/\D/g, '').slice(-10), st, city,
      area: st === 'GA' ? 'Georgia' : st === 'FL' ? (Object.keys(AR).find(q => AR[q].test(city.toLowerCase())) || 'Other Florida') : '',
      t: new Date(l.created_at), arc: !!o.archived_at, C: f.includes('credit'), I: f.includes('dti'), J: f.some(q => /^(job|employment)/.test(q)), T: f.some(q => /^tax/.test(q)),
      lg: D(lg), ap: !!o.app_started, sb: o.application_submitted_at, hp: l.home_price || 0, d: l.estimated_dpa || 0, cr: l.credit_score || 0, inc: l.household_income || 0, stg: o.pipeline_stage,
      dT: !!k.taxes, dI: !!k.dti, dJ: !!k.job, ...c,
    };
    x.R = x.I || x.J; x.D = l.nurture_track === 'dpa' || (x.ap && !(x.C || x.R || x.T)); x.ok = !!(x.pu || x.lg);
    x.last = new Date(Math.max(...[x.t, x.bk, x.pu, x.rc, x.rv, x.pd, x.tx, x.lg].filter(Boolean).map(Number)));
    return x;
  });
  P.forEach(x => { if (!x.nx) { const m = P.find(y => y !== x && y.em && y.em === x.em && y.nx); if (m) x.nx = m.nx; } });
}

const inT = d => d && d >= new Date(+mid - PER[F.cur] * 864e5);
const ck = s => String(s || '').toLowerCase().replace(/^debart$/, 'debary').replace(/\bsaint\b/g, 'st').replace(/[^a-z]/g, '');
const stOf = l => l === 'All states' ? l : l === 'Georgia' || l.startsWith('g:') ? 'Georgia' : 'All Florida';
const inL = (x, l = F.loc) => l.startsWith('g:') ? x.st === 'GA' && ck(x.city) === ck(l.slice(2)) : l.startsWith('c:') ? x.st === 'FL' && ck(x.city) === ck(l.slice(2)) : l === 'All states' || (l === 'All Florida' ? x.st === 'FL' : x.area === l);
const sel = () => P.filter(x => inL(x) && inT(x.t));
const days = d => { const e = new Date(d); e.setHours(0, 0, 0, 0); return Math.round((mid - e) / 864e5); };
const ago = d => { const n = days(d); return n <= 0 ? 'Today' : n === 1 ? 'Yesterday' : n + ' days ago'; };
const pct = (a, b) => b ? Math.round(a / b * 100) : 0;
const M = n => n >= 1e6 ? '$' + (n / 1e6).toFixed(2) + 'M' : n ? '$' + Math.round(n / 1e3) + 'K' : '$0';
const tm = d => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const when = d => { const n = -days(d); return (n === 0 ? 'today' : n === 1 ? 'tomorrow' : d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })) + ', ' + tm(d); };
const stale = x => (Date.now() - x.last) / 864e5 > 3;
const next = (x, k) => {
  if (x.nx) return ['Call ' + when(x.nx), 0];
  if (k === 'D') return x.sb ? ['Live call about the application', 1] : x.ap ? ['Call, help finish application', 1] : ['Call, start application', 1];
  if (!x.ok) return [x.bk ? 'Rebook the call' : 'First live call', 1];
  const c = x.pd ? ['Work the file', 0] : x.rv ? ['Close the sale', 0] : x.rc ? ['Review credit report', 0] : ['Collect credit report', 0];
  const t = x.dT ? ['Taxes done', 0] : ['Get tax returns uploaded', 0], r = x.I && !x.dI ? ['Go over income and debts', 0] : x.J && !x.dJ ? ['Go over work history', 0] : ['Review done', 0];
  return k === 'C' ? c : k === 'T' ? t : k === 'R' ? r : x.C ? c : x.R ? r : x.T ? t : ['Finish the readiness form', 0];
};
const TK = { C: ['Came in', 'Picked up', 'Report collected', 'Report reviewed', 'Paid'], T: ['Came in', 'Contacted', 'Taxes done'], R: ['Came in', 'Contacted', 'Income + job history done'], P: ['Came in', 'Contacted', 'Working in PREPHUB', '100% ready'], D: ['Ready', 'App started', 'App submitted', 'Live call', 'Meet up', 'Lender approval'] };
const rDone = x => (!x.I || x.dI) && (!x.J || x.dJ);
const stp = (x, k) => k === 'C' ? (x.pd ? 4 : x.rv ? 3 : x.rc ? 2 : x.pu ? 1 : 0) : k === 'D' ? (x.sb ? 2 : x.ap ? 1 : 0) : k === 'P' ? (x.lg ? 2 : x.ok ? 1 : 0) : (k === 'T' ? x.dT : rDone(x)) ? 2 : x.ok ? 1 : 0;

const ring = p => {
  const r = H('div', 'rg');
  r.innerHTML = '<svg width="68" height="68"><circle cx="34" cy="34" r="30"/><circle class="z" cx="34" cy="34" r="30" stroke-dasharray="188.5" stroke-dashoffset="188.5"/></svg>';
  if (!p) r.querySelector('.z').style.stroke = 'transparent';
  r.dataset.o = 188.5 * (1 - p / 100); r.append(H('b', '', p + '%')); return r;
};
// Credit and Review work the strongest files first: highest household income at the top.
const HIGH = 70000, byIncome = k => k === 'C' || k === 'R';
const row = (x, k) => {
  const nm = H('div', '', H('strong', '', x.n), H('em', '', (x.city || 'No city') + ' · came in ' + ago(x.t).toLowerCase()));
  const a = H('a', '', x.ph ? '(' + x.ph.slice(0, 3) + ') ' + x.ph.slice(3, 6) + '-' + x.ph.slice(6) : 'No phone'); if (x.ph) a.href = 'tel:+1' + x.ph;
  let need;
  if (k === 'D') need = H('div', '', x.hp ? M(x.hp) : 'No price', H('br'), H('em', '', x.cr ? 'Credit ' + x.cr : ''));
  else { need = H('div', 'ab'); [['C', 'Credit'], ['I', 'Income & debts'], ['J', 'Job history'], ['T', 'Taxes']].forEach(([q, t]) => { if (x[q]) { const u = H('u', '', q); u.title = t; need.append(u); } }); }
  if (byIncome(k)) need = H('div', '', H('strong', '', x.inc ? M(x.inc) : 'No income'), x.inc >= HIGH ? H('em', 'red', 'High income') : null, need);
  const tr = H('div', 'tr'), s = stp(x, k);
  TK[k].forEach((q, i) => { if (i) tr.append(H('hr', i <= s ? 'on' : '')); const d = H('s', i < s ? 'on' : i === s ? 'now' : ''); d.title = q; tr.append(d); });
  const lm = H('div', '', ago(x.last)); if (!x.arc && stale(x)) lm.append(H('strong', 'red', 'Stalled'));
  const [nt, rd] = x.arc ? ['Archived', 0] : next(x, k);
  return H('div', 'pr', nm, H('div', '', a), need, tr, lm, H('div', 'nx' + (rd ? ' red' : ''), nt));
};
const opened = new Set();
const group = (id, t, note, rows, k, right, sub) => {
  const mx = TK[k].length - 1, g = H('div', 'card gp' + (sub ? ' sub' : '') + (opened.has(id) ? ' open' : ''));
  const b = btn('', ring(pct(rows.reduce((q, x) => q + stp(x, k), 0), rows.length * mx)), H('div', '', H('h3', '', t), H('p', '', rows.length + (rows.length === 1 ? ' person' : ' people') + ' · ' + note)), H('div', 'r', right || ''), H('span', 'ch', '⌄'));
  b.setAttribute('aria-expanded', opened.has(id));
  b.onclick = () => { const on = g.classList.toggle('open'); opened[on ? 'add' : 'delete'](id); b.setAttribute('aria-expanded', on); };
  const bd = H('div', 'bd', H('div', 'pr hd', ...[k === 'D' ? 'Buyer' : 'Person', 'Tap to call', k === 'D' ? 'Home price' : byIncome(k) ? 'Income' : 'Needs', TK[k][0] + ' → ' + TK[k][mx], 'Last move', 'Next step'].map(q => H('span', '', q))));
  [...rows].sort((a, c) => (byIncome(k) ? c.inc - a.inc : 0) || c.t - a.t).forEach(x => bd.append(row(x, k)));
  if (!rows.length) bd.append(H('p', 'note', 'Nobody here in this window.'));
  g.append(b, bd); return g;
};
const st = a => { const n = a.filter(stale).length; return n ? n + ' stalled' : ''; };
const flow = (t, sub, ss) => {
  const r = H('div', 'flr'); let la = 0; ss.forEach((q, i) => { if (q[1]) la = i; });
  for (let i = 0; i < 2; i++) { const d = H('i', 'dot'); d.style.setProperty('--to', (la + .25) / ss.length * 100 + '%'); r.append(d); }
  ss.forEach(q => r.append(H('div', 'flc' + (q[1] ? '' : ' z'), H('b', '', q[1]), H('small', '', q[0]), H('em', '', q[2] || ''))));
  return H('div', 'card fl', H('h3', '', t, H('span', '', sub)), r);
};
const bar = (t, f = () => 1) => {
  const s0 = H('select'), s1 = H('select'), s2 = H('select'), state = stOf(F.loc); s0.setAttribute('aria-label', 'State'); s1.setAttribute('aria-label', 'City'); s2.setAttribute('aria-label', 'Time');
  const count = v => P.filter(x => f(x) && inL(x, v) && inT(x.t)).length;
  const ad = (g, v, t, n = count(v)) => { const e = H('option', '', n === null ? t : t + ' (' + n + ')'); e.value = v; e.selected = v === F.loc; g.append(e); };
  const og = t => { const g = H('optgroup'); g.label = t; s1.append(g); return g; };
  [['All Florida', 'Florida'], ['Georgia', 'Georgia'], ['All states', 'All states']].forEach(([v, t]) => { ad(s0, v, t); s0.lastChild.selected = v === state; });
  if (state === 'Georgia') {
    ad(s1, 'Georgia', 'All cities');
    const g = og('Cities with leads'), ga = new Map(); P.forEach(x => { if (x.st === 'GA' && ck(x.city) && !ga.has(ck(x.city))) ga.set(ck(x.city), x.city); });
    [...ga.values()].map(n => [n, count('g:' + n)]).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).forEach(q => ad(g, 'g:' + q[0], q[0], q[1]));
  } else if (state === 'All Florida') {
  ad(s1, 'All Florida', 'All cities');
  const has = FLC.map(n => [n, count('c:' + n)]).filter(q => q[1]).sort((a, b) => b[1] - a[1]), hs = new Set(has.map(q => q[0]));
  const g1 = og('Cities with leads'); has.forEach(q => ad(g1, 'c:' + q[0], q[0], q[1]));
  const g2 = og('Areas'); [...Object.keys(AR), 'Other Florida'].forEach(n => ad(g2, n, n));
  const g3 = og('All other Florida cities'); FLC.forEach(n => { if (!hs.has(n)) ad(g3, 'c:' + n, n, null); });
  }
  Object.keys(PER).forEach(o => { const e = H('option', '', o); e.selected = o === F.cur; s2.append(e); });
  s0.onchange = () => { F.loc = s0.value; all(); };
  s1.onchange = () => { F.loc = s1.value; all(); }; s2.onchange = () => { F.cur = s2.value; all(); };
  return H('div', 'bar', t ? H('h2', '', t) : null, H('span', 'dt', mid.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })), s0, state === 'All states' ? null : s1, s2);
};
const note = f => {
  const tot = P.filter(x => !x.arc && f(x)).length, sh = sel().filter(x => !x.arc && f(x)).length;
  const n = H('p', 'note', 'Showing ' + sh + ' of ' + tot + ' active · live as of ' + tm(asOf) + (linked ? '' : ' · CreditLeve activity is not connecting right now'));
  return n;
};
const tiles = a => { const t = H('div', 'tiles'); a.forEach(([l, v]) => t.append(H('div', '', H('b', '', v), H('small', '', l)))); return t; };
const split = () => {
  const A = sel(), p = A.filter(x => !x.D), pn = p.length, mu = p.filter(x => x.C + x.T + x.R > 1).length, no = p.filter(x => !x.C && !x.T && !x.R).length;
  const ln = ys => { const d = H('div'); d.innerHTML = '<svg viewBox="0 0 56 210" preserveAspectRatio="none" aria-hidden="true">' + ys.map((y, i) => { const q = 'M0 105 C28 105 28 ' + y + ' 56 ' + y; return '<path d="' + q + '"/><circle r="4"><animateMotion dur="2.6s" begin="' + i * .7 + 's" repeatCount="indefinite" path="' + q + '"/></circle>'; }).join('') + '</svg>'; return d; };
  const n = (a, b, q) => H('div', 'spn', H('b', '', a), H('strong', '', b), H('em', '', q));
  const m = H('div', '', n(A.length - pn, 'DPA Department', '100% ready'), n(pn, 'PREPHUB', 'has something to fix')); m.style.cssText = 'display:grid;gap:44px';
  const k = H('div', 'spc');
  [['Credit', 'C', 'credit'], ['Taxes', 'T', 'tax'], ['Review', 'R', 'review']].forEach(([t, q, v]) => {
    const a = p.filter(x => x[q]), u = H('u'); u.dataset.w = pct(a.length, pn);
    const b = btn('', H('b', '', a.length), H('div', '', H('strong', '', t), H('em', '', pct(a.length, pn) + '% of PREPHUB · ' + a.filter(x => !x.arc).length + ' active now'), H('i', 'mt', u)));
    b.onclick = () => nav(v).click(); k.append(b);
  });
  if (no) k.append(H('em', '', no + ' never finished the form, so no department yet.'));
  return H('div', 'card sp', H('h3', '', 'Where they went'), H('p', 'note', mu ? mu + ' need more than one department, so the three add up to more than PREPHUB.' : 'The website sorts everyone by what they need.'), H('div', 'spt', n(A.length, 'Leads came in', 'from your website'), ln([52, 158]), m, ln([35, 105, 175]), k));
};

const page = {
  home() {
    const A = sel(), L = P.filter(x => inL(x)), n = k => L.filter(x => inT(x[k])).length, act = A.filter(x => !x.arc), ev = [];
    L.forEach(x => [['bk', 'booked a call'], ['pu', 'picked up'], ['rc', '· report collected'], ['rv', '· report reviewed'], ['pd', 'paid']].forEach(([k, t]) => { if (inT(x[k])) ev.push([x[k], x.n + ' ' + t]); }));
    ev.sort((a, b) => b[0] - a[0]);
    const m = H('div', 'card mv', H('h3', '', 'What moved'));
    ev.slice(0, 12).forEach(e => m.append(H('div', '', H('time', '', ago(e[0]) === 'Today' ? tm(e[0]) : e[0].toLocaleDateString([], { month: 'short', day: 'numeric' })), H('span', '', e[1]))));
    if (!ev.length) m.append(H('p', 'note', 'Nothing moved in this window.'));
    const g = (t, nt, f, k, s) => group('h' + t, t, nt, act.filter(f), k, st(act.filter(f)), s);
    return [bar(F.cur === 'Today' || F.cur === 'This month' ? F.cur : 'Last ' + F.cur), note(() => 1),
      tiles([['New leads', A.length], ['Calls booked', n('bk')], ['Picked up', n('pu')], ['Reports collected', n('rc')], ['Texts sent', L.filter(x => inT(x.tx)).reduce((q, x) => q + (x.tn || 0), 0)], ['Calls coming up', L.filter(x => CL[x.id]?.nx > new Date()).length]]),
      split(), g('PREPHUB', 'everyone under 100%', x => !x.D, 'P'), g('Credit', 'Bobby, from CreditLeve', x => x.C && !x.D, 'C', 1), g('Taxes', 'last 2 returns filed and uploaded', x => x.T && !x.D, 'T', 1),
      g('Review', 'income, debts and work history', x => x.R && !x.D, 'R', 1), g('DPA Department', '100% ready buyers', x => x.D, 'D'), m];
  },
  prephub() {
    const A = sel().filter(x => !x.D), a = A.filter(x => !x.arc), c = f => a.filter(f).length, s = (t, f) => [t, c(f), pct(c(f), a.length) + '%'];
    return [bar('PREPHUB', x => !x.D), note(x => !x.D), split(),
      flow('The path to 100%', 'active people', [['Active now', a.length, 'of ' + A.length + ' who came in'], s('Booked a call', x => x.bk), s('Picked up', x => x.pu), s('Report collected', x => x.rc), s('Logged in', x => x.lg)]),
      group('p1', 'New / Not Engaged', 'no live call or login yet', a.filter(x => !x.ok), 'P', st(a.filter(x => !x.ok))),
      group('p2', 'Engaged / Preparation', 'picked up or logged in', a.filter(x => x.ok), 'P', st(a.filter(x => x.ok))),
      group('p3', 'Archived', 'quiet, kept for later', A.filter(x => x.arc), 'P')];
  },
  dept(k, title, goal, extra, gs) {
    const A = sel().filter(x => x[k] && !x.D), a = A.filter(x => !x.arc);
    return [bar('', x => x[k] && !x.D), note(x => x[k] && !x.D),
      flow('The ' + title + ' track', goal, [['Came into ' + title, A.length, 'in this window'], ['Active now', a.length, 'not archived'], ...extra.map(([t, f]) => { const n = a.filter(f).length; return [t, n, pct(n, a.length) + '% of active']; })]),
      ...gs.map(([t, nt, f], i) => group(k + i, t, nt, a.filter(f), k, st(a.filter(f)))), group(k + 'z', 'Archived', 'quiet, kept for later', A.filter(x => x.arc), k)];
  },
  credit: () => page.dept('C', 'Credit', 'goal: 640+', [['Picked up', x => x.pu], ['Report collected', x => x.rc], ['Report reviewed', x => x.rv], ['Paid', x => x.pd]],
    [['Needs a live call', 'nobody has reached them yet', x => !x.pu && !x.rc], ['Collect the credit report', 'picked up, no report yet', x => x.pu && !x.rc], ['Review the report', 'report is in', x => x.rc && !x.pd], ['Paid', 'being worked', x => x.rc && x.pd]]),
  tax: () => page.dept('T', 'Taxes', 'goal: last 2 returns filed and uploaded', [['Contacted', x => x.ok], ['Taxes done', x => x.dT]],
    [['Needs a live call', 'nobody has reached them yet', x => !x.ok && !x.dT], ['Get the returns uploaded', 'contacted, not finished', x => x.ok && !x.dT], ['Taxes done', 'finished', x => x.dT]]),
  review: () => page.dept('R', 'Review', 'goal: income, debts and 2 years of work history', [['Contacted', x => x.ok], ['Income + debts done', x => x.dI], ['Job history done', x => x.dJ]],
    [['Needs a live call', 'nobody has reached them yet', x => !x.ok && !rDone(x)], ['Go over income and work history', 'contacted, not finished', x => x.ok && !rDone(x)], ['Review done', 'finished', rDone]]),
  crm() {
    const a = sel().filter(x => x.D && !x.arc), sum = (q, k) => q.reduce((s, x) => s + x[k], 0), v = sum(a, 'hp'), cl = sum(a.filter(x => /closed/i.test(x.stg || '')), 'hp'), at = i => a.filter(x => stp(x, 'D') >= i);
    return [bar('', x => x.D && !x.arc), note(x => x.D), tiles([['Active Buyers', a.length], ['Pipeline Volume', M(v)], ['Potential Revenue', M(v * .025)], ['Actual Revenue', M(cl * .025)], ['Potential DPA Going Out', M(sum(a, 'd'))]]),
      flow('The money path', 'home value at each step', TK.D.map((q, i) => [q, at(i).length, M(sum(at(i), 'hp'))])), group('d', 'Who to call next', 'every buyer with their number and next step', a, 'D', '')];
  },
};

// The original boards stay in place; rows outside the chosen city and dates are hidden, never removed.
const boards = () => {
  const inn = new Set(sel().map(x => x.n.toLowerCase())), known = P.map(x => x.n.toLowerCase());
  document.querySelectorAll('#view-crm .crm-row,#view-credit .credit-grid-row,#view-tax .credit-grid-row,#view-review .credit-grid-row').forEach(r => {
    const c = r.querySelector('.crm-name,.credit-name'); if (!c) return;
    const t = c.textContent.replace(/\s+/g, ' ').toLowerCase(), k = known.find(n => t.includes(n)), hide = k ? !inn.has(k) : F.loc !== 'All states';
    if (r.classList.contains('mbhide') !== hide) r.classList.toggle('mbhide', hide);
  });
};
const R = {};
const all = () => {
  Object.keys(R).forEach(v => {
    if (!document.getElementById('view-' + v).classList.contains('active')) return;
    R[v].replaceChildren(...page[v]());
    setTimeout(() => { R[v].querySelectorAll('.rg').forEach(r => r.querySelector('.z').style.strokeDashoffset = r.dataset.o); R[v].querySelectorAll('u[data-w]').forEach(u => u.style.width = u.dataset.w + '%'); }, 60);
  });
  boards();
};

// Inbox: lines that look like a birth date, Social Security digits or a password are hidden on screen.
const mask = v => String(v || '').split('\n').map(l => {
  const t = l.trim();
  return /^\d{4}$/.test(t) || /^\d{3}-?\d{2}-?\d{4}$/.test(t) || /^\d{1,2}[/-]\d{1,2}[/-]\d{2,4}$/.test(t) || (!/[\s@]/.test(t) && t.length > 5 && /[a-z]/i.test(t) && /\d/.test(t) && !/\.\w{2,}/.test(t)) ? null : l;
});
const IN = { list: H('div', 'ixl'), pane: H('div', 'card'), badge: H('span', 'nav-count'), open: null };
async function inboxList() {
  const q = await rpc('prephub_sms_manager_inbox', { p_lead: null }), th = q?.threads || [], un = th.filter(t => t.unread).length;
  IN.badge.textContent = un; IN.badge.hidden = !un;
  IN.list.replaceChildren(...th.map(t => { const b = btn(t.lead_id === IN.open ? 'on' : '', t.name, H('em', '', (t.unread ? 'Needs reply · ' : '') + ago(t.last_inbound_at))); b.onclick = () => thread(t).catch(e => IN.pane.replaceChildren(H('p', 'note', e.message))); return b; }));
  if (!th.length) IN.list.append(H('p', 'note', 'No texts yet.'));
}
async function thread(t, said) {
  IN.open = t.lead_id;
  const q = await rpc('prephub_sms_manager_inbox', { p_lead: t.lead_id }); if (IN.open !== t.lead_id) return;
  const status = H('p', 'note', said || (q.enabled ? 'Replies follow text consent and local delivery hours.' : 'Texting is paused for review.')); status.setAttribute('role', 'status');
  const box = H('textarea'); box.maxLength = 350; box.required = true; box.placeholder = 'Write a reply'; box.setAttribute('aria-label', 'Reply'); box.disabled = !q.enabled;
  const send = H('button', '', 'Send text'), done = btn('alt', 'Mark handled'), form = H('form', 'rp', box, H('div', '', send, done)); send.disabled = !q.enabled;
  const request = crypto.randomUUID();
  form.onsubmit = async e => { e.preventDefault(); if (!box.value.trim()) return; send.disabled = true; try { await rpc('prephub_sms_manager_reply', { p_lead: t.lead_id, p_body: box.value, p_request: request }); await thread(t, 'Reply queued.'); await inboxList(); } catch (x) { status.textContent = x.message; send.disabled = false; } };
  done.onclick = async () => { done.disabled = true; try { await rpc('prephub_sms_manager_handled', { p_lead: t.lead_id }); await inboxList(); status.textContent = 'Marked handled.'; } catch (x) { status.textContent = x.message; done.disabled = false; } };
  const ms = (q.messages || []).map(m => { const e = H('div', 'ms' + (m.direction === 'outbound' ? ' o' : '')); mask(m.body || m.subject).forEach((l, i) => { if (i) e.append('\n'); e.append(l === null ? H('b', '', '•••• hidden') : l); }); return e; });
  IN.pane.replaceChildren(H('h3', '', t.name), status, ...ms, form);
  [...IN.list.children].forEach(b => b.classList.toggle('on', b.firstChild?.textContent === t.name));
}

function build() {
  document.body.classList.add('mb-on');
  const mount = (v, after) => { const r = H('div', 'mbx'), w = document.getElementById('view-' + v); after ? after.after(r) : w.prepend(r); R[v] = r; };
  const mk = (id, label, title, sub) => {
    const v = H('section', 'view mbv'); v.id = 'view-' + id; $('.content').append(v);
    const b = btn('nav-btn', label); b.id = 'nav-' + id;
    b.onclick = () => { document.querySelectorAll('.view.active,.nav-btn.active').forEach(q => q.classList.remove('active')); v.classList.add('active'); b.classList.add('active'); $('#topTitle').textContent = title; $('#topSub').textContent = sub; window.scrollTo(0, 0); all(); };
    return b;
  };
  const home = mk('home', 'Today', 'Motherboard', 'Every department, one screen.'), inbox = mk('inbox', 'Inbox', 'Inbox', 'Client texts in one place.');
  inbox.append(IN.badge); IN.badge.hidden = true;
  $('#nav-group-dashboards').prepend(home, inbox);
  const subs = H('div'); subs.id = 'mbSubs'; nav('prephub').after(subs);
  ['credit', 'tax', 'review'].forEach(v => { const b = nav(v); b.firstChild.textContent = b.firstChild.textContent.replace(' Department', ''); subs.append(b); });
  document.querySelectorAll('.nav-btn[data-view]').forEach(b => b.addEventListener('click', () => setTimeout(all, 50)));
  mount('home');
  ['prephub', 'credit', 'tax', 'review', 'crm'].forEach(v => mount(v, $('#view-' + v + ' .page-head')));
  ['credit', 'tax', 'review'].forEach(v => { const p = $('#view-' + v + ' .panel'), b = btn('fb', 'Full board ⌄', H('span', '', 'owner, workflow and every column')); p.classList.add('boxed'); b.onclick = () => p.classList.toggle('boxed'); p.before(b); });
  const records = btn('fb', 'Full lead records and DPA handoff steps ⌄'); records.onclick = () => document.body.classList.toggle('phsOpen'); $('#prepCrmBoard').after(records);
  IN.pane.append(H('h3', '', 'Pick a conversation'), H('p', 'note', 'Texts only for now. Email to info@ and douglas@ still goes to your Gmail.'));
  $('#view-inbox').append(H('div', 'mbx', H('div', 'ix', IN.list, IN.pane)));
  let bt; new MutationObserver(() => { clearTimeout(bt); bt = setTimeout(boards, 150); }).observe($('.content'), { childList: true, subtree: true });
  if ($('#view-crm').classList.contains('active')) home.click(); else all();
}

let started = false, busy = false;
const refresh = async () => {
  if (busy || document.hidden) return; busy = true;
  try { await load(); if (!document.activeElement?.closest?.('.mbx .bar')) all(); await inboxList(); } catch (e) { console.warn('Motherboard refresh:', e.message); } finally { busy = false; }
};
async function start() {
  if (started) return; started = true;
  try { await load(); build(); } catch (e) { started = false; console.error('Motherboard could not start:', e); return; }
  inboxList().catch(e => IN.list.replaceChildren(H('p', 'note', e.message)));
  setInterval(refresh, 60000); document.addEventListener('visibilitychange', refresh);
}
window.addEventListener('prephub-manager-authenticated', start);
if (typeof managerSession !== 'undefined' && managerSession) start();
