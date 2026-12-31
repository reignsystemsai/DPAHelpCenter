// Motherboard: Today, Texts, Emails, and the live PREPHUB / Credit / Taxes / Income / DPA panels that sit above the existing boards.
// Every number comes from the database at load and refreshes each minute. If loading fails, the original Manager is left as it was.
import { road, shownNo, NAMES as SENT_AS } from './road.mjs?v=6';
import { stepBody, trackPlan } from './steps.mjs?v=5';
import FLC from './florida-cities.mjs?v=1';
import { bookedCalls } from './booked-calls.mjs?v=1';
import { formStarted } from './form-started.mjs?v=2';
import { nurture, readySteps, cleanWords } from './nurture-tracks.mjs?v=30';
import { inboxes } from './inboxes.mjs?v=4';
import { bdmTeams } from './bdm-teams.mjs?v=2';
import { SPANS, range, dayStart } from './call-journey-goals.mjs?v=4';
import { sourceOf } from './lead-source.mjs?v=1';
import { clientFiles } from './client-files.mjs?v=5';

const H = (t, c, ...k) => { const e = document.createElement(t); if (c) e.className = c; k.forEach(x => x != null && e.append(x)); return e; };
const $ = s => document.querySelector(s), nav = v => $('.nav-btn[data-view=' + v + ']') || $('#nav-' + v);
const btn = (c, ...k) => { const b = H('button', c, ...k); b.type = 'button'; return b; };
const get = async (t, c, f = q => q) => { let o = [], i = 0; for (;;) { const r = await f(supabaseClient.from(t).select(c)).range(i, i + 999); if (r.error) throw Error(t + ': ' + r.error.message); o = o.concat(r.data); if (r.data.length < 1000) return o; i += 1000; } };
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
let BK = null, P = [], CV = null, PULSE = {}, mid, PER, asOf, linked = false;
// Who is on right now: signed in to PREPHUB with the page showing, or a known person on the website, seen in the last 45 seconds.
let LIVE = new Map(), HERE = [], RECENT = [], UNNAMED = 0, GUESTS = 0, liveOk = false;
const real = q => !/^test\b/i.test(q.name || ''); // our own test accounts are never shown
async function loadLive() {
  try { const r = await rpc('manager_live_people'); HERE = (r?.people || []).filter(real).map(q => ({ ...q, at: q.path ? 'On ' + PLACE(q.path) : q.at })); LIVE = new Map(HERE.filter(q => q.id).map(q => [q.id, q.at])); RECENT = (r?.recent || []).filter(real); UNNAMED = r?.unnamed || 0; GUESTS = r?.guests || 0; liveOk = !!r; }
  catch (e) { LIVE = new Map(); HERE = []; RECENT = []; UNNAMED = GUESTS = 0; liveOk = false; console.warn('Live people unavailable:', e.message); }
}
const spot = x => (x.ids || [x.id]).map(i => LIVE.get(i)).find(Boolean), on = x => !!spot(x), onNow = a => a.filter(on).length;
const lamp = n => H('i', 'lamp' + (n ? ' lit' : ''));
const F = { loc: 'All states', cur: 'Today' };

// Someone who filled out the form twice (same email or same phone) is one person: the newest form, the earliest date, every step from both.
const samePerson = a => {
  const seen = new Map(), out = [];
  a.forEach(x => {
    const keys = [x.em && 'e' + x.em, x.ph?.length === 10 && 'p' + x.ph].filter(Boolean), hit = [...new Set(keys.map(k => seen.get(k)).filter(Boolean))], g = hit[0] || [];
    if (!hit.length) out.push(g);
    hit.slice(1).forEach(h => { g.push(...h); out.splice(out.indexOf(h), 1); seen.forEach((v, k) => { if (v === h) seen.set(k, g); }); });
    g.push(x); keys.forEach(k => seen.set(k, g));
  });
  return out;
};
const byTime = m => m.sort((a, b) => a.t - b.t);
const onePerson = a => samePerson(a).map(g => {
  g.sort((x, y) => x.arc - y.arc || y.t - x.t); const x = g[0]; x.ids = g.map(q => q.id); if (g.length === 1) return x;
  Object.keys(x.e).forEach(k => { x.e[k] = g.flatMap(q => q.e[k]); x[k] = x.e[k].length > 0; }); x.ok = x.ct;
  g.slice(1).forEach(q => ['st', 'area', 'city', 'ph', 'hp', 'd', 'cr', 'inc', 'nx', 'stop', 'ask'].forEach(k => { x[k] ||= q[k]; }));
  // The campaign that first brought them in keeps the credit, even if they fill in another form later.
  x.src = [...g].sort((p, q) => p.t - q.t).map(q => q.src).find(Boolean) || '';
  x.m = byTime(g.flatMap(q => q.m)); x.tx = g.flatMap(q => q.tx); x.t = new Date(Math.min(...g.map(q => q.t))); if (!x.D) x.in = x.t; x.last = new Date(Math.max(...g.map(q => q.last)));
  if (x.arc) x.arcAt = new Date(Math.max(...g.map(q => q.arcAt)));
  return x;
});
const oneClient = a => samePerson(a).map(g => {
  const far = q => q.b === 'ready' ? 9 : Object.keys(q.s).length; g.sort((x, y) => (x.b === 'arch') - (y.b === 'arch') || far(y) - far(x) || y.t - x.t); const x = g[0]; if (g.length === 1) return x;
  g.slice(1).forEach(q => { Object.entries(q.s).forEach(([k, d]) => { if (!x.s[k] || d < x.s[k]) x.s[k] = d; }); x.notes += q.notes; });
  const was = new Set(); x.m = byTime(g.flatMap(q => q.m)).filter(q => { const k = q.ch + q.out + +q.t; return !was.has(k) && was.add(k); }); x.t = new Date(Math.min(...g.map(q => q.t))); return x;
});

async function load() {
  const half = 180 * 864e5; // the calendars can page six months each way
  const [LD, OP, AU, TS, AC, NU, SM, MR, DA, RF, BC, JF, FS, TH, CF, DC, FD, HT, ST, PC] = await Promise.all([
    get('prephub_leads', 'id,first_name,last_name,email,phone,city,zip,credit_score,home_price,estimated_dpa,focus_areas,nurture_state,nurture_track,assessment,initial_readiness_score,current_readiness_score,created_at,claimed_at,dpa_entered_at,household_income'),
    get('lead_operations', 'lead_id,app_started,application_submitted_at,preapproval_received,archived_at,deleted_at,updated_at,pipeline_stage,transaction_workflow'),
    get('prephub_audit_leads', 'lead_id,activity'),
    get('preparation_tasks', 'lead_id,task_key,completed,completed_at'),
    rpc('manager_motherboard_activity').catch(e => { console.warn('CreditLeve activity unavailable:', e.message); return null; }),
    rpc('manager_prephub_numbers').then(v => Array.isArray(v) ? v : []),
    get('lead_communications', 'lead_id,channel,direction,occurred_at,status,template_key,queue:metadata->>sms_queue', q => q.in('channel', ['sms', 'email', 'call'])),
    rpc('manager_creditleve_mirror').catch(() => null),
    rpc('manager_daisy_activity').catch(() => null),
    rpc('manager_report_facts').catch(e => { console.warn('Sign-ins unavailable:', e.message); return null; }),
    rpc('manager_booked_calls', { p_from: new Date(Date.now() - half).toISOString(), p_to: new Date(Date.now() + half).toISOString() }).catch(e => { console.warn('Booked calls unavailable:', e.message); return null; }),
    rpc('manager_journey_facts').catch(e => { console.warn('Journey steps unavailable:', e.message); return null; }),
    rpc('manager_form_started').catch(e => { console.warn('Unfinished forms unavailable:', e.message); return null; }),
    rpc('manager_tax_help').catch(e => { console.warn('Tax help requests unavailable:', e.message); return null; }),
    rpc('manager_prephub_files').catch(e => { console.warn('Client files unavailable:', e.message); return null; }),
    rpc('manager_daisy_calendar').catch(e => { console.warn('Daisy’s calendar unavailable:', e.message); return null; }),
    rpc('manager_first_days').catch(e => { console.warn('First days unavailable:', e.message); return null; }),
    rpc('manager_home_track').catch(e => { console.warn('Lead to closing unavailable:', e.message); return null; }),
    rpc('manager_step_tracking').catch(e => { console.warn('Step tracking unavailable:', e.message); return null; }),
    rpc('manager_prep_calls').catch(e => { console.warn('Daisy’s PREPHUB calls unavailable:', e.message); return null; }),
  ]);
  UNDONE = FS; REFS = TH; DCAL = DC; YOURS = Array.isArray(FD) ? FD : []; RD.set(HT); TRACK = Array.isArray(ST) ? ST : null; PREP = PC;
  BK = BC && { realtors: BC.realtors || [], calls: (BC.calls || []).map(c => { const city = cap(c.city).replace(/ (Florida|Georgia|Ga|Fl)$/i, ''), st = c.st || ''; return { ...c, name: cap(c.name), city, st, area: st === 'GA' ? 'Georgia' : st === 'FL' ? (Object.keys(AR).find(q => AR[q].test(city.toLowerCase())) || 'Other Florida') : '' }; }) };
  const op = {}, au = {}, ts = {}, CL = {}, nu = {}, sm = {}; linked = !!AC;
  OP.forEach(x => op[x.lead_id] = x); AU.forEach(x => au[x.lead_id] = x.activity || {});
  TS.forEach(x => { if (x.completed) (ts[x.lead_id] ||= {})[x.task_key] = x.completed_at; });
  NU.forEach(x => nu[x.id] = x.actions || {});
  Object.entries(RF?.steps || {}).forEach(([id, a]) => { nu[id] ||= a; }); // archived people keep the steps they took
  const cm = {}, up = {}; PULSE = {};
  const beat = (k, t) => { if (t && !(PULSE[k] >= t)) PULSE[k] = t; };
  (MR || []).forEach(m => { if (m.tax_docs?.length) up[m.id] = m.tax_docs; });
  const hand = new Set(DA?.hand || []);
  SM.forEach(x => {
    if (DA && x.template_key === 'daisy_manager_call') return; // counted from Daisy's own call log below
    if (['canceled', 'failed'].includes(x.status) || x.template_key === 'prephub_sms_owner_forward') return;
    const t = new Date(x.occurred_at), out = x.direction === 'outbound'; if (out) beat(x.channel === 'call' ? 'daisy' : hand.has(x.queue) ? 'hand' : x.channel, t); (cm[x.lead_id] ||= []).push({ ch: x.channel, key: x.template_key || '', st: x.status, out, t, auto: out && !hand.has(x.queue),
      hit: !out || (x.channel === 'email' && ['opened', 'clicked'].includes(x.status)) || (x.channel === 'call' && x.status === 'answered') });
    if (x.channel === 'sms' && out) (sm[x.lead_id] ||= []).push(t);
  });
  (DA?.calls || []).forEach(c => { const t = new Date(c.at); beat('daisy', t); (cm[c.id] ||= []).push({ ch: 'call', key: 'daisy_call', out: true, auto: true, hit: !!c.ok, t }); });
  const D = v => v ? new Date(v) : null;
  (AC || []).forEach(a => CL[a.id] = { ...a, bks: a.bks || (a.bk ? [a.bk] : []), txs: a.txs || (a.tx ? Array(a.tn || 1).fill(a.tx) : []) });
  const L = (...v) => v.flat().filter(Boolean).map(q => q instanceof Date ? q : new Date(/^\d{4}-\d\d-\d\d$/.test(q) ? q + 'T12:00:00' : q));
  asOf = new Date(); mid = dayStart(asOf);
  // How many days back each choice starts. Months are real calendar months.
  // The Call journey uses the same list, so every page means the same days.
  PER = Object.fromEntries(SPANS.map(([v, t]) => [t, Math.round((mid - range(v, +asOf)[0]) / 864e5)]));
  // No state and no zip on the form (Instagram leads): use the state CreditLeve has for them.
  const crmState = {}, crmArc = {}, own = new Set(); (MR || []).forEach(m => { if (m.id && m.st) crmState[m.id] = m.st; if (m.id && m.sec === 'archive' && m.archived_at) crmArc[m.id] = m.archived_at; });
  P = LD.filter(l => {
    const a = l.assessment || {}, real = !/drtglobal/i.test(l.email || '') && !a.test_cohort && !(a.owner_test && a.owner_test !== 'false') && a.is_test !== true
      && !/^(test|release)$/i.test((l.first_name || '').trim()) && !/^testprep/i.test(l.last_name || '') && a.source !== 'Release QA';
    if (!real) own.add(l.id);
    return real && !op[l.id]?.deleted_at;
  }).map(l => {
    const o = op[l.id] || {}, a = au[l.id] || {}, c = CL[l.id] || {}, k = ts[l.id] || {}, f = l.focus_areas || [], z = String(l.zip || '');
    const st = /^3[2-4]/.test(z) ? 'FL' : l.nurture_state || l.assessment?.state || (/^(30|31|398|399)/.test(z) ? 'GA' : z ? '' : crmState[l.id] || '');
    const city = cap(l.city).replace(/ (Florida|Georgia|Ga|Fl)$/i, ''), did = (...n) => n.flatMap(q => nu[l.id]?.[q]?.days || []), j = JF?.people?.[l.id] || {};
    // Every step keeps the dates it happened, so each number can follow the chosen days.
    const e = {
      bk: L(c.bks, did(13)), pu: L(c.pu), rc: L(c.rc, j.report), rv: L(c.rv, j.review), pa: L(j.path), pd: L(c.pd), lg: L(l.claimed_at, a.login_or_claim_at, a.last_prephub_visit_at, did(9), RF?.signins?.[l.id]),
      ap: L(did(16)), sb: L(o.application_submitted_at), lc: L(did(14, 17)), la: L(did(19)), ac: L(did(18)), rp: L(did(3, 4, 5, 6, 7)),
      up: L(up[l.id]), dT: L(k.taxes || j.taxes), dI: L(k.dti || j.income), dJ: L(k.job || j.job),
    };
    if (!e.ap.length && o.app_started) e.ap = L(o.application_submitted_at || o.updated_at);
    if (!e.la.length && o.preapproval_received) e.la = L(o.updated_at);
    e.ct = [...e.pu, ...e.lg, ...e.lc, ...L(did(6, 7))];
    const x = {
      id: l.id, n: cap(l.first_name) + ' ' + cap(l.last_name), em: (l.email || '').toLowerCase(), ph: String(l.phone || '').replace(/\D/g, '').slice(-10), st, city,
      area: st === 'GA' ? 'Georgia' : st === 'FL' ? (Object.keys(AR).find(q => AR[q].test(city.toLowerCase())) || 'Other Florida') : '',
      t: new Date(l.created_at), arc: !!o.archived_at, arcAt: L(o.archived_at, o.archived_at && crmArc[l.id]).sort((q, w) => q - w)[0] || null, C: f.includes('credit'), I: f.includes('dti'), J: f.some(q => /^(job|employment)/.test(q)), T: f.some(q => /^tax/.test(q)),
      src: sourceOf(l.assessment), as: l.assessment, sc: l.current_readiness_score, s0: l.initial_readiness_score ?? 100, txt: l.assessment?.sms_consent?.opted_in === true, hp: l.home_price || 0, d: l.estimated_dpa || 0, cr: l.credit_score || 0, inc: l.household_income || 0, stg: o.pipeline_stage, wf: o.transaction_workflow || {}, nx: D(c.nx), stop: j.stop === 'STOP' ? D(j.stop_at) : null, ask: D(j.asked), th: D(TH?.asked?.[l.id]), ref: (TH?.sent || []).filter(q => q.id === l.id), e, m: cm[l.id] || [], tx: [...L(c.txs), ...(sm[l.id] || [])],
    };
    Object.keys(e).forEach(q => x[q] = e[q].length > 0);
    x.R = x.I || x.J; x.D = l.nurture_track === 'dpa' || (x.ap && !(x.C || x.R || x.T)); x.ok = x.ct;
    x.in = x.D && l.dpa_entered_at ? new Date(l.dpa_entered_at) : x.t;
    x.last = new Date(Math.max(x.t, x.in, ...Object.values(e).flat(), ...x.tx));
    return x;
  });
  P = onePerson(P);
  P.forEach(x => { if (!x.nx) { const m = P.find(y => y !== x && y.em && y.em === x.em && y.nx); if (m) x.nx = m.nx; } });
  P.forEach(x => beat('leads', x.t));
  // One person can have more than one form; the furthest along file is theirs.
  P.forEach(x => { x.f = x.ids.map(i => CF?.[i] && { ...CF[i], lead: i }).filter(Boolean).sort((p, q) => q.done - p.done)[0] || null; });
  const byId = new Map(P.flatMap(x => x.ids.map(i => [i, x])));
  CV = MR && MR.filter(m => !/^test\b/i.test(m.name || '') && !own.has(m.id)).map(m => {
    const x = byId.get(m.id), city = x?.city || cap(m.city), s = {}, st = x ? x.st : m.st || '';
    Object.entries(m.steps || {}).forEach(([k, v]) => { s[k] = new Date(v); });
    // A report cannot be collected without a pickup and a link, so a later step fills in any earlier one that was never marked.
    ['Payment', 'Report reviewed', 'Report collected', 'Link sent', 'Picked up'].reduce((next, k) => s[k] || (next ? (s[k] = new Date(next - 1)) : null), null);
    return { id: m.id, wid: m.wid, n: x?.n || cap(m.name), ph: x?.ph || String(m.phone || '').replace(/\D/g, '').slice(-10), city, st, inc: x?.inc || 0, nx: x?.nx, arcAt: x?.arcAt || D(m.archived_at) || null, cr: m.score || x?.cr || 0, notes: m.notes || 0, t: new Date(m.at), t0: x?.t, s,
      m: [...(cm[m.id] || []), ...[['calls', 'call', true, false], ['answered', 'call', true, true], ['texts', 'sms', true, false], ['replies', 'sms', false, true]].flatMap(([k, ch, out, hit]) => (m[k] || []).map(t => ({ ch, out, hit, auto: false, t: new Date(t) }))),
        // A pickup is proof of a call, even when the call itself was made from a personal phone and never logged.
        ...(s['Picked up'] && !m.answered?.length ? [{ ch: 'call', out: true, hit: true, auto: false, t: new Date(s['Picked up'] - 1) }] : [])].sort((a, b) => a.t - b.t),
      area: x?.area || (st === 'GA' ? 'Georgia' : st === 'FL' ? (Object.keys(AR).find(q => AR[q].test(city.toLowerCase())) || 'Other Florida') : ''),
      b: m.sec === 'dpa' ? 'ready' : s['Payment'] ? (s['DPA ready'] ? 'handoff' : 'closed') : s['Report collected'] ? 'proc' : s['Picked up'] ? 'eng' : m.sec === 'archive' ? 'arch' : 'new' };
  });
  if (CV) CV = oneClient(CV);
  P.forEach(x => { x.dC = L(x.ids.map(i => ts[i]?.credit || JF?.people?.[i]?.credit)); });
  // rB: booked with a realtor, on the day of the meeting, or now when it is still ahead.
  const rb = {};
  (BK?.calls || []).forEach(c => { const ph = String(c.phone || '').replace(/\D/g, '').slice(-10); if (c.hub === 'realtor' && c.kind === 'booked' && ph.length === 10) (rb[ph] ||= []).push(new Date(Math.min(new Date(c.at), asOf))); });
  P.forEach(x => { x.rB = rb[x.ph] || []; });
  (CV || []).forEach(c => { const x = byId.get(c.id); if (x) x.m = c.m; c.m.forEach(q => { if (q.out && !q.auto && q.ch !== 'email') beat('hand', q.t); }); Object.values(c.s).forEach(d => beat('hand', d)); });
  window.mbAsked = () => (JF?.asked || []).map(a => ({ ...a, ph: String(a.ph || '').replace(/\D/g, '').slice(-10), t: new Date(a.t) }));
  window.mbDays = v => { if (v && v !== F.cur) { F.cur = v; all(); } return F.cur; };
  window.mbPeople = () => P; window.dispatchEvent(new Event('mb-people')); // the Call journey counts its goals from the same people
}

const FROM = () => { const d = new Date(mid); d.setDate(d.getDate() - PER[F.cur]); return d; };
// Every choice runs through right now except Yesterday, which stops at midnight.
const STOP = () => F.cur === 'Yesterday' ? mid : new Date(8e15);
const inT = d => d && d >= FROM() && d < STOP();
const PAST = () => F.cur === 'Today' || F.cur === 'Yesterday' ? F.cur : 'Past ' + F.cur.replace(/^1 /, '');
const ck = s => String(s || '').toLowerCase().replace(/^debart$/, 'debary').replace(/\bsaint\b/g, 'st').replace(/[^a-z]/g, '');
const stOf = l => l === 'All states' ? l : l === 'Georgia' || l.startsWith('g:') ? 'Georgia' : 'All Florida';
const inL = (x, l = F.loc) => l.startsWith('g:') ? x.st === 'GA' && ck(x.city) === ck(l.slice(2)) : l.startsWith('c:') ? x.st === 'FL' && ck(x.city) === ck(l.slice(2)) : l === 'All states' || (l === 'All Florida' ? x.st === 'FL' : x.area === l);
// New means the day the lead came in. The top of every page, the menus, the badges and the map all use this one rule.
const born = x => inT(x.t0 || x.t);
const came = x => inT(x.D ? x.in : x.t), has = (x, k) => x.e[k].some(inT);
// A person belongs to the chosen days if they came in or did something in them.
// Archived follows the day someone was archived, not the day they came in: anyone archived before the chosen days is already gone.
// Someone archived after the chosen days was still open during them.
const isArc = x => x.arc && x.arcAt < STOP(), shelved = x => x.arc && inT(x.arcAt), live = x => !isArc(x) && inW(x), counted = x => live(x) || shelved(x) || on(x);
const pool = f => P.filter(x => inL(x) && f(x) && counted(x));
const sel = () => P.filter(x => inL(x) && (came(x) || Object.keys(x.e).some(k => has(x, k))));
const days = d => Math.ceil((mid - d) / 864e5), noon = d => new Date(+d + 432e5); // noon has the same date in either time zone
const ago = d => { const n = days(d); return n <= 0 ? 'Today' : n === 1 ? 'Yesterday' : n + ' days ago'; };
const pct = (a, b) => b ? Math.round(a / b * 100) : 0;
const M = n => n >= 1e6 ? '$' + (n / 1e6).toFixed(2) + 'M' : n ? '$' + Math.round(n / 1e3) + 'K' : '$0';
const tm = d => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const arrived = d => (days(d) < 2 ? ago(d).toLowerCase() : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })) + ', ' + tm(d);
const when = d => { const n = -days(d); return (n === 0 ? 'today' : n === 1 ? 'tomorrow' : d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })) + ', ' + tm(d); };
const stale = x => (Date.now() - x.last) / 864e5 > 3;
const next = (x, k) => {
  if (x.nx) return ['Call ' + when(x.nx), 0];
  if (k === 'D') return x.ac ? ['Under contract next', 0] : x.la ? ['Agent Connect', 1] : x.lc ? ['Get lender approval', 1] : x.sb ? ['Live call about the application', 1] : x.ap ? ['Call, help finish application', 1] : ['Call, start application', 1];
  if (!x.ok) return [x.bk ? 'Rebook the call' : 'First live call', 1];
  const c = x.pd ? ['Work the file', 0] : x.rv ? ['Close the sale', 0] : x.rc ? ['Review credit report', 0] : ['Collect credit report', 0];
  const t = x.dT ? ['Taxes done', 0] : ['Get tax returns uploaded', 0], r = x.I && !x.dI ? ['Go over income and debts', 0] : x.J && !x.dJ ? ['Go over work history', 0] : ['Income done', 0];
  return k === 'C' ? c : k === 'T' ? t : k === 'R' ? r : x.C ? c : x.R ? r : x.T ? t : ['Finish the readiness form', 0];
};
const TK = { C: ['Came in', 'Picked up', 'Report collected', 'Report reviewed', 'Paid'], T: ['Came in', 'Contacted', 'Taxes done'], R: ['Came in', 'Contacted', 'Income + job history done'], P: ['Came in', 'Contacted', 'Working in PREPHUB', '100% ready'], D: ['Ready', 'App started', 'App submitted', 'Live call', 'Lender approval', 'Agent Connect'] };
const rDone = x => (!x.I || x.dI) && (!x.J || x.dJ);
const stp = (x, k) => k === 'C' ? (x.pd ? 4 : x.rv ? 3 : x.rc ? 2 : x.pu ? 1 : 0) : k === 'D' ? (x.ac ? 5 : x.la ? 4 : x.lc ? 3 : x.sb ? 2 : x.ap ? 1 : 0) : k === 'P' ? (x.lg ? 2 : x.ok ? 1 : 0) : (k === 'T' ? x.dT : rDone(x)) ? 2 : x.ok ? 1 : 0;

const ring = p => {
  const r = H('div', 'rg');
  r.innerHTML = '<svg width="68" height="68"><circle cx="34" cy="34" r="30"/><circle class="z" cx="34" cy="34" r="30" stroke-dasharray="188.5" stroke-dashoffset="188.5"/></svg>';
  if (!p) r.querySelector('.z').style.stroke = 'transparent';
  r.dataset.o = 188.5 * (1 - p / 100); r.append(H('b', '', p + '%')); return r;
};
// Credit and Income work the strongest files first: highest household income at the top.
const HIGH = 70000, byIncome = k => k === 'C' || k === 'R';
const opens = (el, x) => { el.classList.add('who'); el.tabIndex = 0; el.setAttribute('role', 'button'); el.setAttribute('aria-label', 'Open ' + x.n + '’s file'); el.onclick = () => jump(x); el.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); jump(x); } }; };
const row = (x, k) => {
  const nm = H('div', '', H('strong', '', on(x) ? lamp(1) : null, x.n), on(x) ? H('em', 'red', spot(x)) : null, H('em', '', (x.city || 'No city') + ' · came in ' + arrived(x.t)));
  opens(nm, x);
  const a = H('a', '', x.ph ? '(' + x.ph.slice(0, 3) + ') ' + x.ph.slice(3, 6) + '-' + x.ph.slice(6) : 'No phone'); if (x.ph) a.href = 'tel:+1' + x.ph;
  let need;
  if (k === 'D') need = H('div', '', x.hp ? M(x.hp) : 'No price', H('br'), H('em', '', x.cr ? 'Credit ' + x.cr : ''));
  else { need = H('div', 'ab'); [['C', 'Credit'], ['I', 'Income & debts'], ['J', 'Job history'], ['T', 'Taxes']].forEach(([q, t]) => { if (x[q]) { const u = H('u', '', q); u.title = t; need.append(u); } }); }
  if (byIncome(k)) need = H('div', '', H('strong', '', x.inc ? M(x.inc) : 'No income'), x.inc >= HIGH ? H('em', 'red', 'High income') : null, need);
  const tr = H('div', 'tr'), s = stp(x, k);
  TK[k].forEach((q, i) => { if (i) tr.append(H('hr', i <= s ? 'on' : '')); const d = H('s', i < s ? 'on' : i === s ? 'now' : ''); d.title = q; tr.append(d); });
  const lm = H('div', '', ago(x.last)); if (!x.arc && stale(x)) lm.append(H('strong', 'red', 'Stalled'));
  const [nt, rd] = x.arc ? ['Archived', 0] : next(x, k);
  const line = H('div', 'pr' + (on(x) ? ' lit' : ''), nm, H('div', '', a), need, tr, lm, H('div', 'nx' + (rd ? ' red' : ''), nt)); line.dataset.person = x.id; return line;
};
const opened = new Set();
const FILES = clientFiles({ H, btn, ring, opened, pull: async (lead, on) => ({ ...await rpc('manager_credit_pulled', { p_lead: lead, p_on: on }), lead }) });
// Tap any "active now": a glass screen with the people who are on, a call button each, and a jump to their row.
const GLASS = H('dialog', 'liveBox'); let liveList = null;
const tel = v => '(' + v.slice(0, 3) + ') ' + v.slice(3, 6) + '-' + v.slice(6);
// A name opens that person's full file. If the file can't open, go to their row.
const jump = async x => {
  GLASS.close();
  try { if (await window.openClientFile?.(x.id)) return; } catch (e) { console.warn('File unavailable:', e.message); }
  const find = () => document.querySelector('.view.active .mbx [data-person="' + x.id + '"]'), go = () => {
    const r = find(); if (!r) return; const g = r.closest('.gp'); if (g && !g.classList.contains('open')) g.querySelector('button').click();
    r.scrollIntoView({ block: 'center', behavior: 'smooth' }); r.classList.add('found'); setTimeout(() => r.classList.remove('found'), 2600);
  };
  if (find()) go(); else { nav(x.D ? 'crm' : 'prephub').click(); setTimeout(go, 250); }
};
const paintLive = () => {
  const seen = new Set(), a = liveList.filter(on).map(x => P.find(q => q.ids.includes(x.id)) || x).filter(x => !seen.has(x.id) && seen.add(x.id)), shut = btn('lx', '✕'); shut.setAttribute('aria-label', 'Close'); shut.onclick = () => GLASS.close();
  GLASS.replaceChildren(H('div', 'mbx', H('header', '', lamp(a.length), H('h3', '', a.length + ' active now'), shut),
    ...(a.length ? a.map(x => {
      const who = btn('lw', H('strong', '', x.n), H('em', 'at', spot(x)), H('em', '', (x.city || 'No city') + ' · came in ' + arrived(x.t) + (x.e ? ' · next: ' + next(x, x.D ? 'D' : 'P')[0] : ''))); who.onclick = () => jump(x);
      const call = H('a', 'lc', x.ph ? 'Call ' + tel(x.ph) : 'No phone'); if (x.ph) call.href = 'tel:+1' + x.ph;
      return H('div', 'lp', who, call);
    }) : [H('p', 'note', liveOk ? 'Nobody is on right now.' : 'Live status is not connecting right now.')])));
};
const showLive = a => { liveList = a; paintLive(); if (!GLASS.isConnected) document.body.append(GLASS); if (!GLASS.open) GLASS.showModal(); };
GLASS.onclick = e => { if (e.target === GLASS) GLASS.close(); };
const liveTag = rows => { const n = onNow(rows); if (!n) return null; const t = H('span', 'nowon tap', lamp(1), n + ' active now'); t.onclick = e => { e.stopPropagation(); showLive(rows); }; return t; };
// People can be in a section because something happened with them, not because they are new. Say so.
const older = (rows, did) => { const n = rows.filter(x => !born(x)).length; return n ? (n === rows.length ? '' : n + ' ') + 'came in earlier, ' + did + ' ' + (PER[F.cur] < 2 ? F.cur.toLowerCase() : 'in this time frame') + ' · ' : ''; };
const group = (id, t, note, rows, k, right, sub) => {
  const mx = TK[k].length - 1, g = H('div', 'card gp' + (sub ? ' sub' : '') + (opened.has(id) ? ' open' : ''));
  const b = btn('', ring(pct(rows.reduce((q, x) => q + stp(x, k), 0), rows.length * mx)), H('div', '', H('h3', '', t), H('p', '', rows.length + (rows.length === 1 ? ' person' : ' people') + ' · ' + older(rows, rows.length && rows.every(isArc) ? 'archived' : 'active') + note)), H('div', 'r', liveTag(rows), right || ''), H('span', 'ch', '⌄'));
  b.setAttribute('aria-expanded', opened.has(id));
  b.onclick = () => { const on = g.classList.toggle('open'); opened[on ? 'add' : 'delete'](id); b.setAttribute('aria-expanded', on); };
  const bd = H('div', 'bd', H('div', 'pr hd', ...[k === 'D' ? 'Buyer' : 'Person', 'Tap to call', k === 'D' ? 'Home price' : byIncome(k) ? 'Income' : 'Needs', TK[k][0] + ' → ' + TK[k][mx], 'Last move', 'Next step'].map(q => H('span', '', q))));
  [...rows].sort((a, c) => on(c) - on(a) || (byIncome(k) ? c.inc - a.inc : 0) || c.t - a.t).forEach(x => bd.append(row(x, k)));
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
const bar = (t, f = () => 1, inWin = born, src = P) => {
  const s0 = H('select'), s1 = H('select'), s2 = H('select'), state = stOf(F.loc); s0.setAttribute('aria-label', 'State'); s1.setAttribute('aria-label', 'City'); s2.setAttribute('aria-label', 'Time');
  const count = v => src.filter(x => f(x) && inL(x, v) && inWin(x)).length;
  const ad = (g, v, t, n = count(v)) => { const e = H('option', '', n === null ? t : t + ' (' + n + ')'); e.value = v; e.selected = v === F.loc; g.append(e); };
  const og = t => { const g = H('optgroup'); g.label = t; s1.append(g); return g; };
  [['All Florida', 'Florida'], ['All states', 'All states']].forEach(([v, t]) => { ad(s0, v, t); s0.lastChild.selected = v === state; });
  if (state === 'All Florida') {
  ad(s1, 'All Florida', 'All cities');
  const has = FLC.map(n => [n, count('c:' + n)]).filter(q => q[1]).sort((a, b) => b[1] - a[1]), hs = new Set(has.map(q => q[0]));
  const g1 = og('Cities with clients'); has.forEach(q => ad(g1, 'c:' + q[0], q[0], q[1]));
  const g2 = og('Areas'); [...Object.keys(AR), 'Other Florida'].forEach(n => ad(g2, n, n));
  const g3 = og('All other Florida cities'); FLC.forEach(n => { if (!hs.has(n)) ad(g3, 'c:' + n, n, null); });
  }
  Object.keys(PER).forEach(o => { const e = H('option', '', o); e.value = o; e.selected = o === F.cur; s2.append(e); });
  s0.onchange = () => { F.loc = s0.value; all(); };
  s1.onchange = () => { F.loc = s1.value; all(); }; s2.onchange = () => { F.cur = s2.value; all(); window.dispatchEvent(new Event('mb-people')); };
  return H('div', 'bar', t ? H('h2', '', t) : null, H('span', 'dt', noon(mid).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })), s0, state === 'All states' ? null : s1, s2);
};
const note = f => {
  const tot = P.filter(x => !x.arc && f(x)).length, sh = sel().filter(x => !x.arc && f(x)).length;
  const n = H('p', 'note', 'Showing ' + sh + ' of ' + tot + ' open · as of ' + tm(asOf) + (linked ? '' : ' · CreditLeve activity is not connecting right now'));
  const w = P.filter(x => inL(x) && f(x) && on(x)).length;
  const who = P.filter(x => inL(x) && f(x)), tag = btn('nowon', lamp(w), H('b', '', liveOk ? w : '–'), ' active now' + (GUESTS ? ' · ' + GUESTS + (GUESTS === 1 ? ' visitor' : ' visitors') + ' on the website we can’t name yet' : '')); tag.onclick = () => showLive(who); n.prepend(tag, H('br'));
  return n;
};
const tiles = a => { const t = H('div', 'tiles'); a.forEach(([l, v]) => t.append(H('div', '', H('b', '', v), H('small', '', l)))); return t; };
// Where they went, as a tree. After the pre-approval it runs in order: realtor, showings, contract, escrow deposit, then the inspection, title and insurance together. The appraisal follows the inspection, and everything meets at clear to close. PREPHUB opens into its departments.
const filled = (x, ...k) => k.some(q => x.wf[q] && !/^(—|-|no|none|pending|not .*|needed|select.*)$/i.test(String(x.wf[q]).trim()));
const CLOSE = { title: ['titlePhone', 'coordinateTitle', 'titleCommitmentReceived'], home: ['insurancePhone', 'callInsurance', 'insuranceAmount', 'insuranceBinderReceived'], look: ['inspectorPhone', 'callInspector', 'inspectionDate', 'inspectionResults'] };
let mapKey = '', mapCard = null;
// The drawing: hexagon chips on straight wires. A red dot with a tail of light runs from the top to the last place people have reached.
// The lender's pre-approval is the handoff to the realtor.
// Where each chip sits, [x, y, size], on a computer and on a phone. On a phone PREPHUB comes last, reached by a wire down the side.
const SPOTS = {
  wide: { 'Clients came in': [470, 70, 44], 'DPA Department': [250, 212, 39], PREPHUB: [748, 212, 39], 'Loan application': [250, 346, 33], Credit: [628, 346, 33], Taxes: [748, 346, 33], Income: [868, 346, 33], 'Credit repair': [628, 474, 26], 'Tax pro': [748, 474, 26], MortgageLeve: [868, 474, 26], Lender: [250, 510, 39], Realtor: [470, 748, 39], Showings: [470, 878, 33], Contract: [470, 1002, 33], 'Escrow deposit': [470, 1126, 33], 'Home inspector': [290, 1262, 33], 'Title company': [470, 1262, 33], 'Home insurance': [650, 1262, 33], Underwriting: [470, 1440, 33], Appraisal: [470, 1564, 33], 'More underwriting': [470, 1688, 33], 'Clear to close': [470, 1824, 39], Closed: [470, 1956, 33], box: [966, 2024] },
  tall: { 'Clients came in': [180, 56, 36], 'DPA Department': [122, 188, 32], 'Loan application': [122, 312, 24], Lender: [122, 436, 32], Realtor: [122, 560, 32], Showings: [122, 680, 24], Contract: [122, 792, 24], 'Escrow deposit': [122, 904, 24], 'Home inspector': [46, 1028, 24], 'Title company': [122, 1028, 24], 'Home insurance': [204, 1028, 24], Underwriting: [122, 1176, 24], Appraisal: [122, 1288, 24], 'More underwriting': [122, 1400, 24], 'Clear to close': [122, 1524, 32], Closed: [122, 1644, 24], PREPHUB: [180, 1812, 32], Credit: [70, 1940, 24], Taxes: [180, 1940, 24], Income: [290, 1940, 24], 'Credit repair': [70, 2064, 22], 'Tax pro': [180, 2064, 22], MortgageLeve: [290, 2064, 22], box: [360, 2156] },
};
const UNDER = ['Credit repair', 'Tax pro', 'MortgageLeve', 'Credit', 'Taxes', 'Income', 'Title company', 'Home insurance', 'Home inspector']; // name goes under the chip
const JOIN = ['Title company', 'Home insurance']; // these happen alongside the home inspector, and all three lead to underwriting
let navyN = 0; // each page keeps its own map, so each map needs its own fill id
// Small live lines under a chip: [heading, [[id, people reached, people there, word]...]]. Red until everyone has been reached.
const engLines = (x, y, [head, rows], phone) => { const gap = phone ? 16 : 18; return (head ? '<text class="eh" x="' + x + '" y="' + y + '">' + head + '</text>' : '') + rows.map(([id, n, all, word], i) => { const ly = y + gap * (i + 1), no = all === null ? n ? ' no' : '' : n < all ? ' no' : '';
  return '<g class="ew' + no + '" data-eng="' + id + '" tabindex="0" role="button" aria-label="' + (head ? head + ', ' : '') + n + (all === null ? '' : ' of ' + all) + ' ' + word + '"><rect x="' + x + '" y="' + (ly - gap + 4) + '" width="' + (phone ? 130 : 150) + '" height="' + gap + '"/><circle cx="' + (x + (head ? 13 : 3)) + '" cy="' + (ly - 4) + '" r="2.6"/><text x="' + (x + (head ? 21 : 10)) + '" y="' + ly + '"><tspan>' + n + (all === null ? '' : '/' + all) + '</tspan> ' + word + '</text></g>'; }).join(''); };
// Two tracks beside a step: engaged and not engaged. Each line is people it went to, out of people it should have gone to by now.
const trackLines = (x, y, lanes, phone) => { const gap = phone ? 15 : 18, wide = phone ? 86 : 150; return lanes.map((l, c) => { const lx = x + c * wide; return '<text class="eh" x="' + lx + '" y="' + y + '">' + l.name + ' ' + l.n + '</text>' + l.rows.map(([id, ok, all, word], i) => { const ly = y + gap * (i + 1);
  return '<g class="ew' + (!all ? ' off' : ok < all ? ' no' : '') + '" data-eng="' + id + '" tabindex="0" role="button" aria-label="' + l.name + ', ' + (all ? ok + ' of ' + all : 'no') + ' ' + word + '"><rect x="' + lx + '" y="' + (ly - gap + 4) + '" width="' + (wide - 6) + '" height="' + gap + '"/><circle cx="' + (lx + 3) + '" cy="' + (ly - 4) + '" r="2.6"/><text x="' + (lx + 10) + '" y="' + ly + '"><tspan>' + (all ? ok + '/' + all : 0) + '</tspan> ' + word + '</text></g>'; }).join('') + '<text class="es' + (l.bad ? ' no' : l.ok ? '' : ' off') + '" x="' + lx + '" y="' + (y + gap * 4) + '">' + l.say + '</text>'; }).join(''); };
const circuit = (tree, phone, eng = {}, crossed = 0, tracks = {}) => {
  const spot = SPOTS[phone ? 'tall' : 'wide'], navyId = 'chipNavy' + (++navyN), num = {}; let wires = '', lights = '', chips = '', turn = 0;
  const hex = (x, y, q) => Array.from({ length: 6 }, (_, i) => (x + q * Math.sin(i * Math.PI / 3)).toFixed(1) + ',' + (y - q * Math.cos(i * Math.PI / 3)).toFixed(1)).join(' ');
  const wire = (d, on) => { wires += '<path class="gl" d="' + d + '"/><path class="w' + (on ? '' : ' no') + '" d="' + d + '"/>'; };
  const leg = (x, y, kx, ky, m) => { const e = kx > x ? 12 : -12; return kx === x ? 'V' + ky : 'V' + (m - 12) + 'L' + (x + e) + ' ' + m + 'H' + (kx - e) + 'L' + kx + ' ' + (m + 12) + 'V' + ky; };
  const meet = spot.Underwriting, bend = meet[1] - meet[2] - 32;
  const walk = ([a, b, q, go, kids], trail, deep) => {
    const [x, y, rad] = spot[a], under = UNDER.includes(a), t = rad + (phone ? 11 : 13), two = phone && under ? a.split(' ') : [a]; num[a] = q;
    if (deep && q && !kids.some(k => k[2])) { const sec = 2.4 * deep + 1.2; for (let i = 0; i < 2; i++) { const d = 'dur="' + sec.toFixed(1) + 's" begin="-' + ((turn * 1.1 + i * sec / 2) % sec).toFixed(2) + 's" repeatCount="indefinite"', m = '<animateMotion path="' + trail + '" ' + d + '/>';
      lights += '<path class="tail" pathLength="100" stroke-dasharray="9 100" stroke-dashoffset="9" d="' + trail + '"><animate attributeName="stroke-dashoffset" from="9" to="-91" ' + d + '/></path><circle class="halo" r="9">' + m + '</circle><circle class="run" r="4.5">' + m + '</circle>'; } turn++; }
    kids.forEach(k => { const [kx, ky] = spot[k[0]], m = k[0] === 'Underwriting' ? bend : (y + ky) / 2 + 4;
      const path = phone && k[0] === 'PREPHUB' ? 'V115L192 127H334L346 139V' + (ky - 82) + 'L334 ' + (ky - 70) + 'H192L180 ' + (ky - 58) + 'V' + ky : leg(x, y, kx, ky, m);
      wire('M' + x + ' ' + y + path, k[2]); walk(k, (trail || 'M' + x + ' ' + y) + path, deep + 1); });
    const side = x + rad + (phone ? 18 : 24), low = y + rad + (phone ? 27 : 38);
    chips += '<g class="nd' + (q ? '' : ' z') + '"' + (go ? ' data-go="' + go + '" tabindex="0" role="button" aria-label="' + a + ', ' + q + '"' : '') + '><polygon class="pad" points="' + hex(x, y, rad + 15) + '"/><polygon class="edge" points="' + hex(x, y, rad + 9) + '"/><polygon class="core" points="' + hex(x, y, rad + 3) + '"/><path class="brk" d="' + [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => 'M' + (x + i * t) + ' ' + (y + j * (t - 11)) + 'V' + (y + j * t) + 'H' + (x + i * (t - 11))).join('') + '"/><text class="q" x="' + x + '" y="' + (y + rad * .28).toFixed(1) + '" font-size="' + (rad * .8).toFixed(1) + '">' + q + '</text>'
      + (under ? (!JOIN.includes(a) && !kids.length ? '' : '<rect class="lb" x="' + (x - (phone ? 31 : 62)) + '" y="' + (low - 15) + '" width="' + (phone ? 62 : 124) + '" height="' + (phone && two.length > 1 ? 36 : 21) + '" rx="8"/>') + two.map((w, i) => '<text class="a m" x="' + x + '" y="' + (low + i * 15) + '">' + w + '</text>').join('') + (b ? '<text class="b m' + (/didn/.test(b) ? ' hot' : '') + '" x="' + x + '" y="' + (low + two.length * 15 + 1) + '">' + esc(b) + '</text>' : '')
        : '<text class="a" x="' + side + '" y="' + (y + (b ? -1 : 5)) + '">' + a + '</text>' + (b ? '<text class="b' + (/waiting/.test(b) ? ' hot' : '') + '" x="' + side + '" y="' + (y + 17) + '">' + b + '</text>' : '')) + '</g>' + (eng[a] ? engLines(side, y + (b ? eng[a][0] ? 37 : 21 : 5), eng[a], phone) : '') + (tracks[a] ? trackLines(side, y + (b ? phone ? 37 : 39 : 5) + (eng[a] ? (phone ? 16 : 18) * eng[a][1].length + (phone ? 18 : 22) : 0), tracks[a], phone) : '');
  };
  walk(tree, '', 0);
  JOIN.forEach(a => { const [x, y] = spot[a]; wire('M' + x + ' ' + y + leg(x, y, meet[0], meet[1], bend), num[a] && num.Underwriting); });
  // Someone in PREPHUB can reach 100% and cross over to DPA Ready.
  const cross = phone ? 'M134 1812H17L5 1800V200L17 188H72' : 'M690 212H452', [tx, ty, by] = phone ? [68, 1800, 1830] : [572, 200, 231];
  wire(cross, crossed); if (crossed) lights += [9, 4.5].map(q => '<circle class="' + (q > 5 ? 'halo' : 'run') + '" r="' + q + '"><animateMotion path="' + cross + '" dur="' + (phone ? 9 : 3.2) + 's" repeatCount="indefinite"/></circle>').join('');
  chips += '<path class="brk" d="' + (phone ? 'M66 181L73 188L66 195' : 'M460 204L451 212L460 220') + '"/><text class="a m" x="' + tx + '" y="' + ty + '">Reaches 100%</text><text class="b m" x="' + tx + '" y="' + by + '">' + crossed + (phone ? ' moved up' : ' moved to DPA Ready') + '</text>';
  return '<svg class="' + (phone ? 'fun-p' : 'fun-w') + '" viewBox="0 0 ' + spot.box.join(' ') + '" style="--navy:url(#' + navyId + ') #021124" role="group" aria-label="Where they went"><defs><linearGradient id="' + navyId + '" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#17407A"/><stop offset=".55" stop-color="#021124"/></linearGradient></defs>' + wires + lights + chips + '</svg>';
};
// Welcome engagement: who at 100% has been called, texted and emailed. Tap a line to see each person.
const WELCOME = [['call', 'calls'], ['sms', 'texts'], ['email', 'emails']]; let dpaNow = [], prepNow = [];
const reached = (x, ch) => x.m.filter(q => q.ch === ch && q.out && !/fail|cancel|undeliver|bounce/i.test(q.st || ''));
// The words behind a line: the message as it reads today for this person.
let WORDS = null; const words = async () => WORDS ||= Promise.all([import('./dpa-readiness-templates.mjs?v=18'), import('./text-spacing.mjs'), import('./dpa-welcome-v2.mjs'), import('./first-text.mjs')]);
const message = async (x, ch) => {
  const [T, S, W, F1] = await words(), a = x.as || {}, u = 'https://www.dpahelpcenter.com/', f = x.n.split(' ')[0], short = T.savingsShort(a), high = T.priceHigh(a), k = short?.hold ? 'nosave' : high ? 'price' : 'ready';
  const c = { firstName: f, state: 'FL', address: '30 N Gould St, Ste R, Sheridan, WY 82801', unsubscribeUrl: u, applicationUrl: u, savingsUrl: u, bookUrl: u, short, high };
  if (ch === 'sms') return { text: S.spaceText(x.sc >= 100 ? T.renderCompactDpaReadinessSms(k, { firstName: f, applicationUrl: '[application link]', savingsUrl: '[savings link]', bookUrl: '[booking link]', high }) : F1.firstText(f, x.sc, 'FL', '[booking link]')) };
  if (x.sc >= 100) return T.renderDpaReadinessEmail(k, c);
  const loan = T.loanMatch(a); if (loan) return T.renderDpaReadinessEmail(loan.letter, { ...c, loan });
  const subject = f + ', your match plan is ready'; return { subject, ...W.renderWelcomeV2({ firstName: f, score: x.sc, state: 'FL', bookUrl: u, unsubscribeUrl: u, subject, nextStep: x.C ? 'credit' : x.I ? 'dti' : x.J ? 'job' : 'taxes' }) };
};
const glass = (title, ...rows) => { liveList = null; const shut = btn('lx', '✕'); shut.setAttribute('aria-label', 'Close'); shut.onclick = () => GLASS.close(); GLASS.replaceChildren(H('div', 'mbx', H('header', '', H('h3', '', title), shut), ...rows)); if (!GLASS.isConnected) document.body.append(GLASS); if (!GLASS.open) GLASS.showModal(); };
const personCard = (x, line, red, see) => {
  const at = H('em', 'at', line); if (!red) at.style.color = '#021124';
  const who = btn('lw', H('strong', '', x.n), at, H('em', '', (x.city || 'No city') + ' · came in ' + arrived(x.t))), box = H('div', 'lp'); who.onclick = () => jump(x);
  const call = H('a', 'lc', x.ph ? 'Call ' + tel(x.ph) : 'No phone'); if (x.ph) call.href = 'tel:+1' + x.ph; box.append(who, call);
  if (see) { const b = btn('ls', 'See the message'), slot = H('div', 'lm'); slot.hidden = true; b.onclick = async () => {
    if (!slot.hidden) { slot.hidden = true; b.textContent = 'See the message'; return; } slot.hidden = false; b.textContent = 'Hide the message';
    try { const m = await message(x, see); if (m.text && see === 'sms') slot.replaceChildren(H('div', 'sb', m.text)); else { const f = H('iframe'); f.setAttribute('sandbox', ''); f.title = m.subject; f.srcdoc = m.html; slot.replaceChildren(H('strong', '', m.subject), f); } } catch (e) { slot.replaceChildren(H('p', 'note', 'The message could not be shown.')); console.warn(e.message); } }; box.append(b, slot); }
  return box;
};
const showWelcome = id => {
  if (id === 'started') { const go = x => x.ap || x.sb || x.la; return glass(dpaNow.filter(go).length + ' of ' + dpaNow.length + ' started', ...(dpaNow.length ? dpaNow.map(x => personCard(x, x.sb ? 'Application submitted' : go(x) ? 'Application started' : 'Not started yet', !go(x))) : [H('p', 'note', 'Nobody at 100% in this window.')])); }
  const prep = id.startsWith('P:'), ch = prep ? id.slice(2) : id, people = prep ? prepNow : dpaNow, word = WELCOME.find(q => q[0] === ch)[1], n = people.filter(x => reached(x, ch).length).length;
  const said = x => ch === 'email' ? 'No email yet' : !x.txt ? 'Hasn’t agreed to calls and texts' : ch === 'call' && x.as?.savings_range === '0' ? 'No call: $0 saved' : ch === 'call' ? 'Not called yet' : 'No text yet';
  glass(n + ' of ' + people.length + ' ' + word, ...(people.length ? people.map(x => { const q = reached(x, ch)[0]; return personCard(x, q ? cap(q.st || 'sent') + ' · ' + arrived(q.t) : said(x), !q, ch === 'call' ? null : ch); }) : [H('p', 'note', 'Nobody here in this window.')]));
};
// The two tracks on Loan application and Lender: who is on each one now, and whether their calls, texts and emails really went out.
let TRACK = null; const AT = { 'Loan application': [1, 2, 3, 4], Lender: [5] }, BAD = /fail|undeliver|bounce/i, CH = { call: 'call', sms: 'text', email: 'email' };
const sayKey = k => { const q = k.replace(/^(home_|first_days_|prephub_dpa_journey_)/, '').split(':')[0], d = q.match(/^application_(start|open)_(\d+)d$/); return d ? 'Day ' + d[2] + (d[1] === 'open' ? ', not finished' : ', not started')
  : /^check_in/.test(q) ? 'Monthly check in' : { ready: '100% ready', missed: 'Missed call', day2: 'Day 2', day3: 'Day 3', back: 'Missed call back', done: 'Application finished', donebooked: 'Application finished', application_submitted: 'We got your application', workshop_watched: 'Watched the workshop', workshop_unwatched_24h: 'Watch the workshop', first: 'Welcome call', booked: 'booked with a specialist', dpa_welcome_call: 'Daisy’s call', dpa_welcome_call_link: 'Application link', daisy_booking_link: 'Booking link', daisy_callback_confirmation: 'Call back time' }[q] || SENT_AS[q] || 'Follow-up'; };
const onTrack = (a, lane) => { const by = Object.fromEntries((TRACK || []).map(t => [t.id, t])); return RD.at().filter(q => by[q.id] && !by[q.id].stop && (a === 'Lender' ? q.pushed && Date.now() - new Date(q.pushed) < 2592e6 || q.step === 5 : AT[a].includes(q.step))).filter(q => (a === 'Lender' && q.pushed ? 'yes' : { engaged: 'yes', quiet: 'no' }[q.lane] || 'hold') === lane)
  .map(q => ({ q, t: by[q.id], x: P.find(x => x.id === q.id || x.ids?.includes(q.id)) })).filter(r => r.x && inL(r.x)); };
// late: it should be out and it isn't, or the last one failed.
const wentOut = (t, ch) => { const sent = t.sent.filter(q => q.ch === ch), late = t.late.find(q => q.ch === ch), bad = !!late || !!sent[0] && BAD.test(sent[0].st || ''); return { sent, late, bad, ok: !bad && sent.length > 0 }; };
const tracksOf = a => { const held = onTrack(a, 'hold').length; return [['yes', 'Engaged'], ['no', a === 'Lender' ? 'Not moving' : 'Not engaged']].map(([lane, name]) => { const at = onTrack(a, lane), rows = WELCOME.map(([ch, word]) => { const w = at.map(r => wentOut(r.t, ch)), ok = w.filter(q => q.ok).length; return ['T:' + a + ':' + lane + ':' + ch, ok, ok + w.filter(q => q.bad).length, word]; });
  const ok = rows.reduce((n, r) => n + r[1], 0), bad = rows.reduce((n, r) => n + r[2] - r[1], 0); return { name, n: at.length, rows, ok, bad, say: (bad ? bad + ' didn’t go' : ok ? '✓ All went out' : at.length ? 'Nothing due yet' : 'Nobody here') + (lane === 'no' && held ? ' · ' + held + ' on hold' : '') }; }); };
const showTrack = id => { const [, a, lane, ch] = id.split(':'), at = onTrack(a, lane), word = CH[ch], name = lane === 'yes' ? 'Engaged' : a === 'Lender' ? 'Not moving' : 'Not engaged', when = v => new Date(v).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const line = ({ t }) => { const w = wentOut(t, ch), l = w.sent[0]; return w.late ? 'Should have gone out: ' + sayKey(w.late.k) : l ? sayKey(l.k) + ' · ' + (w.bad ? 'Didn’t go' : cap(l.st || 'sent')) + ' ' + when(l.at) + (w.sent.length > 1 ? ' · ' + w.sent.length + ' ' + word + 's so far' : '') : ch !== 'email' && !t.can[ch] ? 'Hasn’t agreed to ' + word + 's' : ch === 'email' && !t.can.email ? 'Emails are off for them' : 'No ' + word + ' due yet'; };
  const next = ({ t }) => t.next ? 'Next: ' + CH[t.next.ch] + ', ' + sayKey(t.next.k) + ' · ' + new Date(t.next.at).toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric' }) : 'Nothing scheduled';
  glass(a + ': ' + name + ', ' + word + 's', ...(at.length ? at.map(r => { const box = personCard(r.x, line(r), wentOut(r.t, ch).bad); box.querySelector('.lw').append(H('em', '', next(r))); return box; }) : [H('p', 'note', 'Nobody here right now.')]), trackPlan(AT[a], readySteps(), lane, word, { clean: cleanWords })); };
// Tap a step on the map: who is there now, then everything that goes out at that step.
const STEP_NO = { 'Loan application': 2, Lender: 5, Realtor: 6, Showings: 7, Contract: 8, 'Escrow deposit': 9, 'Home inspector': 10, 'Title company': 11, 'Home insurance': 12, Appraisal: 13, Underwriting: 14, 'More underwriting': 14, 'Clear to close': 15, Closed: 16 };
const showStep = n => glass('Step ' + shownNo(n) + ': ' + Object.keys(STEP_NO).find(k => STEP_NO[k] === n), RD.row(n), stepBody(n, readySteps(), { clean: cleanWords }));
const split = () => {
  const A = P.filter(x => inL(x) && inT(x.t)), d = A.filter(x => x.D), p = A.filter(x => !x.D), n = (a, f) => a.filter(f).length, w = k => x => filled(x, ...CLOSE[k]);
  const lender = x => x.la, realtor = x => x.ac || filled(x, 'realtorName', 'realtorPhone') || shown(x), loan = x => x.ap || x.sb || x.la;
  const wait = n(d, x => lender(x) && !realtor(x)), clear = x => /^(clear to close|closed date)$/i.test(x.stg || '') || /^yes$/i.test(x.wf.clearToClose || ''), done = x => /^closed date$/i.test(x.stg || '') || /^(funded|closed)$/i.test(x.wf.fundingStatus || '');
  // Underwriting starts, the appraisal comes in, then the file goes back to underwriting before clear to close.
  const loanAt = (x, q) => q.test(x.wf.loanStatus || ''), more = x => loanAt(x, /^approved$/i) || (loanAt(x, /^(underwriting|conditional approval)$/i) && /^(completed|waived)$/i.test(x.wf.appraisalStatus || '')) || clear(x);
  const price = x => /^(ordered|scheduled|completed|waived)$/i.test(x.wf.appraisalStatus || '') || more(x), under = x => loanAt(x, /^(underwriting|conditional approval)$/i) || price(x);
  // Someone further along has been through every step before it.
  const look = x => w('look')(x) || under(x), escrow = x => filled(x, 'earnestMoney') && !/^(not confirmed|instructions sent)$/i.test(x.wf.earnestMoney) || look(x) || w('title')(x) || w('home')(x);
  const deal = x => /^(under contract|clear to close|closed date)$/i.test(x.stg || '') || /^yes$/i.test(x.wf.executedContractReceived || '') || escrow(x), shown = x => /^(scheduled|complete)$/i.test(x.wf.showingStatus || '') || deal(x);
  // The person each referral goes to sits right under the section it came from.
  const got = k => x => x.ref.some(q => q.kind === k && q.status === 'sent'), lost = k => n(p, x => x.ref.some(q => q.kind === k && ['failed', 'uncertain'].includes(q.status))), who = k => lost(k) ? lost(k) + ' didn’t go' : REFS?.partners?.[k] || 'open spot';
  // [name, second line, people, page, children]
  const step = (name, sub, f, ...kids) => [name, sub, n(d, f), 'step:' + STEP_NO[name], kids];
  const tree = ['Clients came in', WIN(), A.length, '', [
    ['DPA Department', '100% ready', d.length, 'crm', [step('Loan application', '', loan, step('Lender', 'pre-approval', lender, step('Realtor', wait ? wait + ' waiting' : 'after approval', realtor, step('Showings', 'homes toured', shown, step('Contract', 'offer accepted', deal, step('Escrow deposit', 'usually due in 3 days', escrow,
      step('Home inspector', '', look, step('Underwriting', '', under, step('Appraisal', '', price, step('More underwriting', '', more, step('Clear to close', 'everything is in', clear, step('Closed', 'keys in hand', done)))))), step('Title company', '', w('title')), step('Home insurance', '', w('home'))))))))]],
    ['PREPHUB', 'under 100%', p.length, 'prephub', [['Credit', '', n(p, x => x.C), 'credit', [['Credit repair', who('credit'), n(p, got('credit')), 'credit', []]]], ['Taxes', '', n(p, x => x.T), 'tax', [['Tax pro', who('tax'), n(p, got('tax')), 'tax', []]]], ['Income', '', n(p, x => x.R), 'review', [['MortgageLeve', 'Doug calls', n(p, x => x.R), 'mortgageleve', []]]]]]]];
  const eng = { 'DPA Department': ['Welcome engagement', WELCOME.map(([ch, word]) => [ch, n(d, x => reached(x, ch).length), d.length, word])],
    PREPHUB: ['', [['P:sms', n(p, x => reached(x, 'sms').length), p.length, 'welcome texts'], ['P:email', n(p, x => reached(x, 'email').length), p.length, 'welcome emails']]],
    'Loan application': ['', [['started', n(d, loan), d.length, 'started']]] };
  const mu = p.filter(x => x.C + x.T + x.R > 1).length, crossed = n(d, x => x.s0 < 100 && x.sc >= 100), tracks = TRACK ? Object.fromEntries(Object.keys(AT).map(a => [a, tracksOf(a)])) : {}, key = JSON.stringify([tree, mu, eng, crossed, tracks]); dpaNow = d; prepNow = p;
  // Nothing moved: keep the same drawing so the lights run on without a jump.
  if (key === mapKey && mapCard?.closest('.view.active')) return mapCard;
  mapKey = key; const box = H('div', 'fun-s'); box.innerHTML = circuit(tree, false, eng, crossed, tracks) + circuit(tree, true, eng, crossed, tracks);
  box.querySelectorAll('[data-eng]').forEach(g => { const go = () => g.dataset.eng.startsWith('T:') ? showTrack(g.dataset.eng) : showWelcome(g.dataset.eng); g.onclick = go; g.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } }; });
  box.querySelectorAll('[data-go]').forEach(g => { const go = () => g.dataset.go.startsWith('step:') ? showStep(+g.dataset.go.slice(5)) : nav(g.dataset.go).click(); g.onclick = go; g.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } }; });
  return mapCard = H('div', 'card fun', H('h3', '', 'Where they went'), mu ? H('p', 'note', mu + ' need more than one department, so they count in each.') : null, box);
};

// Daisy's calendar: every call she has set, what kind it is, and how each one went.
let DCAL = null, PREP = null, YOURS = []; // YOURS: three days, no answer. A person calls these.
const yoursToCall = () => YOURS.map(q => ({ ...q, x: P.find(z => z.id === q.id || z.ids?.includes(q.id)) })).filter(q => q.x && inL(q.x));
const CALLS = { first: 'Welcome calls', retry: 'Second tries', callback: 'Call backs', prep: 'PREPHUB calls' }, CALLS1 = { first: 'Welcome call', booked: 'booked with a specialist', retry: 'Second try', callback: 'Call back', track: 'Next step call', prep: 'PREPHUB call' };
const HOW = { started: 'Opened the application', callback: 'Picked a call back time', finished: 'Finished the application', talked: 'Talked', transferred: 'Connected to a person', not_interested: 'Not interested', stopped: 'Asked us to stop', wrong_person: 'Wrong person', voicemail: 'Left a voicemail' };
const daisyCalendar = () => {
  const box = H('div', 'card rf dc', H('h3', '', 'Daisy’s calendar')); if (!DCAL) { box.append(H('p', 'note', 'Daisy’s calendar is not connecting right now.')); return box; }
  const next = DCAL.next.map(q => ({ ...q, at: new Date(q.at) })), done = DCAL.done.map(q => ({ ...q, at: new Date(q.at) })).filter(q => inT(q.at)), sum = H('div', 'rf-s'), when = d => d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }) + ', ' + tm(d);
  const real = done.filter(q => !q.test); sum.append(H('div', '', H('b', '', next.length), H('strong', '', 'Coming up'), H('small', '', next.length ? 'next: ' + when(next[0].at) : 'nothing set yet')), ...Object.entries(CALLS).map(([k, t]) => H('div', '', H('b', '', real.filter(q => q.kind === k).length), H('strong', '', t), H('small', '', 'made ' + WIN()))));
  const line = (q, how) => { const x = P.find(z => z.id === q.id || z.ids?.includes(q.id)), n = H('strong', '', (x?.n || q.name) + (q.test ? ' (test)' : '')); return H('div', '', n, H('span', '', (CALLS1[q.kind] || 'Call') + (q.why ? ': ' + q.why : '') + (q.note ? '. ' + q.note : '')), H('em', /^(no answer|didn)/.test(how) ? 'no' : '', how), H('time', '', when(q.at))); };
  box.append(sum, H('div', 'rf-l', ...next.map(q => line(q, q.text === 'sent' ? 'Confirmed by text' : q.text === 'failed' ? 'Text didn’t go' : 'Coming up')), ...done.slice(0, 40).map(q => line(q, HOW[q.how] || cap(q.how)))));
  const mine = yoursToCall(); if (mine.length) box.append(H('div', 'rf-l', ...mine.map(q => { const a = H('a', '', 'Call'); if (q.x.ph) a.href = 'tel:+1' + q.x.ph; return H('div', '', H('strong', '', q.x.n), H('span', '', q.why), H('em', '', 'Your call'), H('time', '', q.x.ph ? a : 'No phone')); })));
  if (!next.length && !done.length && !mine.length) box.append(H('p', 'note', 'Every call Daisy sets or makes shows here.')); if (DCAL.on === false) box.append(H('p', 'note', 'Daisy’s calls are off.')); return box;
};
// Who Daisy moved to DPA ready, and who is waiting for a credit repair partner.
const prepLists = () => {
  if (!PREP) return null; const box = H('div', 'card rf', H('h3', '', 'From Daisy’s calls')), when = d => new Date(d).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }), num = p => String(p || '').replace(/\D/g, '').slice(-10), dial = p => { const a = H('a', '', tel(num(p))); a.href = 'tel:+1' + num(p); return a; };
  const issue = { balances: 'high card balances', negatives: 'collections or negatives', both: 'balances and negatives', unsure: 'still finding out' };
  box.append(H('div', 'rf-s', H('div', '', H('b', '', PREP.ready.length), H('strong', '', 'DPA ready'), H('small', '', 'yours to call')), H('div', '', H('b', '', PREP.tank.length), H('strong', '', 'Credit referral tank'), H('small', '', 'waiting for a partner'))));
  const ready = PREP.ready.map(q => { const b = btn('', 'Called'); b.onclick = async () => { b.disabled = true; try { await rpc('manager_prep_called', { p_lead: q.id }); PREP.ready = PREP.ready.filter(z => z !== q); box.replaceWith(prepLists()); } catch (e) { console.warn(e.message); b.disabled = false; } };
    return H('div', '', H('strong', '', q.name), H('span', '', cap(q.why)), H('em', '', q.slot ? when(q.slot) + ', ' + tm(new Date(q.slot)) : 'No time set'), H('time', '', dial(q.phone), ' ', b)); });
  const tank = PREP.tank.map(q => H('div', '', H('strong', '', q.name), H('span', '', ['Credit ' + (q.score || 'not on file'), issue[q.issue]].filter(Boolean).join(', ')), H('em', '', 'Said yes ' + when(q.at)), H('time', '', dial(q.phone))));
  if (ready.length) box.append(H('p', 'note', 'DPA ready'), H('div', 'rf-l', ...ready)); if (tank.length) box.append(H('p', 'note', 'Credit referral tank'), H('div', 'rf-l', ...tank));
  if (!ready.length && !tank.length) box.append(H('p', 'note', 'People show here as soon as Daisy’s calls find them.')); if (!PREP.on) box.append(H('p', 'note', 'Daisy’s PREPHUB calls are off until you approve them.')); return box;
};
const WIN = () => PAST().toLowerCase();
const esc = v => String(v ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
// Who was sent to which partner, and whether it got there.
const referrals = only => {
  const all = (REFS?.sent || []).filter(q => !only || q.kind === only).map(q => ({ ...q, x: P.find(x => x.id === q.id), at: new Date(q.at) })).filter(q => q.x), box = H('div', 'card rf', H('h3', '', 'Referrals')), sum = H('div', 'rf-s');
  [['tax', 'Tax clients'], ['credit', 'Credit repair clients']].filter(([k]) => !only || k === only).forEach(([k, t]) => { const g = all.filter(q => q.kind === k && q.status === 'sent'), nw = g.filter(q => inT(q.at)).length, name = REFS?.partners?.[k];
    sum.append(H('div', '', H('b', '', g.length), H('strong', '', t + ' sent'), H('span', '', name ? 'to ' + name : 'Nobody has this spot yet'), H('small', '', nw + ' ' + WIN()))); });
  const word = q => q.status === 'sent' ? 'Sent' : ['failed', 'uncertain'].includes(q.status) ? 'Didn’t go' : 'Going out';
  box.append(sum, all.length ? H('div', 'rf-l', ...all.slice(0, 25).map(q => { const w = H('em', q.status === 'sent' ? '' : 'no', word(q)); return H('div', '', H('strong', '', q.x.n), H('span', '', (q.kind === 'tax' ? 'Taxes' : 'Credit repair') + ' → ' + (q.partner || 'partner')), w, H('time', '', q.at.toLocaleDateString([], { month: 'short', day: 'numeric' }) + ', ' + tm(q.at))); })) : H('p', 'note', 'Nobody has been sent yet. The first one shows here the moment it goes out.'));
  return box;
};

// Credit mirrors CreditLeve CRM 2: same stages, points and people. Read-only here; Bobby works it in CreditLeve.
const STAGES = [
  ['new', 'Not called', '#2B9BD7', "Haven't been called yet. Call, text and email them."], ['eng', 'Engaged', '#0B2A6B', 'They picked up. Get their credit report.'],
  ['proc', 'Processing', '#F5D21F', 'Credit report in. Finish their points and close them.'], ['closed', 'Closed', '#1F8A5B', 'Paid. They signed up.'],
  ['handoff', 'DPA handoff', '#D22630', 'Credit 640+ confirmed. Hand them to DPA.'], ['arch', 'Archive', '#B9C0CC', 'No response in their first 24 hours.'],
];
const POINTS = [['PU', 'Picked up'], ['LS', 'Link sent'], ['RC', 'Report collected'], ['RR', 'Report reviewed'], ['P', 'Payment']];
// The road: who reached each stop, who is standing there now, and the calls, texts and emails that happened while they were at it.
const stat = (l, v) => H('div', '', H('b', '', v), H('small', '', l));
const statNow = a => { const n = onNow(a), e = btn('now' + (n ? ' lit' : ''), lamp(n), H('b', '', liveOk ? n : '–'), H('small', '', 'Active now')); e.onclick = () => showLive(a); return e; };
// The dot covers the same ground per second on every road (the Credit pace), however many stops it has.
const traveler = (to, i) => { const d = H('i', 'dot'), sec = Math.max(3, to / 10); d.style.setProperty('--to', to + '%'); d.style.animationDuration = sec + 's'; d.style.animationDelay = i * sec / 2 + 's'; return d; };
// One plain line under every road: where people stop, and the biggest loss before that.
const stuck = (names, ns) => {
  let last = 0; ns.forEach((n, i) => { if (n) last = i; });
  const lost = ns.slice(1, last + 1).map((n, i) => [i, ns[i] ? pct(ns[i] - n, ns[i]) : 0]).filter(q => q[1] > 0).sort((a, b) => b[1] - a[1])[0], p = H('p', 'cv-stuck');
  if (!ns[0]) p.append('Nobody in this window.');
  else if (last < ns.length - 1) p.append(H('b', '', 'Stops at ' + names[last]), ' · ' + ns[last] + (ns[last] === 1 ? ' person' : ' people') + ' here, nobody at ' + names[last + 1] + ' yet');
  else p.append(H('b', 'ok', 'Moving all the way through'));
  if (lost) p.append(' · biggest drop: ' + names[lost[0]] + ' → ' + names[lost[0] + 1] + ', ' + lost[1] + '% lost');
  return p;
};
// Big circles with the traveling dot, for the Daisy pages. Each stop is [name, people] or [name, people, [[channel, count]...]].
const circles = stops => {
  const ns = stops.map(q => q[1].length); let last = 0; ns.forEach((n, i) => { if (n) last = i; });
  const road = H('div', 'cv-r big'); road.style.setProperty('--n', stops.length);
  for (let i = 0; i < 2; i++) { road.append(traveler((last + .5) / stops.length * 100, i)); }
  stops.forEach(([l, ppl, by], i) => road.append(H('div', 'cv-s' + (ppl.length ? '' : ' z'), H('b', 'cv-n', ppl.length), H('strong', '', l), H('em', '', i ? pct(ppl.length, ns[0]) + '% made it' : 'everyone starts here'),
    by ? H('div', 'cv-x', ...by.map(([t, n]) => { const u = H('u'); u.dataset.w = pct(n, ns[0]); return H('div', 'cv-l' + (n ? '' : ' no'), H('span', '', t), H('b', '', n), H('i', 'mt', u)); })) : null)));
  return [H('div', 'cv-scroll', road), stuck(stops.map(q => q[0]), ns)];
};
// Did they take a real step (booked, picked up, logged in, applied, finished something) after the message?
const moved = (x, t) => ['bk', 'pu', 'rc', 'rv', 'pd', 'lg', 'ap', 'sb', 'lc', 'la', 'ac', 'up', 'dT', 'dI', 'dJ'].some(k => x.e[k].some(d => d > t));
const roadOf = (L, stops, chipOf, subOf) => {
  const at = (x, i) => { const from = i ? stops[i][1](x) : new Date(0), later = stops.slice(i + 1).map(q => q[1](x)).filter(d => d && d >= from), to = later.length ? new Date(Math.min(...later)) : new Date(8e15); return x.m.filter(q => q.t >= from && q.t < to); };
  let last = 0; stops.forEach((q, i) => { if (L.some(x => q[1](x))) last = i; });
  const road = H('div', 'cv-r'); road.style.setProperty('--n', stops.length);
  for (let i = 0; i < 2; i++) { road.append(traveler((last + .5) / stops.length * 100, i)); }
  stops.forEach(([l, f], i) => {
    const M2 = L.filter(f).map(x => [x, at(x, i)]), N = M2.length;
    const line = (t, ch) => { const n = M2.filter(([, m]) => m.some(q => q.ch === ch && q.out)).length, u = H('u'); u.dataset.w = pct(n, N); const e = H('div', 'cv-l' + (N && !n ? ' no' : ''), H('span', '', t), H('b', '', N ? n + '/' + N : '–'), H('i', 'mt', u)); e.title = t + ': ' + n + ' of ' + N + ' people contacted at this stop'; return e; };
    const eng = M2.filter(([x, m]) => m.some(q => q.hit)).length, auto = M2.reduce((q, [, m]) => q + m.filter(z => z.auto).length, 0), hand = M2.reduce((q, [, m]) => q + m.filter(z => z.out && !z.auto).length, 0);
    const [ct, col] = chipOf(N, i), chip = H('div', 'cv-c' + (col ? '' : ' mute'), col ? H('i') : null, ct); if (col) chip.firstChild.style.background = col;
    road.append(H('div', 'cv-s' + (N ? '' : ' z'), H('b', 'cv-n', N), H('strong', '', l), H('em', '', i ? pct(N, L.length) + '% made it' : 'everyone starts here'), subOf ? H('em', '', subOf(M2.map(q => q[0]), i)) : null, chip,
      H('div', 'cv-x', line('Call', 'call'), line('Text', 'sms'), line('Email', 'email'), H('div', 'cv-e' + (N && !eng ? ' no' : ''), H('b', '', N ? pct(eng, N) + '%' : '–'), ' engaged'), H('div', 'cv-a', N ? auto + ' automatic · ' + hand + ' by hand' : 'nobody here yet'))));
  });
  const out = H('div', '', H('div', 'cv-scroll', road)); out.stops = stuck(stops.map(q => q[0]), stops.map(q => L.filter(q[1]).length)); return out; // the stop line sits under the tiles
};
const first = k => x => x.e[k].length ? new Date(Math.min(...x.e[k])) : null;
// Each step holds everyone who got at least that far, so the numbers only ever go down.
const any = (...k) => x => { const d = k.flatMap(q => x.e[q]); return d.length ? new Date(Math.min(...d)) : null; }, engaged = any('ct', 'lg', 'bk', 'pu', 'rc', 'rv');
const inW = x => came(x) || Object.keys(x.e).some(k => has(x, k));
const track = (name, red, all, stops, f, subOf) => {
  const L = all.filter(born), act = L.filter(x => !isArc(x)), arc = L.length - act.length, far = x => stops.reduce((q, z, i) => z[1](x) ? i : q, 0), top = bar('', f); top.prepend(H('h2', 'cv-wm', name, H('span', '', red)));
  const road = roadOf(L, stops, (N, i) => [act.filter(x => far(x) === i).length + ' at this step', act.some(x => far(x) === i) ? '#D22630' : ''], subOf);
  return H('div', 'card cv-hero', top, road,
    H('div', 'cv-strip', statNow(all), stat('Open', act.length), stat('Archived', arc), stat('Total', act.length + arc), stat('Stalled', act.filter(stale).length), stat('Finished', pct(L.filter(stops[stops.length - 1][1]).length, L.length) + '%')),
    road.stops);
};
const START = [['Came in', x => x.t], ['Contacted', first('ct')], ['Logged in', first('lg')]];
const ROADS = {
  T: ['TAX', 'TRACK', [...START, ['Returns uploaded', first('up')], ['Taxes done', first('dT')]]],
  R: ['INCOME', 'TRACK', [...START, ['Income + debts', first('dI')], ['Job history', first('dJ')], ['Income done', x => rDone(x) ? new Date(Math.max(x.t, ...x.e.dI, ...x.e.dJ)) : null]]],
  P: ['PREP', 'HUB', [['Came in', x => x.t], ['Took action', engaged], ['Picked up', any('pu', 'rc', 'rv')], ['Report collected', any('rc', 'rv')], ['Report reviewed', first('rv')]]],
  D: ['DPA', 'TRACK', [['Ready', x => x.in], ['App started', first('ap')], ['App submitted', first('sb')], ['Live call', first('lc')], ['Lender approval', first('la')], ['Agent Connect', first('ac')]]],
};
// When did each part of the machine last work? Red means nothing in over a day.
const pulse = () => H('div', 'card cv-pulse', H('h3', '', 'System check'), H('div', '', ...[['New clients', 'leads'], ['Automatic texts', 'sms'], ['Automatic emails', 'email'], ['Daisy calls', 'daisy'], ['Your team', 'hand']].map(([l, k]) => {
  const t = PULSE[k], ok = t && Date.now() - t < 864e5; return H('div', ok ? '' : 'no', H('i'), H('strong', '', l), H('em', '', t ? 'last ' + (days(t) <= 0 ? tm(t) : t.toLocaleDateString([], { month: 'short', day: 'numeric' })) : 'never'));
})));

// Daisy: her calls, texts and emails, each on its own page with what was sent, who responded and which message is weak.
const NAMES = { prephub_intake_lets_talk: "Let's talk", prephub_intake_welcome: 'Welcome', prephub_intake_dpa_welcome: 'DPA welcome', prephub_autopilot_welcome: 'PREPHUB welcome', prephub_sms_welcome: 'Welcome', prephub_sms_missed: 'Missed call', prephub_sms_dpa_start: 'DPA start', prephub_login_link: 'Login link', daisy_manager_call: 'Outbound call', daisy_call: 'Follow-up call', prephub_sms_manual: 'Track message' };
const label = k => NAMES[k] || cap(k.replace(/^prephub_(sms_|autopilot_|audit_|dpa_journey_)?/, '').replace(/[_-]+/g, ' ')) || 'Message';
const fold = (id, t, n, nt, ...body) => {
  const g = H('div', 'card gp cv' + (opened.has(id) ? ' open' : '')), dot = H('i', 'cv-d'), b = btn('', dot, H('div', '', H('h3', '', t, H('span', '', n)), H('p', '', nt)), H('span', 'ch', '⌄')); dot.style.background = '#021124';
  b.setAttribute('aria-expanded', opened.has(id)); b.onclick = () => { const on = g.classList.toggle('open'); opened[on ? 'add' : 'delete'](id); b.setAttribute('aria-expanded', on); };
  g.append(b, H('div', 'bd', ...body)); return g;
};
// DPA plus the four PREPHUB sections. A person who needs two sections counts in both.
const TRACKS = [['DPA', x => x.D], ['Credit', x => x.C && !x.D], ['Taxes', x => x.T && !x.D], ['Income + debts', x => x.I && !x.D], ['Job history', x => x.J && !x.D]];
const replied = (x, q) => x.m.some(z => z.ch === q.ch && !z.out && z.t > q.t && z.t - q.t < 3 * 864e5);
// Texts cannot report an open, so they show delivered and replied; emails show opened and clicked; calls show answered.
const SCORE = {
  sms: [['Sent', 'Delivered', 'Replied', 'Reply rate'], o => o.q.st === 'delivered', o => replied(o.x, o.q)],
  email: [['Sent', 'Opened', 'Clicked', 'Open rate'], o => ['opened', 'clicked'].includes(o.q.st), o => o.q.st === 'clicked'],
  call: [['Calls', 'Answered', 'No answer', 'Answer rate'], o => o.q.hit, o => !o.q.hit],
};
const score = (ch, name, list, last = true) => {
  const [, f, g] = SCORE[ch], n = list.length, a = list.filter(f).length, b = list.filter(g).length, rate = pct(ch === 'sms' ? b : a, n);
  return H('div', 'dz m', H('strong', '', name), H('div', '', n), H('div', '', a), H('div', '', b), H('div', n && !rate ? 'red' : '', n ? rate + '%' : '–'), H('div', '', last && n ? ago(new Date(Math.max(...list.map(o => o.q.t)))) : '–'));
};
const itemize = (ch, list) => { const k = new Map(); list.forEach(o => { const l = label(o.q.key); (k.get(l) || k.set(l, []).get(l)).push(o); }); return [...k].sort((a, b) => b[1].length - a[1].length).map(([l, v]) => score(ch, l, v)); };
const heads = (ch, first) => H('div', 'dz m hd', ...[first, ...SCORE[ch][0], 'Last sent'].map(q => H('span', '', q)));
const sentTo = (L, ch) => L.flatMap(x => x.m.filter(q => q.ch === ch && q.out && q.auto && inT(q.t)).map(q => ({ x, q })));
const messages = (id, L) => {
  const all = [['sms', 'Texts'], ['email', 'Emails'], ['call', 'Calls']].map(([ch, t]) => [ch, t, sentTo(L, ch)]), n = all.reduce((q, z) => q + z[2].length, 0);
  return fold('msg' + id, 'Messages on this track', n, 'every automatic text, email and call, and what it got back', ...all.flatMap(([ch, t, l]) => [heads(ch, t), ...(l.length ? itemize(ch, l) : [H('p', 'note', 'Nothing in this window.')])]));
};
const PICK = { call: null, sms: null, email: null };
const daisy = (ch, title, word) => {
  const tk = TRACKS.find(q => q[0] === PICK[ch]), on = tk ? tk[1] : () => true;
  const mine = q => q.ch === ch && (ch === 'call' ? /^daisy/.test(q.key) : q.out ? q.auto : true) && inT(q.t), any = x => on(x) && x.m.some(mine), L = P.filter(x => inL(x) && any(x));
  const got = (x, q) => ch === 'email' || ch === 'call' ? q.hit : x.m.some(z => z.ch === ch && !z.out && z.t > q.t && z.t - q.t < 3 * 864e5);
  const out = L.flatMap(x => x.m.filter(q => mine(q) && q.out).map(q => ({ x, q, ok: got(x, q) }))).sort((a, b) => b.q.t - a.q.t), back = L.reduce((n, x) => n + x.m.filter(q => mine(q) && !q.out).length, 0);
  const ppl = new Set(out.map(o => o.x.id)), top = bar('', on, x => inW(x) || x.m.some(q => mine(q) && q.out)), last = tk ? out[0]?.q.t : PULSE[ch === 'call' ? 'daisy' : ch], [names, fa, fb] = SCORE[ch], na = out.filter(fa).length, nb = out.filter(fb).length;
  top.prepend(H('h2', 'cv-wm', tk ? tk[0].toUpperCase() + ' ' : 'DAISY ', H('span', '', title)));
  const card = (id, t, nt, head, rows, n = rows.length) => fold(id, t, n, nt, H('div', 'dz hd', ...head.map(q => H('span', '', q))), ...(rows.length ? rows : [H('p', 'note', 'Nothing in this window.')]));
  const live = last && Date.now() - last < 864e5;
  const who = f => [...new Set(out.filter(f).map(o => o.x))], base = P.filter(x => inL(x) && on(x) && (inW(x) || ppl.has(x.id)));
  const stops = ch === 'sms' ? [['On this track', base], ['Texted', who(() => 1)], ['Delivered', who(fa)], ['Replied', who(fb)], ['Moved forward', who(o => fb(o) && moved(o.x, o.q.t))]]
    : ch === 'email' ? [['On this track', base], ['Emailed', who(() => 1)], ['Opened', who(fa)], ['Clicked', who(fb)], ['Moved forward', who(o => fb(o) && moved(o.x, o.q.t))]]
    : [['On this track', base], ['Called', who(() => 1)], ['Answered', who(fa)], ['Moved forward', who(o => fa(o) && moved(o.x, o.q.t))]];
  if (!tk) stops[0][0] = 'Active people';
  return [H('div', 'card cv-hero', top, ...circles(stops), H('div', 'cv-strip', stat(word + ' out', out.length), stat('People', ppl.size), stat(names[1], na), stat(names[2], nb), stat(names[3], out.length ? pct(ch === 'sms' ? nb : na, out.length) + '%' : '–')),
    H('p', 'note' + (live || tk ? '' : ' bad'), (tk ? (last ? 'Last one on this track went out ' : 'Nothing has gone out on this track in this window') : live ? 'Working · last one went out ' : 'Quiet · last one went out ') + (last ? ago(last).toLowerCase() + ', ' + tm(last) : tk ? '' : 'never') + (back ? ' · ' + back + ' came in from clients' : ''))),
    tk ? H('div', 'card sp', H('h3', '', 'Messages on this track'), H('div', 'cv-scroll', heads(ch, 'Message'), ...(out.length ? itemize(ch, out) : [H('p', 'note', 'Nothing in this window.')])))
      : H('div', 'card sp', H('h3', '', 'By track'), H('p', 'note', 'Tap a track to see each message. Someone who needs two sections counts in both.'), H('div', 'cv-scroll', heads(ch, 'Track'), ...TRACKS.map(([t, f]) => { const w = score(ch, t, out.filter(o => f(o.x))); w.classList.add('go'); w.onclick = () => document.getElementById('nav-' + ch + '-' + t).click(); return w; }), score(ch, 'Everyone', out))),
    card('dz2' + ch + (tk ? tk[0] : ''), 'By person', 'newest first', ['Name', 'Phone', 'Message', 'Response', 'When'], out.slice(0, 100).map(({ x, q, ok }) => { const a = H('a', '', x.ph ? '(' + x.ph.slice(0, 3) + ') ' + x.ph.slice(3, 6) + '-' + x.ph.slice(6) : 'No phone'); if (x.ph) a.href = 'tel:+1' + x.ph; return H('div', 'dz', H('strong', '', x.n), H('div', '', a), H('div', '', label(q.key)), H('div', ok ? '' : 'red', ok ? 'Yes' : 'Not yet'), H('div', '', ago(q.t) + ', ' + tm(q.t))); }))];
};

// Everything Daisy and the automations did, all three channels on one page.
const automation = () => {
  const any = x => x.m.some(q => q.out && q.auto && inT(q.t)), top = bar('', () => 1, x => inW(x) || any(x)), L = P.filter(inL2), CH = [['call', 'Calls'], ['sms', 'Texts'], ['email', 'Emails']];
  top.prepend(H('h2', 'cv-wm', 'AUTO', H('span', '', 'MATION')));
  const rate = (ch, l) => { const [, f, g] = SCORE[ch]; return l.length ? pct(l.filter(ch === 'sms' ? g : f).length, l.length) : null; };
  const all = CH.flatMap(([ch]) => sentTo(L, ch)), ppl = new Set(all.map(o => o.x.id)), hit = new Set(CH.flatMap(([ch]) => sentTo(L, ch).filter(o => SCORE[ch][ch === 'sms' ? 2 : 1](o)).map(o => o.x.id))).size;
  const cards = CH.map(([ch, t]) => { const l = sentTo(L, ch), n = rate(ch, l), last = PULSE[ch === 'call' ? 'daisy' : ch], b = btn('au', H('div', '', H('strong', '', t), H('em', '', last ? 'last ' + ago(last).toLowerCase() + ', ' + tm(last) : 'never')), H('b', '', l.length), H('small', '', n === null ? 'nothing sent' : n + '% ' + { call: 'answered', sms: 'replied', email: 'opened' }[ch]), H('i', 'mt', (() => { const u = H('u'); u.dataset.w = n || 0; return u; })())); b.onclick = () => document.getElementById('nav-' + { call: 'dcalls', sms: 'dtexts', email: 'demails' }[ch]).click(); return b; });
  const base = P.filter(x => inL(x) && (inW(x) || ppl.has(x.id))), by = f => CH.map(([ch, t]) => [t, new Set(sentTo(L, ch).filter(o => f(ch, o)).map(o => o.x.id)).size]);
  const ok = (ch, o) => SCORE[ch][ch === 'sms' ? 2 : 1](o), fwd = (ch, o) => ok(ch, o) && moved(o.x, o.q.t), set = f => [...new Set(CH.flatMap(([ch]) => sentTo(L, ch).filter(o => f(ch, o)).map(o => o.x)))];
  const road = circles([['Active people', base], ['Contacted', set(() => 1), by(() => 1)], ['Responded', set(ok), by(ok)], ['Moved forward', set(fwd), by(fwd)]]);
  const line = (t, S) => { const w = CH.map(([ch]) => { const l = sentTo(S, ch), n = rate(ch, l); return H('div', l.length ? '' : 'red', H('strong', '', l.length), n === null ? null : H('em', '', n + '%')); }), p = S.filter(any), h = p.filter(x => CH.some(([ch]) => sentTo([x], ch).some(o => SCORE[ch][ch === 'sms' ? 2 : 1](o)))).length; return H('div', 'dz a', H('strong', '', t), H('div', '', p.length), ...w, H('div', p.length && !h ? 'red' : '', p.length ? pct(h, p.length) + '%' : '–')); };
  return [H('div', 'card cv-hero', top, ...road, H('div', 'cv-strip', stat('Sent out', all.length), stat('People', ppl.size), stat('Responded', hit), stat('Engaged', pct(hit, ppl.size) + '%'), stat('No response', ppl.size - hit)), H('p', 'note', 'Automatic only · responded = answered, replied or opened · moved forward = took a real step after that · live as of ' + tm(asOf))),
    H('div', 'au3', ...cards),
    H('div', 'card sp', H('h3', '', 'By track'), H('p', 'note', 'How many went out, and what percent got a response.'), H('div', 'cv-scroll', H('div', 'dz a hd', ...['Track', 'People', 'Calls', 'Texts', 'Emails', 'Engaged'].map(q => H('span', '', q))), ...TRACKS.map(([t, f]) => line(t, L.filter(f))), line('Everyone', L)))];
};
const inL2 = x => inL(x);

const mirror = () => {
  const win = x => on(x) || (x.b === 'arch' && x.arcAt < STOP() ? inT(x.arcAt) : inT(x.t) || Object.values(x.s).some(inT)), A = CV.filter(x => inL(x) && win(x)), at = x => x.b === 'arch' && x.arcAt >= STOP() ? 'new' : x.b, of = b => A.filter(x => at(x) === b), fresh = b => of(b).filter(born), L = CV.filter(x => inL(x) && born(x) && x.b !== 'ready'), cl = fresh('closed').length + fresh('handoff').length;
  const gone = L.filter(x => at(x) === 'arch').length, clients = L.length - gone, top = bar('', x => x.b !== 'ready', born, CV); top.prepend(H('h2', 'cv-wm', 'CREDIT', H('span', '', 'LEVE')));
  const stops = [['Came in', x => x.t, 'new'], ['Picked up', x => x.s['Picked up'], 'eng'], ['Link sent', x => x.s['Link sent']], ['Report collected', x => x.s['Report collected'], 'proc'], ['Report reviewed', x => x.s['Report reviewed']], ['Closed', x => x.s['Payment'], 'closed'], ['DPA handoff', x => x.s['Payment'] && x.s['DPA ready'], 'handoff']];
  const road = roadOf(L, stops, (N, i) => { const sg = STAGES.find(q => q[0] === stops[i][2]); return sg ? [sg[1] + ' ' + fresh(sg[0]).length, sg[2]] : [N ? ' ' : 'Not marked yet']; });
  const hero = H('div', 'card cv-hero', top, road, H('div', 'cv-strip', statNow(A), stat('Clients', clients), stat('Archived', gone), stat('Total leads', L.length), stat('Closings', pct(cl, L.length) + '%'), stat('DPA ready', fresh('ready').length)),
    road.stops);
  const card = ([k, l, c, txt]) => {
    const rows = of(k).sort((a, b) => on(b) - on(a) || b.inc - a.inc || b.t - a.t), id = 'cv' + k, dot = H('i', 'cv-d'); dot.style.background = c;
    const g = H('div', 'card gp cv' + (opened.has(id) ? ' open' : '')), b = btn('', dot, H('div', '', H('h3', '', l, H('span', '', rows.length)), H('p', '', older(rows, k === 'arch' ? 'archived' : 'active') + txt), liveTag(rows)), H('span', 'ch', '⌄'));
    b.setAttribute('aria-expanded', opened.has(id)); b.onclick = () => { const on = g.classList.toggle('open'); opened[on ? 'add' : 'delete'](id); b.setAttribute('aria-expanded', on); };
    const bd = H('div', 'bd');
    if (rows.length && k !== 'new' && k !== 'arch') bd.append(H('div', 'cv-t', ...POINTS.map(([, q]) => { const n = rows.filter(x => x.s[q]).length, z = ring(pct(n, rows.length)); z.querySelector('b').textContent = n; return H('div', '', z, H('div', '', H('strong', '', q), H('em', '', n + ' of ' + rows.length))); })));
    bd.append(H('div', 'cvr hd', ...['Name', 'Phone', 'City', 'Credit', 'Income', 'Points', 'Contact', 'Days in system', 'Notes'].map(q => H('span', '', q))));
    rows.forEach(x => {
      const a = H('a', '', x.ph ? '(' + x.ph.slice(0, 3) + ') ' + x.ph.slice(3, 6) + '-' + x.ph.slice(6) : 'No phone'); if (x.ph) a.href = 'tel:+1' + x.ph;
      const pt = H('div', 'cv-p', ...POINTS.map(([q, t]) => { const u = H('u', x.s[t] ? 'on' : '', q); u.title = t + (x.s[t] ? ' · done' : ' · not yet'); return u; }));
      const lh = x.m.filter(q => q.hit).pop(), lo = x.m.filter(q => q.out).pop();
      const ct = H('div', 'cv-k', H('div', '', ...[['call', 'Call'], ['sms', 'Text'], ['email', 'Email']].map(([ch, t]) => { const n = x.m.filter(q => q.ch === ch && q.out).length, h = x.m.some(q => q.ch === ch && q.hit), u = H('u', h ? 'hit' : n ? 'on' : '', t); u.title = t + ': ' + n + ' sent' + (h ? ' · they responded' : ''); return u; })), H('em', lh ? '' : 'red', lh ? 'Responded ' + ago(lh.t).toLowerCase() : lo ? 'No response yet' : 'Never contacted'));
      const line = H('div', 'cvr' + (on(x) ? ' lit' : ''), H('div', '', H('strong', '', on(x) ? lamp(1) : null, x.n), on(x) ? H('em', 'red', spot(x)) : null, x.nx ? H('em', '', 'Call ' + when(x.nx)) : null), H('div', '', a), H('div', '', x.city || '—'), H('div', '', x.cr || '—'), H('div', '', H('strong', '', x.inc ? M(x.inc) : '—'), x.inc >= HIGH ? H('em', 'red', 'High income') : null), pt, ct, H('div', '', 'Day ' + (days(x.t) + 1)), H('div', '', x.notes || '—')); line.dataset.person = x.id; opens(line.firstChild, x); bd.append(line);
    });
    if (!rows.length) bd.append(H('p', 'note', 'Nobody here in this window.'));
    g.append(b, bd); return g;
  };
  return [hero, calendar('credit'), ...STAGES.map(card), messages('C', P.filter(x => inL(x) && x.C && !x.D))];
};

// Gave their details on the home form, left before their results. Not leads yet, so they are in no count above.
let UNDONE = null, REFS = null;
const unfinished = () => UNDONE ? fold('undone', 'Started, didn’t finish', UNDONE.length, 'gave their contact info, left before their results', formStarted(UNDONE, ago)) : fold('undone', 'Started, didn’t finish', '–', 'This list is not connecting right now.');

// The booked-call calendar for one hub. It follows the page's state and city; Day / Week / Month is its own.
const calendar = hub => {
  if (!BK) return fold('bk' + hub, 'Booked calls', '–', 'The calendar is not connecting right now.');
  const c = bookedCalls(hub, BK.calls.filter(q => (!hub || q.hub === hub) && inL(q)), all); return fold('bk' + hub, 'Booked calls', c.count, c.note, c.body);
};
// LeadLeve and the Leves under it: [page, name, calendar hub, what it is].
const LEVES = [['creditleve', 'CreditLeve', 'credit', 'Credit clients, live from CreditLeve.'], ['realtorleve', 'RealtorLeve', 'realtor', 'Approved buyers and the realtors who take them.'],
  ['mortgageleve', 'MortgageLeve', 'mortgage', 'Applications, from started to lender approval.'], ['taxleve', 'TaxLeve', null, 'Tax returns, from missing to done.']];
// Calls in the chosen days, through the end of today. What comes after today is "coming up".
const tonight = () => new Date(+mid + 864e5), callsIn = hub => (BK?.calls || []).filter(c => inL(c) && c.kind !== 'callback' && (!hub || c.hub === hub) && new Date(c.at) >= FROM() && new Date(c.at) < (F.cur === 'Yesterday' ? mid : tonight()));
const callsNext = hub => (BK?.calls || []).filter(c => inL(c) && c.kind !== 'callback' && (!hub || c.hub === hub) && new Date(c.at) > new Date()).length;
// Later steps count for the earlier ones, so the numbers only ever go down.
const HOME = {
  MORTGAGE: [['100% ready', x => x.in], ['App started', any('ap', 'sb', 'la', 'ac')], ['App submitted', any('sb', 'la', 'ac')], ['Lender approved', any('la', 'ac')], ['With a realtor', first('ac')]],
  REALTOR: [['100% ready', x => x.in], ['App submitted', any('sb', 'la', 'ac')], ['Lender approved', any('la', 'ac')], ['With a realtor', first('ac')]],
};

const RD = road({ rpc, client: supabaseClient, glass, shut: () => GLASS.close(), people: () => P, reload: () => load().then(() => all()).catch(e => console.warn('Refresh failed:', e.message)), toast: t => typeof showToast === 'function' && showToast(t) });
const BT = bdmTeams({ client: supabaseClient, inTime: inT, redraw: () => all(), top: () => { const t = bar('', () => 0); [...t.querySelectorAll('select')].slice(0, -1).forEach(q => q.remove()); t.prepend(H('h2', 'cv-wm', 'DOUG’S ', H('span', '', 'TEAM'))); return t; } });

const NT = nurture({ road: () => RD.at(), people: () => P, client: supabaseClient, redraw: () => all() });

// The phone's own Today: the numbers first, then where everyone went. Tap any number to see the people behind it.
const PHONE = matchMedia('(max-width:760px)'), TAB = { now: 'Clients', left: 0 };
const PLACE = p => ({ '/': 'Home page', '/application/': 'Application', '/book/': 'Booking page', '/info/': 'Booking page', '/prephub/': 'PREPHUB', '/privacy/': 'Privacy', '/terms/': 'Terms' })[String(p || '/').replace(/index\.html$/, '')] || String(p || '/').replace(/\//g, ' ').trim() || 'Home page';
// Real people only. Someone who hasn't given a name yet is counted in one line, never shown as a person.
const who = q => P.find(x => (x.ids || [x.id]).includes(q.id));
const seenCard = (q, line, red) => { const x = q.id && who(q); if (x) return personCard(x, line, red); const at = H('em', 'at', line); if (!red) at.style.color = '#021124'; return H('div', 'lp', H('div', 'lw', H('strong', '', cap(q.name || 'Client')), at)); };
const unnamed = n => H('p', 'note', n + (n === 1 ? ' visitor hasn’t' : ' visitors haven’t') + ' given a name yet.');
const activeRow = () => {
  const n = HERE.length + GUESTS, now = new Set(HERE.map(q => q.id || q.name)), left = RECENT.filter(q => !now.has(q.id || q.name)), b = btn('actBtn' + (n ? ' on' : ''), H('i'), n + ' active now', H('span', '', '· ' + (RECENT.length + UNNAMED) + ' in the last hour'), H('u', 'plus'));
  b.onclick = () => glass(n + ' active now', ...HERE.map(q => seenCard(q, q.at, 1)), ...(GUESTS ? [unnamed(GUESTS)] : []), ...(n ? [] : [H('p', 'note', liveOk ? 'Nobody is on right now.' : 'Live status is not connecting right now.')]),
    H('h4', '', 'In the last hour'), ...left.map(q => seenCard(q, PLACE(q.path) + ' · ' + tm(new Date(q.seen)))), ...(UNNAMED - GUESTS > 0 ? [unnamed(UNNAMED - GUESTS)] : []), ...(left.length || UNNAMED - GUESTS > 0 ? [] : [H('p', 'note', 'Nobody else in the last hour.')]));
  return b;
};
const phoneBar = () => {
  const s1 = H('select'), s2 = H('select'), ad = (e, v, t, on) => { const o = H('option', '', t); o.value = v; o.selected = on; e.append(o); }; if (!F.loc.startsWith('c:')) F.loc = 'All Florida';
  const fl = P.filter(x => x.st === 'FL' && born(x)), by = {}; fl.forEach(x => { const k = ck(x.city); (by[k] ||= [x.city, 0])[1]++; }); s1.setAttribute('aria-label', 'City'); s2.setAttribute('aria-label', 'Time');
  ad(s1, 'All Florida', 'Florida (' + fl.length + ')', F.loc === 'All Florida'); Object.values(by).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).forEach(([c, n]) => ad(s1, c ? 'c:' + c : 'c:', (c || 'No city yet') + ' (' + n + ')', F.loc === 'c:' + c));
  if (F.loc.startsWith('c:') && !by[ck(F.loc.slice(2))]) ad(s1, F.loc, F.loc.slice(2) + ' (0)', true);
  Object.keys(PER).forEach(o => ad(s2, o, o, o === F.cur)); s1.onchange = () => { F.loc = s1.value; all(); }; s2.onchange = () => { F.cur = s2.value; all(); window.dispatchEvent(new Event('mb-people')); };
  const d = (v, y) => noon(v).toLocaleDateString('en-US', { month: '2-digit', day: '2-digit', ...(y ? { year: 'numeric' } : {}) }), one = F.cur === 'Today' || F.cur === 'Yesterday';
  return H('div', 'bar pbar', H('label', '', s1), H('label', '', s2, H('span', 'dt', one ? d(FROM(), 1) : PER[F.cur] > 95 ? '' : d(FROM()) + ' – ' + d(mid))));
};
const phoneHome = () => {
  if (!F.loc.startsWith('c:')) F.loc = 'All Florida'; // Florida only, before anything is counted
  const L = P.filter(x => inL(x)), born_ = L.filter(born), auto = ch => L.map(x => [x, x.m.filter(q => q.ch === ch && q.out && q.auto && inT(q.t))]).filter(q => q[1].length), many = a => a.reduce((n, q) => n + q[1].length, 0);
  const seen = new Set(), up = L.filter(x => x.nx > new Date()).filter(x => { const k = x.em || x.id; return !seen.has(k) && seen.add(k); }).sort((a, b) => a.nx - b.nx), fu = (DCAL?.next || []).filter(q => !q.test || F.loc === 'All Florida');
  const flat = a => a.flatMap(([x, m]) => m.map(q => [x, q])).sort((a, b) => b[1].t - a[1].t), [C, S, E] = ['call', 'sms', 'email'].map(auto);
  const N = { Clients: [born_.length, 'Clients', born_.map(x => [x])], 'G-Camp': [0, 'From Google', born_.filter(x => x.src === 'G').map(x => [x])], 'I-Camp': [0, 'From Instagram', born_.filter(x => x.src === 'IG').map(x => [x])], Calls: [many(C), 'Automated calls', flat(C)], Texts: [many(S), 'Automated texts', flat(S)], Emails: [many(E), 'Automated emails', flat(E)],
    'Follow-ups': [fu.length + yoursToCall().length, 'Follow-up calls'], Booked: [0, 'Calls booked', L.filter(x => has(x, 'bk')).map(x => [x])], Upcoming: [up.length, 'Upcoming calls', up.map(x => [x, { t: x.nx, next: 1 }])] };
  ['G-Camp', 'I-Camp', 'Booked'].forEach(k => { N[k][0] = N[k][2].length; });
  const strip = H('div', 'strip'), list = H('div', 'card cust'), cal = daisyCalendar(), done = (x, ch) => reached(x, ch)[0];
  const paint = () => {
    const [n, title, rows] = N[TAB.now]; [...strip.children].forEach(b => b.setAttribute('aria-pressed', b.dataset.k === TAB.now));
    list.replaceChildren(H('h3', '', title + ' · ' + WIN()), H('p', 'lv', n + ' total · updated ' + tm(asOf)), ...(rows.length ? rows.slice(0, 60).map(([x, q]) => {
      const box = (t, v, c) => H('div', c, H('strong', '', v), t), st = (ch, ok) => { const m = done(x, ch); return box({ email: 'Email', sms: 'Text', call: 'Call' }[ch], m ? { opened: 'Opened', clicked: 'Clicked', delivered: 'Delivered', answered: 'Talked' }[m.st] || 'Sent' : ok ? 'Not yet' : 'No OK', m ? '' : ok ? 'no' : 'na'); };
      const nm = btn('cn', x.n); nm.onclick = () => jump(x); const row = H('div', 'p', H('div', 'p1', nm, H('u', '', q ? (q.next ? when(q.t) : tm(q.t) + (q.st ? ' · ' + cap(q.st) : '')) : F.cur === 'Today' ? tm(x.t) : arrived(x.t))), H('div', 'p2', [x.city || 'No city', x.D ? '100% ready' : (x.sc ?? 0) + '% ready', { G: 'Google', IG: 'Instagram' }[x.src]].filter(Boolean).join(' · ')), H('div', 'k', st('email', 1), st('sms', x.txt), done(x, 'call') || x.D && x.as?.savings_range !== '0' ? st('call', x.txt) : box('Call', x.D ? '$0 saved' : 'None set', 'na'), box('Nurture', x.stop ? 'Stopped' : 'On track', x.stop ? 'na' : '')));
      if (x.ph) { const a = H('a', '', 'Call'), t = H('a', 'alt', x.txt ? 'Text' : 'No OK to text'); a.href = 'tel:+1' + x.ph; if (x.txt) t.href = 'sms:+1' + x.ph; row.append(H('div', 'go', a, t)); } return row;
    }) : [H('p', 'note', 'Nobody here in this window.')]));
  };
  Object.entries(N).forEach(([k, [n]]) => { const b = btn('', H('i', n ? '' : 'z', n), H('em', '', k)); b.dataset.k = k; b.onclick = () => { if (k !== 'Follow-ups') { TAB.now = k; paint(); } (k === 'Follow-ups' ? cal : list).scrollIntoView({ behavior: 'smooth', block: 'start' }); }; strip.append(b); });
  strip.addEventListener('scroll', () => { TAB.left = strip.scrollLeft; }, { passive: true }); requestAnimationFrame(() => { strip.scrollLeft = TAB.left; }); paint();
  return [phoneBar(), strip, activeRow(), split(), RD.card(), list, cal, ...[prepLists()].filter(Boolean), ...page.homeRest()];
};
// Referrals on a phone: one line that opens to who each kind of client goes to.
let refOpen = false;
const phoneReferrals = () => {
  const sent = REFS?.sent || [], box = H('div', 'card rfx' + (refOpen ? ' open' : '')), n = sent.filter(q => q.status === 'sent').length, b = btn('', H('b', '', 'Referrals'), H('span', '', n ? n + ' sent' : 'None sent yet'), H('u', 'plus'));
  b.setAttribute('aria-expanded', refOpen); b.onclick = () => { refOpen = box.classList.toggle('open'); b.setAttribute('aria-expanded', refOpen); };
  box.append(b, H('div', 'in', ...[['tax', 'Taxes'], ['credit', 'Credit repair']].map(([k, t]) => { const who = REFS?.partners?.[k], c = sent.filter(q => q.kind === k && q.status === 'sent').length; return H('div', 'rw', H('i', c ? '' : 'z', c), H('div', '', H('strong', '', t), H('em', who ? '' : 'op', who || 'Open spot')), H('small', '', c === 1 ? 'client' : 'clients')); }))); return box;
};
const page = {
  homeRest() {
    const A = sel().filter(x => !isArc(x)), L = P.filter(x => inL(x)), ev = [], g = (t, nt, f, k, s) => group('h' + t, t, nt, A.filter(f), k, st(A.filter(f)), s), m = H('div', 'card mv', H('h3', '', 'What moved'));
    L.forEach(x => [['bk', 'booked a call'], ['pu', 'picked up'], ['rc', '· report collected'], ['rv', '· report reviewed'], ['pd', 'paid'], ['sb', 'submitted an application'], ['la', 'got lender approval'], ['ac', 'connected with an agent']].forEach(([k, t]) => { const d = x.e[k].filter(inT).sort((a, b) => b - a)[0]; if (d) ev.push([d, x.n + ' ' + t]); }));
    ev.sort((a, b) => b[0] - a[0]).slice(0, 12).forEach(e => m.append(H('div', '', H('time', '', ago(e[0]) === 'Today' ? tm(e[0]) : e[0].toLocaleDateString([], { month: 'short', day: 'numeric' })), H('span', '', e[1])))); if (!ev.length) m.append(H('p', 'note', 'Nothing moved in this window.'));
    return [phoneReferrals(), g('DPA Department', '100% ready buyers', x => x.D, 'D'), g('PREPHUB', 'everyone under 100%', x => !x.D, 'P'), g('Credit', 'reports and score', x => x.C && !x.D, 'C', 1), g('Taxes', 'last 2 returns filed and uploaded', x => x.T && !x.D, 'T', 1), g('Income', 'income, debts and work history', x => x.R && !x.D, 'R', 1), m];
  },
  nurture: () => NT.page(),
  bdm: () => BT.isOpen() ? [] : BT.page(),
  leadleve() {
    const C = callsIn(), told = c => c.talked || c.done, rung = c => c.called || c.picked || told(c), top = bar('', () => 1); top.prepend(H('h2', 'cv-wm', 'LEAD', H('span', '', 'LEVE')));
    const tax = pool(x => x.T && !x.D).filter(x => !isArc(x)).length, gone = C.filter(c => new Date(c.at) <= new Date());
    const cards = LEVES.map(([id, name, hub, sub]) => {
      const n = hub ? callsIn(hub).length : tax, up = hub ? callsNext(hub) : 0, b = btn('au', H('div', '', H('strong', '', name), H('em', '', sub)), H('b', '', n), H('small', '', hub ? (n === 1 ? 'call' : 'calls') + ' ' + WIN() + (up ? ' · ' + up + ' coming up' : '') : n === 1 ? 'person open' : 'people open'));
      b.onclick = () => document.getElementById('nav-' + id).click(); return b;
    });
    return [H('div', 'card cv-hero', top, ...(BK ? circles([['Calls booked', C], ['Has an agent', C.filter(c => c.kind === 'booked')], ['Called', C.filter(c => c.kind === 'booked' && rung(c))], ['Talked', C.filter(c => c.kind === 'booked' && told(c))]]) : [H('p', 'note', 'The calendar is not connecting right now.')]),
      H('div', 'cv-strip', stat('Coming up', callsNext()), stat('No one assigned', C.filter(c => c.kind === 'unassigned').length), stat('No call logged', gone.filter(c => c.kind === 'booked' && !rung(c)).length), stat('Realtors', (BK?.realtors || []).length))),
      H('div', 'au3 au4', ...cards), calendar(null)];
  },
  creditleve: () => page.credit(),
  mortgageleve() {
    const A = pool(x => x.D), a = A.filter(x => !isArc(x)), g = (id, t, nt, f) => group('mg' + id, t, nt, a.filter(f), 'D', st(a.filter(f)));
    return [track('MORTGAGE', 'LEVE', A, HOME.MORTGAGE, x => x.D, q => M(q.reduce((n, x) => n + x.hp, 0)) + ' in homes'), calendar('mortgage'),
      g(1, 'Needs to start', '100% ready, no application yet', x => !x.ap && !x.sb && !x.la && !x.ac), g(2, 'Finish the application', 'started, not submitted', x => x.ap && !x.sb && !x.la && !x.ac),
      g(3, 'Waiting on the lender', 'submitted, no approval yet', x => x.sb && !x.la && !x.ac), g(4, 'Lender approved', 'ready for RealtorLeve', x => x.la || x.ac), group('mgi', 'Income clients', 'income, debts or work history to finish, yours to call', pool(x => x.R && !x.D).filter(x => !isArc(x)), 'R'), group('mg5', 'Archived', 'quiet, kept for later', A.filter(isArc), 'D')];
  },
  realtorleve() {
    const l = BK?.realtors || [], head = H('div', 'bc-r hd', ...['Realtor', 'Company', 'Phone', 'Brought in by'].map(q => H('span', '', q))), A = pool(x => x.D), a = A.filter(x => !isArc(x)), g = (id, t, nt, f) => group('rg' + id, t, nt, a.filter(f), 'D', st(a.filter(f)));
    return [track('REALTOR', 'LEVE', A, HOME.REALTOR, x => x.D, q => M(q.reduce((n, x) => n + x.hp, 0)) + ' in homes'), calendar('realtor'),
      g(1, 'Needs a realtor', 'lender approved, not connected yet', x => x.la && !x.ac), g(2, 'With a realtor', 'connected', x => x.ac), g(3, 'On the way', 'not lender approved yet', x => !x.la && !x.ac),
      fold('rtlist', 'Realtors', l.length, 'everyone who can take a client', H('div', 'bc', H('div', 'bc-w', head,
      ...l.map(r => { const p = String(r.phone || '').replace(/\D/g, '').slice(-10), a = H('a', '', p.length === 10 ? tel(p) : 'No phone'); if (p.length === 10) a.href = 'tel:+1' + p; return H('div', 'bc-r', H('strong', '', r.name), H('div', '', r.company || '—'), H('div', '', a), H('div', '', r.by + (r.on_hold ? ' · on hold' : ''))); }))))];
  },
  taxleve() {
    const A = pool(x => x.T && !x.D), a = A.filter(x => !isArc(x)), g = (id, t, nt, f) => group('tg' + id, t, nt, a.filter(f), 'T', st(a.filter(f)));
    return [track('TAX', 'LEVE', A, ROADS.T[2], x => x.T && !x.D), referrals('tax'), g(0, 'Asked for help filing', 'they tapped Help me file my taxes', x => x.th && !x.dT), g(1, 'Needs a live call', 'nobody has reached them yet', x => !x.th && !x.ok && !x.up && !x.dT), g(2, 'Get the returns uploaded', 'contacted, nothing uploaded', x => !x.th && x.ok && !x.up && !x.dT),
      g(3, 'Finish the taxes', 'returns are in', x => !x.th && x.up && !x.dT), g(4, 'Taxes done', 'finished', x => x.dT), group('tg5', 'Archived', 'quiet, kept for later', A.filter(isArc), 'T'), messages('T', A)];
  },
  home() {
    if (PHONE.matches) return phoneHome();
    const A = sel(), L = P.filter(x => inL(x)), n = k => L.filter(x => has(x, k)).length, act = A.filter(x => !isArc(x)), ev = [];
    L.forEach(x => [['bk', 'booked a call'], ['pu', 'picked up'], ['rc', '· report collected'], ['rv', '· report reviewed'], ['pd', 'paid'], ['sb', 'submitted an application'], ['la', 'got lender approval'], ['ac', 'connected with an agent']].forEach(([k, t]) => { const d = x.e[k].filter(inT).sort((a, b) => b - a)[0]; if (d) ev.push([d, x.n + ' ' + t]); }));
    ev.sort((a, b) => b[0] - a[0]);
    const m = H('div', 'card mv', H('h3', '', 'What moved'));
    ev.slice(0, 12).forEach(e => m.append(H('div', '', H('time', '', ago(e[0]) === 'Today' ? tm(e[0]) : e[0].toLocaleDateString([], { month: 'short', day: 'numeric' })), H('span', '', e[1]))));
    if (!ev.length) m.append(H('p', 'note', 'Nothing moved in this window.'));
    const g = (t, nt, f, k, s) => group('h' + t, t, nt, act.filter(f), k, st(act.filter(f)), s);
    return [pulse(), bar(PAST(), () => 1, x => inT(x.t)), note(() => 1),
      tiles([['New clients', L.filter(x => inT(x.t)).length], ['Calls booked', n('bk')], ['Picked up', n('pu')], ['Reports collected', n('rc')], ['Texts sent', L.reduce((q, x) => q + x.tx.filter(inT).length, 0)], ['Calls coming up', new Set(L.filter(x => x.nx > new Date()).map(x => x.em || x.id)).size]]),
      split(), daisyCalendar(), ...[prepLists()].filter(Boolean), referrals(), g('DPA Department', '100% ready buyers', x => x.D, 'D'), g('PREPHUB', 'everyone under 100%', x => !x.D, 'P'), g('Credit', 'Bobby, from CreditLeve', x => x.C && !x.D, 'C', 1), g('Taxes', 'last 2 returns filed and uploaded', x => x.T && !x.D, 'T', 1),
      g('Income', 'income, debts and work history', x => x.R && !x.D, 'R', 1), m];
  },
  prephub() {
    // The PREPHUB total is everyone who came in; the sections below add back up to it.
    const A = pool(() => 1), a = A.filter(x => !isArc(x)), pre = a.filter(x => !x.D), cold = pre.filter(x => !engaged(x)), warm = pre.filter(engaged), ready = a.filter(x => x.D);
    return [track(...ROADS.P.slice(0, 2), A, ROADS.P[2], () => 1, (q, i) => i === 1 ? q.filter(x => x.lg).length + ' logged in · ' + q.filter(x => x.bk).length + ' booked' : '\u00a0'), split(), unfinished(), page.strong('Pstrong'),
      group('p1', 'New / Not Engaged', 'no login, booking or call yet', cold, 'P', st(cold)),
      group('p2', 'Engaged / Preparation', 'logged in, booked or picked up', warm, 'P', st(warm)),
      group('p4', 'DPA Ready', '100% ready, with the DPA Department', ready, 'D', st(ready)),
      group('p3', 'Archived', 'quiet, kept for later', A.filter(isArc), 'P'), messages('P', A)];
  },
  // Good credit and good income, held up by something small. They come first, whatever they are working on.
  strong(id) { const q = pool(x => !x.D && x.cr >= 640 && x.inc >= HIGH).filter(x => !isArc(x)); return group(id, 'Worth sorting out', '640+ credit and $70K+ income, not at 100% yet', q, 'P', st(q)); },
  dept(k, title, goal, extra, gs) {
    const A = pool(x => x[k] && !x.D), a = A.filter(x => !isArc(x));
    return [...(ROADS[k] ? [track(...ROADS[k].slice(0, 2), A, ROADS[k][2], x => x[k] && !x.D)] : [bar('', x => x[k] && !x.D), note(x => x[k] && !x.D),
      flow('The ' + title + ' track', goal, [['Came into ' + title, A.filter(came).length, WIN()], ...extra.map(([t, q]) => [t, A.filter(x => has(x, q)).length, WIN()]), ['Open', a.length, 'not archived']])]),
      ...gs.map(([t, nt, f], i) => group(k + i, t, nt, a.filter(f), k, st(a.filter(f)))), group(k + 'z', 'Archived', 'quiet, kept for later', A.filter(isArc), k), messages(k, A)];
  },
  dauto: automation, dcalls: () => daisy('call', 'CALLS', 'Calls'), dtexts: () => daisy('sms', 'TEXTS', 'Texts'), demails: () => daisy('email', 'EMAILS', 'Emails'),
  credit: () => CV ? mirror() : page.dept('C', 'Credit', 'goal: 640+', [['Picked up', 'pu'], ['Report collected', 'rc'], ['Report reviewed', 'rv'], ['Paid', 'pd']],
    [['Needs a live call', 'nobody has reached them yet', x => !x.pu && !x.rc], ['Collect the credit report', 'picked up, no report yet', x => x.pu && !x.rc], ['Review the report', 'report is in', x => x.rc && !x.pd], ['Paid', 'being worked', x => x.rc && x.pd]]),
  tax: () => { const all = page.dept('T', 'Taxes', 'goal: last 2 returns filed and uploaded', [['Contacted', 'ct'], ['Taxes done', 'dT']],
    [['Asked for help filing', 'they tapped Help me file my taxes', x => x.th && !x.dT], ['Needs a live call', 'nobody has reached them yet', x => !x.th && !x.ok && !x.dT], ['Get the returns uploaded', 'contacted, not finished', x => !x.th && x.ok && !x.dT], ['Taxes done', 'finished', x => x.dT]]); all.splice(1, 0, referrals('tax'), page.strong('Tstrong')); return all; },
  review: () => { const all = page.dept('R', 'Income', 'goal: income, debts and 2 years of work history', [['Contacted', 'ct'], ['Income + debts done', 'dI'], ['Job history done', 'dJ']],
    [['Needs a live call', 'nobody has reached them yet', x => !x.ok && !rDone(x)], ['Go over income and work history', 'contacted, not finished', x => x.ok && !rDone(x)], ['Income done', 'finished', rDone]]); all.splice(1, 0, page.strong('Rstrong')); return all; },
  crm() {
    const a = sel().filter(x => x.D && !isArc(x)), nw = a.filter(born), sum = (q, k) => q.reduce((s, x) => s + x[k], 0), v = sum(nw, 'hp'), cl = sum(nw.filter(x => /closed/i.test(x.stg || '')), 'hp');
    return [track(...ROADS.D.slice(0, 2), pool(x => x.D), ROADS.D[2], x => x.D, q => M(sum(q, 'hp')) + ' in homes'),
      tiles([['Active Buyers', nw.length], ['Pipeline Volume', M(v)], ['Potential Revenue', M(v * .025)], ['Actual Revenue', M(cl * .025)], ['Potential DPA Going Out', M(sum(nw, 'd'))]]), RD.card(), group('d', 'Who to call next', 'every buyer with their number and next step', a, 'D', ''), FILES(P.filter(x => inL(x) && x.D && !isArc(x))), messages('D', sel().filter(x => x.D))];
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
// Menu badges and the original PREPHUB counters follow the same state, city and days.
const badges = () => {
  const a = P.filter(x => inL(x) && born(x) && !isArc(x));
  [['prephub', a.filter(x => !x.D).length], ['crm', a.filter(x => x.D).length]].forEach(([v, n]) => { const b = nav(v)?.querySelector('.nav-count'); if (b && b.textContent !== String(n)) b.textContent = n; });
};
let linkedDays = '';
const linkDays = () => {
  const root = $('#prepCrmBoard'), key = F.cur + +mid; if (linkedDays === key || !root?.querySelector('[data-period]')) return;
  linkedDays = key;
  const y = v => { const d = noon(v); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const preset = { 'Today': 'today' }[F.cur] || 'custom';
  root.querySelector('[data-from]').value = y(FROM()); root.querySelector('[data-through]').value = y(F.cur === 'Yesterday' ? FROM() : mid);
  root.querySelector('[data-period="' + preset + '"]').click();
};
window.mbInLocation = id => { const x = P.find(q => q.ids.includes(id)); return x ? inL(x) : F.loc === 'All states'; };
// Archive page: everyone who is archived, every state and date. Same table as before.
const day = d => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
const archivePage = () => {
  const root = document.getElementById('prepArchiveRoot'); if (!root || !root.closest('.view').classList.contains('active')) return;
  const a = P.filter(x => x.arc).sort((x, y) => y.arcAt - x.arcAt || y.t - x.t), months = new Map();
  [...a].reverse().forEach(x => { const k = x.arcAt.toLocaleDateString('en-US', { month: 'short', year: 'numeric' }); months.set(k, (months.get(k) || 0) + 1); });
  const cell = (n, ...k) => H(n, '', ...k), head = q => { const h = H('th', '', q); h.scope = 'col'; return h; };
  root.replaceChildren(H('section', 'pn phs-archive', H('h2', '', 'Archive ', H('span', '', a.length)), H('small', '', 'Everyone archived, all states and dates.'),
    H('div', 'phs-months', ...[...months].map(([k, n]) => cell('div', cell('span', k), cell('b', n)))),
    H('div', 'tk phs-table', cell('table', cell('thead', cell('tr', ...['Name', 'Phone', 'Came in', 'Archived'].map(head))), cell('tbody', ...a.map(x => {
      const c = x.ph ? H('a', 'ph-phone-link', tel(x.ph)) : H('span', 'ph-no-phone', 'Phone unavailable'); if (x.ph) c.href = 'tel:+1' + x.ph;
      return cell('tr', cell('td', x.n), cell('td', c), cell('td', day(x.t)), cell('td', day(x.arcAt)));
    }))))));
};
const R = {};
let shownLoc = '';
const all = () => {
  Object.keys(R).forEach(v => {
    if (!document.getElementById('view-' + v).classList.contains('active')) return;
    R[v].replaceChildren(...page[v]());
    setTimeout(() => { R[v].querySelectorAll('.rg').forEach(r => r.querySelector('.z').style.strokeDashoffset = r.dataset.o); R[v].querySelectorAll('u[data-w]').forEach(u => u.style.width = u.dataset.w + '%'); }, 60);
  });
  if (GLASS.open && liveList) paintLive();
  document.body.classList.toggle('m-home', document.getElementById('view-home').classList.contains('active')); archivePage(); boards(); badges(); linkDays();
  if (shownLoc !== F.loc) { shownLoc = F.loc; window.dispatchEvent(new Event('mb-location')); }
};

// Inbox: lines that look like a birth date, Social Security digits or a password are hidden on screen.
const mask = v => String(v || '').split('\n').map(l => {
  const t = l.trim();
  return /^\d{4}$/.test(t) || /^\d{3}-?\d{2}-?\d{4}$/.test(t) || /^\d{1,2}[/-]\d{1,2}[/-]\d{2,4}$/.test(t) || (!/[\s@]/.test(t) && t.length > 5 && /[a-z]/i.test(t) && /\d/.test(t) && !/\.\w{2,}/.test(t)) ? null : l;
});
const IN = { list: H('div', 'ixl'), pane: H('div', 'card'), badge: H('span', 'nav-count'), open: null };
const sendMail = async body => {
  const { data, error } = await supabaseClient.functions.invoke('manager-mail', { body });
  if (error || !data?.ok) { const said = await error?.context?.json?.().catch(() => null); throw Error(data?.error || said?.error || 'The email could not be sent. Try again.'); }
  return data;
};
const MAIL = inboxes({ H, btn, rpc, ago, tm, mask, post: sendMail });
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
  document.body.classList.add('mb-on'); window.mbArchivePage = true;
  const mount = (v, after) => { const r = H('div', 'mbx'), w = document.getElementById('view-' + v); after ? after.after(r) : w.prepend(r); R[v] = r; };
  const mk = (id, label, title, sub) => {
    const v = H('section', 'view mbv'); v.id = 'view-' + id; $('.content').append(v);
    const b = btn('nav-btn', label); b.id = 'nav-' + id;
    b.onclick = () => { document.querySelectorAll('.view.active,.nav-btn.active').forEach(q => q.classList.remove('active')); v.classList.add('active'); b.classList.add('active'); $('#topTitle').textContent = title; $('#topSub').textContent = sub; window.scrollTo(0, 0); all(); };
    return b;
  };
  const home = mk('home', 'Today', 'Motherboard', 'Every department, one screen.'), inbox = mk('inbox', 'Texts', 'Texts', 'Client texts only.');
  inbox.append(IN.badge); IN.badge.hidden = true;
  const bdm = mk('bdm', 'BDM Teams', 'BDM Teams', 'Your BDMs, their agents and every client they sent in.');
  bdm.addEventListener('click', () => { if (BT.isOpen()) BT.close(); });
  $('#nav-group-dashboards').prepend(home, nav('crm'), nav('scenario-desk'));
  const subs = H('div'); subs.id = 'mbSubs'; nav('prephub').after(subs);
  ['credit', 'tax', 'review'].forEach(v => { const b = nav(v); b.firstChild.textContent = b.firstChild.textContent.replace(' Department', ''); subs.append(b); });
  const tracks = mk('nurture', 'Nurture tracks', 'Nurture tracks', 'Every text, email and call, track by track.'); tracks.addEventListener('click', () => NT.close(), true); subs.append(tracks);
  // LeadLeve sends people to its Leves, the same way PrepHub has its own sections.
  const lead = mk('leadleve', 'LeadLeve', 'LeadLeve', 'Booked calls, and which Leve they went to.'), leves = H('div'); leves.id = 'mbLeves';
  leves.append(...LEVES.map(([id, name, , sub]) => mk(id, name, name, sub)));
  subs.after(bdm, lead, leves, ...MAIL.build(mk, inbox));
  const dz = $('#nav-group-helix'), group = $('[data-nav-group=helix]'), queues = [...dz.children];
  dz.append(mk('dauto', 'Automation dashboard', 'Automation dashboard', 'Calls, texts and emails together.'));
  const drops = [['dcalls', 'call', 'Calls'], ['dtexts', 'sms', 'Texts'], ['demails', 'email', 'Emails']].map(([id, ch, l]) => {
    const sub = 'What went out, who responded, and what needs fixing.', head = mk(id, l, "Daisy's " + l.toLowerCase(), sub), show = head.onclick, box = H('div', 'mbDrop'), arrow = H('span', 'mbArrow', '⌄');
    head.append(arrow); box.hidden = true; head.setAttribute('aria-expanded', 'false');
    const open = on => { box.hidden = !on; head.setAttribute('aria-expanded', on); };
    TRACKS.forEach(([t]) => { const b = btn('nav-btn', t); b.id = 'nav-' + ch + '-' + t; b.onclick = () => { PICK[ch] = t; show(); head.classList.remove('active'); b.classList.add('active'); $('#topTitle').textContent = t + ' ' + l.toLowerCase(); drops.forEach(d => d.open(d.ch === ch)); }; box.append(b); });
    if (ch === 'call') box.append(H('small', '', 'Call boards'), ...queues);
    head.onclick = () => { const again = head.classList.contains('active') && !box.hidden; PICK[ch] = null; show(); drops.forEach(d => d.open(d.ch === ch && !again)); };
    dz.append(head, box); return { ch, open };
  });
  $('[data-nav-group=dashboards]').after(group);
  const toggle = group.querySelector('.nav-group-toggle'); if (toggle.getAttribute('aria-expanded') === 'true') toggle.click();
  document.querySelectorAll('.nav-btn[data-view]').forEach(b => b.addEventListener('click', () => setTimeout(all, 50)));
  ['home', 'nurture', 'dauto', 'dcalls', 'dtexts', 'demails', 'bdm', 'leadleve', ...LEVES.map(q => q[0])].forEach(v => mount(v));
  $('#view-bdm').append(BT.box);
  ['prephub', 'credit', 'tax', 'review', 'crm'].forEach(v => mount(v, $('#view-' + v + ' .page-head')));
  ['credit', 'tax', 'review'].forEach(v => { const p = $('#view-' + v + ' .panel'), b = btn('fb', 'Full board', H('span', '', 'owner, workflow and every column')); p.classList.add('boxed'); b.onclick = () => p.classList.toggle('boxed'); p.before(b); });
  const records = btn('fb', 'Full lead records and DPA handoff steps'); records.onclick = () => document.body.classList.toggle('phsOpen'); $('#prepCrmBoard').after(records);
  IN.pane.append(H('h3', '', 'Pick a conversation'), H('p', 'note', 'Client texts show here. Emails have their own page.'));
  $('#view-inbox').append(H('div', 'mbx', H('div', 'ix', IN.list, IN.pane)));
  let bt; new MutationObserver(() => { clearTimeout(bt); bt = setTimeout(() => { boards(); badges(); }, 150); }).observe($('.content'), { childList: true, subtree: true });
  ['prephub', 'crm'].forEach(v => new MutationObserver(badges).observe(nav(v), { childList: true, subtree: true, characterData: true }));
  PHONE.addEventListener('change', all);
  // On a phone Daisy lives at the bottom of the screen, one tap away on every page.
  const mic = btn('', H('i'), 'Daisy'); mic.setAttribute('aria-label', 'Talk to Daisy'); mic.querySelector('i').innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>';
  mic.onclick = () => document.getElementById('askDaisy')?.click(); document.body.append(H('div', 'dzFoot', mic));
  if ($('#view-crm').classList.contains('active')) home.click(); else all();
}

let started = false, busy = false;
const refresh = async () => {
  if (busy || document.hidden) return; busy = true;
  try { await Promise.all([load(), loadLive()]); if (!document.activeElement?.closest?.('.mbx .bar')) all(); await inboxList(); await MAIL.refresh(); } catch (e) { console.warn('Motherboard refresh:', e.message); } finally { busy = false; }
};
// Lights follow people within 15 seconds; the page only redraws when someone comes or goes.
const watch = async () => {
  if (busy || document.hidden) return; const was = JSON.stringify([liveOk, GUESTS, ...LIVE]); await loadLive(); if (R.home && PHONE.matches) R.home.querySelector('.actBtn')?.replaceWith(activeRow());
  if (was !== JSON.stringify([liveOk, GUESTS, ...LIVE]) && !document.activeElement?.closest?.('.mbx .bar')) all();
};
// Every 5 seconds: has anything about any lead changed? If so, reload the numbers right away.
let stamp = null, asking = false;
const live5 = async () => {
  if (asking || busy || document.hidden) return; asking = true;
  try { const now = await rpc('manager_change_stamp').catch(() => 'every ' + Math.floor(Date.now() / 15000)), first = stamp === null, moved = now !== stamp; stamp = now; if (moved && !first) { window.dispatchEvent(new Event('manager-data-changed')); await refresh(); } } finally { asking = false; }
};
async function start() {
  if (started) return; started = true;
  try { await Promise.all([load(), loadLive()]); build(); } catch (e) { started = false; console.error('Motherboard could not start:', e); return; } finally { document.body.classList.remove('mb-wait'); }
  inboxList().catch(e => IN.list.replaceChildren(H('p', 'note', e.message)));
  MAIL.refresh();
  setInterval(refresh, 60000); setInterval(watch, 15000); setInterval(live5, 5000); live5(); document.addEventListener('visibilitychange', refresh);
}
window.addEventListener('prephub-manager-authenticated', start);
if (typeof managerSession !== 'undefined' && managerSession) start();
