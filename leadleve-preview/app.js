/* PREPHUB Workspace – member app (login, CRM, lead profile, pipeline setup). */
let TOKEN = null; try { TOKEN = localStorage.getItem('ph_ws_session'); } catch (e) {}
async function api(action, body = {}) {
  if (S.sample && action === 'toggle_step' && sampleAct(action, body)) return { ok: true, sample: true };
  const res = await fetch(PH_CONFIG.api, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(TOKEN ? { 'x-ws-session': TOKEN } : {}) },
    body: JSON.stringify({ action, ...body }) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const err = new Error(data.error || 'Something went wrong.'); err.status = res.status; throw err; }
  return data;
}
async function bapi(action, body = {}) {
  if (S.sample && ['set_score', 'prepared', 'set_recurring', 'mark_closed', 'move_stage'].includes(action) && sampleAct(action, body)) return { ok: true, sample: true };
  const res = await fetch(PH_CONFIG.api.replace('workspace-api', 'leadleve-booking'), { method: 'POST', headers: { 'Content-Type': 'application/json', ...(TOKEN ? { 'x-ws-session': TOKEN } : {}) },
    body: JSON.stringify({ action, ...body }) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Something went wrong.');
  return data;
}
function setToken(t) { TOKEN = t; try { t ? localStorage.setItem('ph_ws_session', t) : localStorage.removeItem('ph_ws_session'); } catch (e) {} }
const app = document.getElementById('app');
const S = { user: null, ws: null, tab: 'crm', leadId: null, leads: [], steps: [], progress: [] };

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const daysIn = (d) => Math.max(1, Math.ceil((Date.now() - new Date(d)) / 864e5));
const name = (l) => esc([l.first_name, l.last_name].filter(Boolean).join(' ') || 'Unnamed lead');

/* ---------- auth (light glass) ---------- */
const CITIES = { FL: ['Miami', 'Fort Lauderdale', 'Orlando', 'Tampa'], GA: ['Atlanta', 'Savannah'] };
const LEVE = { 'Mortgage': 'Mortgage Leve', 'Credit Repair': 'Credit Leve', 'Real Estate': 'Real Estate Leve' };
function authFrame(inner) {
  app.innerHTML = `<div class="auth">
    <div class="auth-top"><a href="/" class="mark"><span>LEAD</span>LEVE</a><a href="/" class="linkbtn">Back to site</a></div>
    <div class="auth-panel">${inner}</div></div>`;
}
function renderLogin(note = '', email = '') {
  if (email) return renderCode(email, note);
  authFrame(`
    <div class="label">Members</div><h1>Welcome back</h1>
    <form id="loginForm">
      <label class="fl"><span>Email</span><input class="input" type="email" name="email" required placeholder="you@yourcompany.com" autocomplete="email"></label>
      <button class="btn navy-btn" type="submit">Send my login code</button>
      <div class="msg" style="text-align:center;color:${note ? 'var(--red)' : 'var(--muted)'}">${esc(note) || 'We email you a 6-digit code. No password to remember.'}</div>
      <div style="display:flex;justify-content:center;gap:22px;flex-wrap:wrap"><button type="button" class="linkbtn" id="toAccess">Have an access code?</button><button type="button" class="linkbtn" id="toSignup">New here? Get started</button></div>
    </form>`);
  document.getElementById('toSignup').onclick = () => renderSignup();
  document.getElementById('toAccess').onclick = () => renderAccess();
  document.getElementById('loginForm').onsubmit = async (e) => {
    e.preventDefault();
    const em = e.target.email.value.trim();
    const btn = e.target.querySelector('button[type=submit]'); btn.disabled = true; btn.textContent = 'Sending…';
    try { await api('send_code', { email: em }); renderCode(em); } catch (err) { renderLogin(err.message); }
  };
}

function renderAccess(note = '') {
  authFrame(`
    <div class="label">Members</div><h1>Enter your access code</h1>
    <div class="msg" style="margin-top:8px">Type the 6-digit access code for your account.</div>
    <form id="accessForm">
      <input class="input" name="code" inputmode="numeric" autocomplete="off" maxlength="6" required placeholder="••••••"
        style="font-size:32px;letter-spacing:.5em;text-align:center;height:68px" aria-label="6-digit access code">
      <button class="btn navy-btn" type="submit">Log in</button>
      <div class="msg" style="text-align:center;color:${note ? 'var(--red)' : 'var(--muted)'}">${esc(note) || 'No email needed.'}</div>
      <div style="display:flex;justify-content:center"><button type="button" class="linkbtn" id="toEmail">Log in with email instead</button></div>
    </form>`);
  const f = document.getElementById('accessForm'); f.code.focus();
  f.onsubmit = async (e) => { e.preventDefault(); const btn = f.querySelector('button[type=submit]'); btn.disabled = true; btn.textContent = 'Checking…';
    try { const { token } = await api('code_login', { code: f.code.value.trim() }); setToken(token); location.href = '/app/'; }
    catch (err) { renderAccess(err.message); } };
  document.getElementById('toEmail').onclick = () => renderLogin();
}

function renderSignup(note = '') {
  authFrame(`
    <div class="steps-row"><span class="on">Account</span><span>Payment</span><span>Calendar</span></div>
    <h1>Claim your seat</h1>
    <div class="msg" style="margin-top:8px">Create your LeadLeve account. Next you'll add a card and set your calendar.</div>
    <form id="signupForm">
      <div class="fl"><span>Industry</span><div class="pickwords" id="pwInd">${Object.keys(LEVE).map((x) => `<button type="button" class="pw${S.industry === x ? ' on' : ''}" data-v="${x}">${x}</button>`).join('')}</div></div>
      <div class="fl"><span>City</span><div id="pwCity" style="display:flex;flex-direction:column;gap:8px">${Object.entries(CITIES).map(([st, list]) => `<div class="pickwords"><span style="font-size:16px;font-weight:800;color:var(--navy);align-self:center;min-width:78px">${st === 'FL' ? 'Florida' : 'Georgia'}</span>${list.map((c) => `<button type="button" class="pw${S.city === c && S.state === st ? ' on' : ''}" data-st="${st}" data-c="${c}">${c}</button>`).join('')}</div>`).join('')}</div></div>
      <label class="fl"><span>Your name</span><input class="input" name="name" required autocomplete="name" placeholder="First and last name"></label>
      <label class="fl"><span>Company</span><input class="input" name="company" autocomplete="organization" placeholder="Optional"></label>
      <label class="fl"><span>Email</span><input class="input" type="email" name="email" required autocomplete="email" placeholder="you@yourcompany.com"></label>
      <button class="btn" type="submit">Create my account</button>
      <div class="msg" style="text-align:center;color:${note ? 'var(--red)' : 'var(--muted)'}">${esc(note) || 'We email you a 6-digit code to confirm your email.'}</div>
      <button type="button" class="linkbtn" id="haveAccount">I already have an account</button>
    </form>`);
  const f = document.getElementById('signupForm');
  f.querySelectorAll('#pwInd .pw').forEach((b) => (b.onclick = () => { S.industry = b.dataset.v; f.querySelectorAll('#pwInd .pw').forEach((x) => x.classList.toggle('on', x === b)); }));
  f.querySelectorAll('#pwCity .pw').forEach((b) => (b.onclick = () => { S.city = b.dataset.c; S.state = b.dataset.st; f.querySelectorAll('#pwCity .pw').forEach((x) => x.classList.toggle('on', x === b)); }));
  f.onsubmit = async (e) => {
    e.preventDefault();
    if (!S.industry) return renderSignup('Choose your industry.');
    if (!S.city) return renderSignup('Choose your city.');
    const btn = f.querySelector('button[type=submit]'); btn.disabled = true; btn.textContent = 'Creating…';
    try {
      const em = f.email.value.trim();
      await api('signup', { name: f.name.value.trim(), company: f.company.value.trim(), email: em, state: S.state, city: S.city, industry: S.industry.toLowerCase() });
      renderCode(em);
    } catch (err) { renderSignup(err.message); }
  };
  document.getElementById('haveAccount').onclick = () => renderLogin();
}

function renderCode(email, note = '') {
  authFrame(`
    <div class="label">Check your email</div><h1>Enter your code</h1>
    <div class="msg" style="margin-top:8px">If this email has an account, we sent a 6-digit code to <strong style="color:var(--navy)">${esc(email)}</strong>.</div>
    <form id="codeForm">
      <input class="input" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" required placeholder="••••••"
        style="font-size:32px;letter-spacing:.5em;text-align:center;height:68px" aria-label="6-digit code">
      <button class="btn navy-btn" type="submit">Log in</button>
      <div class="msg" style="text-align:center;color:${note ? 'var(--red)' : 'var(--muted)'}">${esc(note) || 'The code works for 1 hour.'}</div>
      <div style="display:flex;justify-content:center;gap:22px"><button type="button" class="linkbtn" id="resend">Send a new code</button><button type="button" class="linkbtn" id="change">Use a different email</button></div>
    </form>`);
  const f = document.getElementById('codeForm');
  f.code.focus();
  f.onsubmit = async (e) => {
    e.preventDefault();
    try { const { token } = await api('verify_code', { email, code: f.code.value.trim() }); setToken(token); location.href = '/app/'; }
    catch (err) { renderCode(email, err.message + ' Check it or send a new one.'); }
  };
  document.getElementById('resend').onclick = async () => { try { await api('send_code', { email }); renderCode(email); } catch (err) { renderCode(email, err.message); } };
  document.getElementById('change').onclick = () => renderLogin();
}

/* ---------- data ---------- */
async function loadPipeline() {
  const d = await api('pipeline');
  S.agreement = d.workspace?.industry === 'real estate' ? await api('agreement') : null;
  try { S.card = (await api('card_info')).card || null; } catch (e) { S.card = S.card || null; }
  S.user = { email: d.email }; S.ws = d.workspace; try { S.range = S.range || localStorage.getItem('ll_range_' + d.workspace.id) || 'all'; } catch (e) {} S.cal = d.calendar || {}; S.leadsThisMonth = d.leadsThisMonth || 0; S.shop = d.shop || { available: 0, unit_cents: 0, credit_cents: 0, purchases: [] }; try { S.book = await bapi('prefs_get'); } catch (e) { S.book = null; } try { S.seat = await bapi('seat'); } catch (e) { S.seat = null; } S.leads = d.leads; S.steps = d.steps; S.progress = d.progress; S.pilot = /^all cities$/i.test(S.ws.city || ''); applySample();
}
/* ---------- sample mode: new members see a labeled sample CRM + a guided tour until their first clients arrive ---------- */
function sampleCalls() {
  // Sample calls land inside this member's own hours, like real bookings do.
  const rules = (S.cal && S.cal.rules) || [], calls = [], who = [['Kevin P.', '4705550133'], ['Maria L.', '4045550101'], ['Vanessa R.', '6785550120']];
  for (let i = 1; i <= 14 && calls.length < 3; i++) { const x = new Date(Date.now() + i * 864e5); const r = rules.find((q) => q.weekday === x.getDay()); if (!r) continue;
    const [h, m] = String(r.start_time).split(':').map(Number); x.setHours(h + 1, m, 0, 0); calls.push({ starts_at: x.toISOString(), status: 'booked', charged_cents: 0, name: who[calls.length][0], phone: who[calls.length][1], sample: true }); }
  return calls;
}
function applySample() {
  S.sample = !S.leads.length;
  if (!S.sample) { S.sampleState = null; return; }
  if (!S.steps.filter((x) => x.stage === 'engaged').length) S.steps = S.steps.concat([
    { id: 'ss1', stage: 'engaged', position: 1, label: 'Intro call done' }, { id: 'ss2', stage: 'engaged', position: 2, label: 'Report reviewed' }, { id: 'ss3', stage: 'engaged', position: 3, label: 'Plan sent' }]);
  if (!S.sampleState) {
    const d = (n) => new Date(Date.now() - n * 864e5).toISOString(), cr = S.ws.industry === 'credit repair';
    const L = (id, f, l, ph, sec, sc, ago, x = {}) => ({ id, first_name: f, last_name: l, phone: ph, email: f.toLowerCase() + '@example.com', section: sec, credit_score: cr ? sc : null, created_at: d(ago), sample: true, ...x });
    const leads = [L('s1', 'Maria', 'Lopez', '4045550101', 'new', 592, 1), L('s2', 'Darnell', 'Wright', '4045550144', 'new', 560, 2),
      L('s3', 'Vanessa', 'Reid', '6785550120', 'engaged', 618, 5), L('s4', 'Kevin', 'Price', '4705550133', 'engaged', 645, 8),
      L('s5', 'Tasha', 'Green', '4045550188', 'ready', 652, 12, cr ? { completed_at: d(1) } : {}), L('s6', 'Andre', 'Mills', '6785550177', 'client', 661, 20, { closed_at: d(3), recurring: true })];
    const eng = S.steps.filter((x) => x.stage === 'engaged').map((x) => x.id), prog = [];
    const give = (lid, n) => eng.slice(0, n).forEach((sid) => prog.push({ lead_id: lid, step_id: sid }));
    give('s3', 1); give('s4', Math.max(1, eng.length - 1)); give('s5', eng.length); give('s6', eng.length);
    // Sample calls land inside this member's own hours, like real bookings do.
    const calls = sampleCalls();
    const cities = S.pilot ? ['Atlanta', 'Orlando', 'Miami', 'Atlanta', 'Tampa', 'Orlando'] : null;
    leads.forEach((l, i) => (l.city = cities ? cities[i] : S.ws.city));
    S.sampleState = { leads, prog, calls };
  }
  if (!S.sampleState.calls.length && S.cal && (S.cal.rules || []).length) S.sampleState.calls = sampleCalls();
  S.leads = S.sampleState.leads; S.progress = S.sampleState.prog;
}
const allBookings = () => { const real = (S.book && S.book.bookings) || []; return real.length || !S.sample ? real : S.sampleState.calls; };
function toast(t) { let el = document.getElementById('toast'); if (!el) { el = document.createElement('div'); el.id = 'toast'; document.body.appendChild(el); }
  el.textContent = t; el.className = 'toast on'; clearTimeout(el._t); el._t = setTimeout(() => (el.className = 'toast'), 2600); }
function sampleAct(action, b) {
  const l = S.leads.find((x) => x.id === b.leadId); if (!l) return false;
  if (action === 'set_score') { const sc = Math.round(Number(b.score)); if (!(sc >= 300 && sc <= 850)) throw new Error('Enter a score from 300 to 850.'); l.credit_score = sc; }
  else if (action === 'prepared') { if (!(l.credit_score >= 640)) throw new Error("Update the client's credit score to 640 or higher first."); l.completed_at = new Date().toISOString(); }
  else if (action === 'set_recurring') l.recurring = b.on === true;
  else if (action === 'mark_closed') { l.section = 'client'; l.closed_at = new Date().toISOString(); }
  else if (action === 'move_stage') { l.section = b.section; if (b.section === 'client') l.closed_at = l.closed_at || new Date().toISOString(); }
  else if (action === 'toggle_step') { const i = S.progress.findIndex((p) => p.lead_id === l.id && p.step_id === b.stepId); if (i >= 0) S.progress.splice(i, 1); else S.progress.push({ lead_id: l.id, step_id: b.stepId });
    if (l.section !== 'client') { const n = doneCount(l.id), t = engagedSteps().length; l.section = n === 0 ? 'new' : n >= t ? 'ready' : 'engaged'; } }
  else return false;
  toast('Sample only: this shows how it works. Nothing was saved.'); return true;
}
const engagedSteps = () => S.steps.filter((x) => x.stage === 'engaged');
const doneCount = (leadId) => S.progress.filter((p) => p.lead_id === leadId && engagedSteps().some((s) => s.id === p.step_id)).length;

/* ---------- shell ---------- */
function shell(inner) {
  const tabs = [['crm', 'CRM'], ['clients', 'Get clients'], ['setup', 'Engagement setup'], ['webinar', 'Webinar'], ['calendar', 'Calendar']].concat(S.agreement?.required ? [['agreement', 'Agreement']] : []);
  app.innerHTML = `
  <div class="shell">
    <nav>
      <a class="mark" href="/" style="padding:0 10px;text-decoration:none;color:inherit;display:block"><span>LEAD</span>LEVE</a>
      <div class="label" style="padding:0 10px 18px">${esc(S.ws.department)}</div>
      ${tabs.map(([k, v]) => `<button data-tab="${k}" class="${S.tab === k ? 'on' : ''}">${v}</button>`).join('')}
      <button id="navTour" class="navtour">↺ Replay tour</button>
      <div class="who"><strong style="color:var(--navy);font-size:13px">${esc(S.ws.name)}</strong><br>LeadLeve member<br>${esc(S.user.email)}<br><button id="cardBtn" class="linkbtn" style="padding:4px 0;border:none;background:none;color:var(--navy);font-size:12px;font-weight:700;cursor:pointer;text-decoration:underline">${S.card ? 'Card: ' + esc(cardTxt(S.card)) + ' · Update' : 'Add a card on file'}</button><br><button id="cancelMem" class="linkbtn" style="padding:4px 0;border:none;background:none;color:var(--muted);font-size:12px;cursor:pointer;text-decoration:underline">Cancel membership</button><br><button id="out" style="padding:6px 0;border:none;background:none;color:var(--red);font-weight:600">Log out</button></div>
    </nav>
    <main>${inner}</main>
  </div>`;
  app.querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => go(b.dataset.tab)));
  const cb = document.getElementById('cardBtn'); if (cb) cb.onclick = () => renderCard();
  const nt = document.getElementById('navTour'); if (nt) nt.onclick = () => tour(0);
  const cm = document.getElementById('cancelMem'); if (cm) cm.onclick = async () => {
    const trial = S.ws.billing_status === 'trialing', ends = S.ws.trial_ends_at ? new Date(S.ws.trial_ends_at).toLocaleDateString() : null;
    const msg = trial ? `Cancel your membership?\n\nYou're in your free trial${ends ? ' (ends ' + ends + ')' : ''}, so you won't be charged anything.` : 'Cancel your membership?\n\nYour free trial is over, so this month is already paid and non-refundable. Your membership stays on until the end of this month, then stops. No more charges after that.';
    if (!confirm(msg)) return;
    try { const r = await bapi('cancel_membership'); toast(r.trial ? 'Canceled. You were not charged.' : 'Canceled. No more charges after this period.'); await loadPipeline(); render(); } catch (e) { alert(e.message); } };
  document.getElementById('out').onclick = async () => { try { await api('logout'); } catch (e) {} setToken(null); location.reload(); };
}
function go(tab, leadId = null) { S.tab = tab; S.leadId = leadId; render(); }

/* ---------- CRM ---------- */
const STAGES = [['new', 'New / Not Engaged', '#D22630', 'Just came in. Reach out and get them engaged.'],
  ['engaged', 'Engaged / Preparation', '#021124', 'Working through your engagement points.'],
  ['ready', 'Engaged / Processing', '#1F8A5B', 'Every engagement point done. They are in your process now.'],
  ['client', 'Engaged / Closed', '#D22630', 'Customers. They signed up with you.']];
const stageName = (k) => (STAGES.find((x) => x[0] === k) || [0, 'New / Not Engaged'])[1];
const sinceDays = (t) => Math.max(0, Math.floor((Date.now() - Date.parse(t || Date.now())) / 864e5));
function statusBadge(l) {
  const cr = S.ws.industry === 'credit repair';
  if (l.section === 'client') return `<span class="bd ok">${l.recurring ? 'Recurring' : 'Customer'}</span>`;
  if (cr && l.completed_at) return '<span class="bd ok">640+ Prepared</span>';
  const idle = sinceDays(l.last_activity_at || l.created_at);
  return idle >= 2 ? `<span class="bd stall">Stalled ${idle}d</span>` : '<span class="bd move">Moving</span>';
}
function nextStep(l) {
  const cr = S.ws.industry === 'credit repair', sc = Number(l.credit_score) || 0;
  if (l.section === 'new') return 'Call them and get them engaged';
  if (l.section === 'engaged') { const done = new Set(S.progress.filter((p) => p.lead_id === l.id).map((p) => p.step_id)); const n = engagedSteps().find((x) => !done.has(x.id)); return n ? 'Next point: ' + n.label : 'Finish their engagement points'; }
  if (l.section === 'ready') return cr ? (l.completed_at ? 'Close them as a customer' : sc >= 640 ? 'Tap 640+ Prepared' : 'Get their score to 640+') : 'Close them as a customer';
  return l.recurring ? 'On recurring payment' : 'Set up their recurring payment';
}
const isDone = (leadId, stepId) => S.progress.some((p) => p.lead_id === leadId && p.step_id === stepId);
const isStalled = (l) => l.section !== 'client' && sinceDays(l.last_activity_at || l.created_at) >= 2;
function stageMeter(list) {
  const steps = engagedSteps(), tot = list.length * steps.length, done = list.reduce((n, l) => n + doneCount(l.id), 0), pct = tot ? Math.round(done / tot * 100) : 0;
  return `<div class="phs-meter"><div><div class="phs-ml">Engagement meter</div><div class="msg">Engagement points done in this stage</div></div>
    <div class="phs-mbar"><i style="width:${pct}%"></i></div><div class="phs-mv"><b>${pct}%</b><span>${done} of ${tot} points</span></div></div>`;
}
function stageTiles(list, stage) {
  const steps = engagedSteps(); if (!steps.length) return '';
  return `<div class="phs-tiles" style="grid-template-columns:repeat(${Math.min(4, steps.length)},minmax(0,1fr))">${steps.map((st) => {
    const done = list.filter((l) => isDone(l.id, st.id)), not = list.filter((l) => !isDone(l.id, st.id));
    const mv = list.filter((l) => !isStalled(l)).length, sl = list.length - mv, f = list.length ? done.length / list.length : 0;
    const C = 2 * Math.PI * 23;
    return `<div class="phs-tile"><div class="phs-th"><div class="ring"><svg viewBox="0 0 54 54"><circle cx="27" cy="27" r="23"/><circle cx="27" cy="27" r="23" class="on" style="stroke-dasharray:${C * f} ${C}"/></svg><b>${done.length}</b></div>
      <div><div class="phs-tn">${esc(st.label)}</div><div class="msg">${mv} moving · ${sl} stalled</div></div></div>
      ${stage !== 'engaged' ? '' : `<div class="phs-rows"><div><span>Done</span><b>${done.length}</b></div><div><span>Not yet</span><b>${not.length}</b></div><div><span>Stalled 2+ days</span><b>${not.filter(isStalled).length}</b></div></div>`}</div>`; }).join('')}</div>`;
}
function moveMenu(l) {
  return `<details class="mv" data-mv="${l.id}"><summary>↓ Move</summary><div class="dd-m mv-m">${STAGES.filter(([k]) => k !== l.section).map(([k, t, c]) => `<button data-move="${l.id}" data-to="${k}"><span class="dot" style="background:${c}"></span>${t}</button>`).join('')}</div></details>`;
}
function clientTable(list, stage) {
  const cr = S.ws.industry === 'credit repair', city = S.pilot || cityCount() > 1, steps = engagedSteps(), total = steps.length;
  if (!list.length) return '<div class="msg phs-none">None right now.</div>';
  S.sel = S.sel || {}; const nSel = list.filter((l) => S.sel[l.id]).length;
  return `${nSel ? `<div class="phs-bulk"><b>${nSel} selected</b><span class="msg">Move to</span>${STAGES.filter(([k]) => k !== stage).map(([k, t]) => `<button class="cd-btn" data-bulk="${stage}" data-to="${k}">${t}</button>`).join('')}<button class="phs-clear" data-clear="${stage}">Clear</button></div>` : ''}
  <div class="phs-wrap"><table class="phs-t"><thead><tr><th class="ck"><input type="checkbox" data-all="${stage}"${nSel === list.length ? ' checked' : ''} aria-label="Select all"></th><th>Name</th><th>Phone</th>${city ? '<th>City</th>' : ''}${cr ? '<th>Credit</th>' : ''}<th>Engagement</th><th>Points</th><th>Days in system</th><th>Status</th><th>Move</th></tr></thead><tbody>
    ${list.map((l) => { const d = doneCount(l.id), sc = Number(l.credit_score) || 0, day = daysIn(l.created_at), pct = total ? Math.round(d / total * 100) : 0;
      return `<tr data-open="${l.id}" tabindex="0"><td class="ck"><input type="checkbox" data-sel="${l.id}"${S.sel[l.id] ? ' checked' : ''} aria-label="Select ${name(l)}"></td><td><b class="phs-name">› ${name(l)}</b></td><td class="mono">${esc(telFmt(l.phone)) || '—'}</td>
        ${city ? `<td>${esc(l.city || 'Other')}</td>` : ''}${cr ? `<td><b${sc >= 640 ? ' style="color:#1F8A5B"' : ''}>${sc || '—'}</b></td>` : ''}
        <td><div class="mini w"><i style="width:${pct}%"></i></div><span class="sm b" style="white-space:nowrap">${pct}% · ${d} of ${total}</span></td>
        <td><div class="trk">${steps.map((st) => `<button class="tk${isDone(l.id, st.id) ? ' on' : ''}" data-tk="${l.id}" data-step2="${st.id}" title="${esc(st.label)}${isDone(l.id, st.id) ? ' · done' : ' · tap to mark done'}">${esc((st.label.trim()[0] || '•').toUpperCase())}</button>`).join('')}</div></td>
        <td><span class="sm b">Day ${day}</span><div class="mini red"><i style="width:${Math.min(100, day / 30 * 100)}%"></i></div></td><td>${statusBadge(l)}</td><td>${moveMenu(l)}</td></tr>`; }).join('')}
  </tbody></table></div>`;
}
function clientDash(l) {
  const cr = S.ws.industry === 'credit repair', sc = Number(l.credit_score) || 0, total = engagedSteps().length, d = doneCount(l.id);
  const cell = (label, val, extra = '', cls = '') => `<div class="cd-cell ${cls}"><div class="cd-l">${label}</div><div class="cd-v">${val}</div>${extra}</div>`;
  return `<div class="cd-bg" id="cdBg"><div class="cd" role="dialog" aria-label="${name(l)}">
    <div class="cd-h"><div><h2>${name(l)}</h2><span class="cd-eyebrow">Client dashboard</span></div><button class="cd-x" id="cdX" aria-label="Close">×</button></div>
    <div class="cd-grid">
      ${cell('Came in', new Date(l.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }))}
      ${cell('Days in system', 'Day ' + daysIn(l.created_at))}
      ${cell('City', esc(l.city || S.ws.city || '—'))}
      ${cr ? cell('Credit score', `${sc || '—'} <span class="cd-sub">goal 640+</span>`, l.completed_at ? `<div class="cd-sub ok">✓ Prepared · sent ${new Date(l.completed_at).toLocaleDateString()}</div>`
        : `<form class="cd-score" data-scoreform="${l.id}"><input class="input" name="score" inputmode="numeric" placeholder="New score"><button class="cd-btn" type="submit">Save</button></form>`, 'wide" data-tour="score-' + l.id) : ''}
      ${cell('Engagement', `<span class="cd-bar"><i style="width:${total ? d / total * 100 : 0}%"></i></span><span class="cd-sub">${d} of ${total}</span>`, `<a href="#" data-lead="${l.id}" class="cd-link">Open engagement points ›</a>`, (cr ? '' : 'wide') + '" data-tour="eng-' + l.id)}
      ${cell('Status', stageName(l.section) + ' ' + statusBadge(l))}
      ${cell('Next step', esc(nextStep(l)), '', 'wide')}
    </div>
    <div class="cd-acts" data-tour="pay-${l.id}">
      ${l.phone ? `<a class="cd-pill" data-lead="${l.id}" href="tel:${esc(String(l.phone).replace(/[^0-9+]/g, ''))}">${esc(telFmt(l.phone))}</a>` : ''}
      ${l.email ? `<a class="cd-pill light" href="mailto:${esc(l.email)}">Email</a>` : ''}
      <label class="sw cd-sw"><input type="checkbox" data-rec="${l.id}" ${l.recurring ? 'checked' : ''}><span></span><b>Recurring payment</b></label>
      <span style="flex:1"></span>
      ${cr && !l.completed_at && sc >= 640 ? `<button class="cd-btn green" data-prep="${l.id}">640+ Prepared</button>` : ''}
      ${l.section === 'client' ? `<span class="cd-sub">Customer since ${l.closed_at ? new Date(l.closed_at).toLocaleDateString() : '—'}</span>` : `<button class="cd-btn red" data-close="${l.id}">Mark closed</button>`}
    </div>
    <div class="cd-calls" data-calls="${l.id}"><div class="cd-l">Call summaries</div><div class="cd-sub">Loading…</div></div></div></div>`;
}
const cityCount = () => new Set(S.leads.map((l) => l.city || 'Other')).size;
function cityMenu() {
  const cs = {}; S.leads.forEach((l) => { const c = l.city || 'Other'; cs[c] = (cs[c] || 0) + 1; });
  const keys = Object.keys(cs).sort((a, b) => cs[b] - cs[a]);
  if (keys.length < 2 && !S.pilot) return '';
  if (S.cityF && !cs[S.cityF]) S.cityF = null;
  return `<details class="dd" data-tour="cities"><summary><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/></svg>${esc(S.cityF || 'All cities')}<span class="dd-c">▾</span></summary>
    <div class="dd-m"><button data-city=""${!S.cityF ? ' class="on"' : ''}>All cities<b>${S.leads.length}</b></button>${keys.map((k) => `<button data-city="${esc(k)}"${S.cityF === k ? ' class="on"' : ''}>${esc(k)}<b>${cs[k]}</b></button>`).join('')}</div></details>`;
}
const RANGES = [['today', 'Today'], ['week', 'This week'], ['30', 'Last 30 days'], ['365', 'Last 12 months'], ['all', 'All time']];
function inRange(l) {
  const r = S.range || 'all'; if (r === 'all') return true;
  const t = Date.parse(l.created_at), d = new Date(); d.setHours(0, 0, 0, 0);
  if (r === 'today') return t >= d.getTime();
  if (r === 'week') { const w = new Date(d); w.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return t >= w.getTime(); }
  return t >= Date.now() - Number(r) * 864e5;
}
function rangeMenu() {
  const cur = RANGES.find((x) => x[0] === (S.range || 'all'));
  return `<details class="dd"><summary><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>${cur[1]}<span class="dd-c">▾</span></summary>
    <div class="dd-m">${RANGES.map(([k, t]) => `<button data-range="${k}"${(S.range || 'all') === k ? ' class="on"' : ''}>${t}</button>`).join('')}</div></details>`;
}
function priorities(list) {
  let done = {}; try { done = JSON.parse(localStorage.getItem('ll_prio_' + S.ws.id) || '{}'); } catch (e) {}
  const today = new Date().toDateString();
  const q = list.filter((l) => l.section !== 'client' && done[l.id] !== today)
    .map((l) => ({ l, idle: sinceDays(l.last_activity_at || l.created_at) })).sort((a, b) => b.idle - a.idle).slice(0, 20);
  return `<section class="prio" data-tour="prio"><div class="prio-h"><div><div class="prio-eye"><span class="live"></span>Live queue · Worst first</div>
    <h2>Top Priorities <span class="phs-n">${q.length}</span></h2></div></div>
    ${q.length ? `<div class="prio-list">${q.map(({ l, idle }, i) => `<div class="prio-row" data-open="${l.id}">
      <span class="prio-i">${String(i + 1).padStart(2, '0')}</span>
      <div class="prio-who"><b>${name(l)}</b><span>${esc(telFmt(l.phone)) || 'Phone unavailable'}</span><small><i style="background:${(STAGES.find((x) => x[0] === l.section) || [])[2] || '#021124'}"></i>${stageName(l.section)}</small></div>
      <div class="prio-st"><b>${idle}d</b><span>${idle >= 2 ? 'Stalled' : 'In system'}</span></div>
      <div class="prio-nx"><span>Next</span><b>${esc(nextStep(l))}</b></div>
      <div class="prio-acts">${l.phone ? `<a class="pa" data-lead="${l.id}" href="tel:${esc(String(l.phone).replace(/[^0-9+]/g, ''))}" title="Call" data-stop>☎</a>` : ''}<button class="pa" title="Open" data-open-btn="${l.id}">↗</button><button class="pa ok" title="Done for today" data-prio-done="${l.id}">✓</button></div></div>`).join('')}</div>`
      : '<div class="msg" style="padding:18px 4px">No clients need attention.</div>'}</section>`;
}
function crmView() {
  S.stOpen = S.stOpen || {};
  const inCity = (l) => (!S.cityF || (l.city || 'Other') === S.cityF) && inRange(l);
  const pool = S.leads.filter(inCity), total = pool.length;
  const by = (s) => pool.filter((l) => l.section === s);
  const counter = (v, label, color) => `<div class="counter"><div class="n">${v}</div><div class="label">${label.replace(' / ', ' /<br>')}</div><div class="cbar"><i style="width:${total ? v / total * 100 : 0}%;background:${color}"></i></div></div>`;
  const nx = upcoming()[0], dep = String(S.ws.department || 'LeadLeve').split(' ');
  const word = dep.length > 1 ? `${esc(dep.slice(0, -1).join(' '))}<span>${esc(dep[dep.length - 1])}</span>` : esc(dep[0]);
  const open = S.leads.find((l) => l.id === S.open), rl = RANGES.find((x) => x[0] === (S.range || 'all'))[1];
  return `${seatBanner()}${nx ? `<a href="#" class="call nextcall" id="nextCall" style="text-decoration:none;color:inherit;margin-bottom:18px"><span class="live"></span><div style="flex:1"><div class="label" style="color:var(--red)">Next booked call</div><b style="font-size:18px">${esc(nx.name || 'Client')} · ${fmtCallDay(new Date(nx.starts_at))} at ${fmtCallTime(new Date(nx.starts_at))}</b></div><span class="msg">${upcoming().length} upcoming ›</span></a>` : ''}
  <div class="crm-top"><div class="crm-eyebrow">Client pipeline${S.sample ? ' · Sample' : ''}</div><button class="btn addbtn" id="addLead">+ ADD CLIENT</button></div>
  ${S.sample ? `<section class="samplebar"><div style="flex:1"><b>This is a sample of your ${esc(S.ws.department)} CRM.</b><div class="msg">These are made-up clients so you can see how everything works. Once you get clients, your real clients replace the sample right here.</div></div><button class="btn ghost" id="tourBtn">↺ Replay tour</button></section>` : ''}
  <section class="crm-hero">
    <div class="crm-hrow"><h1 class="wm" data-tour="title">${word}</h1><span class="crm-show">Showing · ${esc(rl)}${S.cityF || S.pilot || cityCount() > 1 ? ' · ' + esc(S.cityF || 'All cities') : ''}</span><span style="flex:1"></span>${cityMenu()}${rangeMenu()}</div>
    <div class="counters" data-tour="counters">${STAGES.map(([k, t, c]) => counter(by(k).length, t, c)).join('')}${counter(total, 'All clients', '#021124')}</div>
    ${priorities(pool)}
  </section>
  <section class="phs-outer"><div class="wm wm-sm">${word}</div>
  ${STAGES.map(([k, t, c, hint]) => { const list = by(k); return `<section class="phs">
    <div class="phs-h"><h2><span class="dot" style="background:${c}"></span>${t} <span class="phs-n">${list.length}</span></h2><span class="msg">${hint}</span></div>
    ${stageMeter(list)}${stageTiles(list, k)}
    <details class="phs-all" data-stage="${k}"${S.stOpen[k] ? ' open' : ''}><summary><span class="phs-car">▸</span>All clients <span class="phs-n2">${list.length}</span></summary>${clientTable(list, k)}</details></section>`; }).join('')}
  </section>
  ${open ? clientDash(open) : ''}`;
}

/* ---------- lead profile ---------- */
function leadView() {
  const l = S.leads.find((x) => x.id === S.leadId);
  if (!l) return '<div class="empty">Lead not found.</div>';
  const steps = engagedSteps();
  const done = new Set(S.progress.filter((p) => p.lead_id === l.id).map((p) => p.step_id));
  return `
  <a href="#" id="back" style="font-size:13px;font-weight:700">← Back to CRM</a>
  <section class="card" style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:20px;align-items:center">
    <div><div class="label">${esc(l.section)} · Day ${daysIn(l.created_at)}</div>
      <h1 style="margin:4px 0;font-size:40px;font-weight:900;letter-spacing:-.02em">${name(l)}</h1>
      <div class="msg" style="font-size:15px">${esc(l.phone)} · ${esc(l.email)} ${l.state ? '· ' + esc(l.state) : ''}</div></div>
    <div style="display:flex;gap:10px">${l.phone ? `<a class="btn" data-lead="${l.id}" style="display:flex;align-items:center" href="tel:${esc(l.phone)}">Call</a><a class="btn ghost" style="display:flex;align-items:center" href="sms:${esc(l.phone)}">Text</a>` : ''}</div>
  </section>
  <section class="card" style="display:flex;flex-direction:column;gap:16px">
    <h2 style="margin:0;font-size:22px;font-weight:800">${esc(S.ws.department)} track</h2>
    ${steps.length ? `<div style="display:grid;grid-template-columns:repeat(${steps.length},minmax(0,1fr));gap:10px">
      ${steps.map((s) => `<button data-step="${s.id}" style="text-align:left;border:none;background:none;padding:0;display:flex;flex-direction:column;gap:8px">
        <div style="height:6px;border-radius:6px;background:${done.has(s.id) ? '#021124' : '#E2E7F0'}"></div>
        <strong style="font-size:13px">${esc(s.label)}</strong><span class="msg">${done.has(s.id) ? 'Done' : 'Tap to mark done'}</span></button>`).join('')}</div>`
      : '<div class="empty">No engagement points yet. Set them up in Engagement setup.</div>'}
  </section>
  ${completeCard(l)}
  ${l.section === 'client' ? `<section class="card" style="display:flex;align-items:center;gap:14px"><div style="width:36px;height:36px;border-radius:50%;background:var(--red);color:#fff;display:flex;align-items:center;justify-content:center;font-weight:900">✓</div><div><div class="label">Closed</div><strong>Signed up with you</strong>${l.closed_at ? ' · ' + new Date(l.closed_at).toLocaleDateString() : ''}</div></section>`
    : `<section class="card" style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:16px"><div><div class="label">Signed up with you?</div><strong style="font-size:18px">Move this client to Closed</strong></div><button class="btn" id="markClosed">MARK CLOSED</button></section>`}`;
}

const MILESTONES = { 'credit repair': 'Credit repair complete: 640+ credit score', 'tax': '2 years of tax returns filed' };
function completeCard(l) {
  const m = MILESTONES[S.ws.industry]; if (!m) return '';
  if (l.completed_at) return `<section class="card" style="display:flex;align-items:center;gap:14px"><div style="width:36px;height:36px;border-radius:50%;background:#021124;color:#fff;display:flex;align-items:center;justify-content:center;font-weight:900">✓</div><div><div class="label">Complete</div><strong>${esc(m)}</strong> · ${new Date(l.completed_at).toLocaleDateString()}</div></section>`;
  return `<section class="card" style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:16px">
    <div><div class="label">When you're done</div><strong style="font-size:18px">${esc(m)}</strong>
      ${S.ws.industry === 'tax' ? `<label style="display:flex;gap:8px;align-items:center;margin-top:10px;font-size:14px"><input type="checkbox" id="consent"> Client signed and dated consent to share this status</label>` : ''}</div>
    <button class="btn" id="markComplete">MARK COMPLETE</button></section>`;
}

/* ---------- pipeline setup (manual editor; AI chat comes next) ---------- */
function setupView() {
  const list = (stage) => S.steps.filter((s) => s.stage === stage);
  const col = (stage, title, hint) => `
    <div class="card" style="display:flex;flex-direction:column;gap:10px">
      <div class="label" style="color:#021124">${title}</div><div class="msg">${hint}</div>
      ${list(stage).map((s) => `<div style="padding:10px 12px;border-radius:14px;background:rgba(255,255,255,.7);font-weight:600;font-size:14px;display:flex;justify-content:space-between;gap:8px">${s.position} · ${esc(s.label)}<button data-del="${s.id}" aria-label="Remove ${esc(s.label)}" style="border:none;background:none;color:#5A6478">✕</button></div>`).join('')}
      <form data-add="${stage}" style="display:flex;gap:8px"><input class="input" name="label" placeholder="Add a step" required><button class="btn ghost" type="submit">Add</button></form>
    </div>`;
  return `
  <div><div class="label">Built from how you do business</div><h1 class="bigt" style="margin:6px 0 0;font-size:clamp(30px,5vw,40px)">Engagement setup</h1></div>
  <section class="float" style="padding:24px 26px">
    <h2 class="bigt" style="font-size:22px">How it works with Get clients</h2>
    <ul class="ticks" style="margin:14px 0 0">
      <li><span><b>Get clients:</b> every client you buy or get booked lands in your CRM under New / Not Engaged.</span></li>
      <li><span><b>Engagement points:</b> the steps you set below. Check them off as the client does them, and they move to Engaged / Preparation.</span></li>
      <li><span><b>Engaged / Processing:</b> once every engagement point is done, the client moves to Engaged / Processing, going through your process.</span></li>
      <li><span><b>Closed:</b> when they become a customer, open the client and tap Mark closed. Turn on Recurring payment if they pay you monthly.</span></li>
    </ul>
  </section>

  <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:16px">
    ${col('engaged', 'Engaged · your engagement points', 'What a client does before they are ready to buy.')}
    ${col('purchase', 'Purchase · how they buy', 'What happens once they are ready.')}
  </div>`;
}

const soon = (t, d) => `<div><div class="label">${t}</div><h1 style="margin:6px 0 0;font-size:36px;font-weight:900">${t}</h1></div><div class="card msg">${d}</div>`;

/* ---------- render + events ---------- */
/* ---------- referral agreement (real estate) ---------- */
const sig = (t) => `<span style="font-family:'Great Vibes',cursive;font-size:36px;color:var(--navy);line-height:1">${esc(t)}</span>`;
function agreementDoc(a, signedBlock) {
  const v = a.version;
  return `<div class="label">Version ${esc(v.version)}</div><h1 style="margin:8px 0 0;font-size:30px;font-weight:900;letter-spacing:-.02em">${esc(v.title)}</h1>
    <div style="margin-top:20px;white-space:pre-wrap;font-size:14px;line-height:1.65;color:#2A3550">${esc(v.body)}</div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:24px;margin-top:28px">
      <div><div class="label">Referring Agent</div><div style="margin-top:6px">${sig(v.referrer_name)}</div>
        <div class="msg" style="margin-top:6px">${esc(v.referrer_name)}, Realtor · ${esc(v.referrer_broker)}<br>Signed ${new Date(v.referrer_signed_at).toLocaleDateString()}</div></div>
      <div><div class="label">Receiving Agent</div>${signedBlock}</div>
    </div>`;
}
function renderAgreementSign(note = '') {
  const a = S.agreement;
  app.innerHTML = `<div class="auth"><div class="auth-top"><a class="mark" href="/" style="text-decoration:none;color:inherit"><span>LEAD</span>LEVE</a><button class="linkbtn" id="out2">Log out</button></div>
    <div class="auth-panel" style="max-width:760px">
      <div class="steps-row"><span>Account</span><span class="on">Your signature</span><span>Calendar</span></div>
      <h1 style="margin-top:6px">Set up your signature</h1><div class="msg" style="margin:10px 0 22px">Your referral agreement is with Douglas R. Thompson, Realtor, La Rosa Realty. Sign it once here. After that, every real estate client you buy is signed under this agreement with one click. No forms each time.</div>
      ${agreementDoc(a, `<div class="msg" style="margin-top:10px">Signs below</div>`)}
      <form id="agForm" style="margin-top:34px">
        <div class="label" style="color:var(--navy)">Your details</div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:18px">
          <label class="fl"><span>Full legal name</span><input class="input" name="agent_name" required value="${esc(S.ws.owner_name || '')}"></label>
          <label class="fl"><span>Phone</span><input class="input" name="agent_phone" required inputmode="tel"></label>
          <label class="fl"><span>License number</span><input class="input" name="license_number" required></label>
          <label class="fl"><span>License state</span><input class="input" name="license_state" required maxlength="2" value="${esc(S.ws.state || '')}"></label>
        </div>
        <div class="label" style="color:var(--navy);margin-top:10px">Your broker</div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:18px">
          <label class="fl"><span>Brokerage name</span><input class="input" name="broker_name" required></label>
          <label class="fl"><span>Broker license number</span><input class="input" name="broker_license" required></label>
          <label class="fl" style="grid-column:1/-1"><span>Brokerage address</span><input class="input" name="broker_address" required></label>
          <label class="fl"><span>Broker phone</span><input class="input" name="broker_phone" required inputmode="tel"></label>
          <label class="fl"><span>Broker email</span><input class="input" name="broker_email" type="email" required></label>
        </div>
        <div class="label" style="color:var(--navy);margin-top:10px">Sign</div>
        <label class="fl"><span>Type your full legal name to sign</span><input class="input" name="signature" required autocomplete="off"></label>
        <div id="sigPreview" style="min-height:46px"></div>
        <label class="msg" style="display:flex;gap:10px;align-items:flex-start;line-height:1.5"><input type="checkbox" name="agree" required style="margin-top:3px">I have read this agreement and agree to sign it electronically. My typed name is my signature, and it is applied to every real estate client I buy.</label>
        <button class="btn" type="submit">Save my signature</button>
        <div class="msg" style="text-align:center;color:${note ? 'var(--red)' : 'var(--muted)'}">${esc(note) || 'Your signature is saved to your file and attached to every real estate client you buy. View it any time under Agreement.'}</div>
      </form>
    </div></div>`;
  const f = document.getElementById('agForm');
  f.signature.oninput = () => { document.getElementById('sigPreview').innerHTML = f.signature.value ? sig(f.signature.value) : ''; };
  document.getElementById('out2').onclick = async () => { try { await api('logout'); } catch (e) {} setToken(null); location.href = '/app/?login=1'; };
  f.onsubmit = async (e) => {
    e.preventDefault();
    const btn = f.querySelector('button[type=submit]'); btn.disabled = true; btn.textContent = 'Signing…';
    const body = Object.fromEntries(['agent_name', 'agent_phone', 'license_number', 'license_state', 'broker_name', 'broker_license', 'broker_address', 'broker_phone', 'broker_email', 'signature'].map((k) => [k, f[k].value]));
    try { await api('sign_agreement', { ...body, agree: f.agree.checked }); S.agreement = await api('agreement'); render(); }
    catch (err) { renderAgreementSign(err.message); }
  };
}
function agreementView() {
  const a = S.agreement, g = a.signed;
  return `<section class="float" style="padding:36px">${agreementDoc(a, `<div style="margin-top:6px">${sig(g.signature)}</div><div class="msg" style="margin-top:6px">${esc(g.agent_name)} · ${esc(g.broker_name)}<br>Signed ${new Date(g.signed_at).toLocaleString()}</div>`)}
    <div style="margin-top:24px"><button class="btn ghost" onclick="window.print()">Print or save as PDF</button></div></section>`;
}

/* ---------- get clients (buy from city inventory) ---------- */
const usd = (c) => '$' + (c / 100).toLocaleString('en-US', { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 });
function clientsView(note = '') {
  const sh = S.shop, ind = S.ws.industry, re = ind === 'real estate', avail = sh.available;
  S.qty = Math.max(1, Math.min(S.qty || 1, Math.max(avail, 1)));
  const total = S.qty * sh.unit_cents, credit = Math.min(sh.credit_cents, total), charge = total - credit;
  const g = S.agreement?.signed;
  const buys = (sh.purchases || []).filter((p) => p.status === 'paid');
  return `<div style="display:grid;gap:18px;max-width:760px">
    <h1 class="bigt" style="font-size:clamp(34px,6vw,46px);margin:0">${esc(S.book?.hub || S.ws.department || '')}</h1>
    ${seatBanner()}
    ${feedCard()}
    <section class="float" style="padding:32px" data-tour="buy">
      <h2 class="bigt">Outbound calls available ${S.pilot ? 'in all cities' : 'in ' + esc(S.ws.city || '')}</h2>
      <div style="display:flex;align-items:baseline;gap:12px;margin-top:6px"><span style="font-size:64px;font-weight:900;letter-spacing:-.04em;line-height:1">${avail}</span><span class="msg">${esc(ind)} client${avail === 1 ? '' : 's'} ready for your call</span></div>
      <div class="msg" style="margin-top:8px">${usd(sh.unit_cents)} per outbound call${re ? ' + 25% referral fee at closing' : ''}. You call them. Each one goes straight into your CRM.</div>
      ${avail ? `<div style="display:flex;align-items:center;gap:14px;margin-top:26px;flex-wrap:wrap">
        <div style="display:flex;align-items:center;gap:6px;background:rgba(255,255,255,.7);border-radius:999px;padding:6px">
          <button class="btn ghost" id="qMinus" style="width:44px;height:44px;padding:0;font-size:22px">−</button>
          <input id="qty" inputmode="numeric" value="${S.qty}" style="width:70px;text-align:center;font-size:24px;font-weight:900;border:none;background:none;color:var(--navy)">
          <button class="btn ghost" id="qPlus" style="width:44px;height:44px;padding:0;font-size:22px">+</button></div>
        <button class="btn" id="maxBtn" style="background:none;color:var(--navy);box-shadow:none;text-decoration:underline">All ${avail}</button></div>
        <div class="msg" style="margin-top:16px">${credit ? `Total ${usd(total)} · Credit applied ${usd(credit)} · ` : ''}<b style="color:var(--navy);font-size:16px">You pay ${usd(charge)}</b> on your card on file.</div>
        ${re && g ? `<div style="margin-top:18px;padding:16px 18px;border-radius:18px;background:rgba(255,255,255,.6)"><div class="label">Signed under your referral agreement</div>
          <div style="display:flex;align-items:center;gap:14px;flex-wrap:wrap;margin-top:6px">${sig(g.signature)}<span class="msg">${esc(g.agent_name)} · ${esc(g.broker_name)}<br>with Douglas R. Thompson, Realtor · La Rosa Realty</span></div></div>` : ''}
        <button class="btn" id="buyBtn" style="margin-top:20px;width:100%;height:56px;font-size:17px">${re ? 'Sign & buy' : 'Buy'} ${S.qty} outbound call${S.qty === 1 ? '' : 's'} · ${usd(charge)}</button>
        <div class="msg" style="margin-top:10px;font-size:12px">Payments are non-refundable. A client we can't deliver is credited to your account. All prices are subject to change.${re ? ' Each real estate client is covered by your signed referral agreement and a confirmation is emailed to you.' : ''}</div>`
      : `<div class="msg" style="margin-top:22px">No clients are available in your city right now. Tell us how many you want and we'll reach out.</div>
        <div style="display:flex;gap:10px;margin-top:14px;flex-wrap:wrap"><input id="reqQty" class="input" inputmode="numeric" placeholder="How many?" style="max-width:150px"><button class="btn" id="reqBtn">Request clients</button></div>`}
      <div id="buyMsg" class="msg" style="margin-top:12px;color:${note.startsWith('✓') ? 'var(--navy)' : 'var(--red)'};font-weight:600">${esc(note)}</div>
      ${avail ? `<button class="btn ghost" id="reqOpen" style="margin-top:6px;background:none;box-shadow:none;color:var(--muted);padding:0">Need more than ${avail}? Request clients</button>` : ''}
    </section>
    ${sh.credit_cents ? `<section class="float" style="padding:20px 24px"><div class="label">Client credit</div><div style="font-size:28px;font-weight:900">${usd(sh.credit_cents)}</div><div class="msg">Applied automatically to your next purchase.</div></section>` : ''}
    ${bookedCard()}
    ${buys.length ? `<section class="float" style="padding:22px 24px"><div class="label">Your purchases</div>${buys.map((p) => `<div class="msg" style="display:flex;justify-content:space-between;gap:10px;padding:10px 0;border-bottom:1px solid rgba(2,17,36,.06)"><span>${new Date(p.created_at).toLocaleDateString()} · ${p.delivered} client${p.delivered === 1 ? '' : 's'}</span><span>${usd(p.charged_cents)}${p.credit_added_cents ? ` · ${usd(p.credit_added_cents)} credited` : ''}</span></div>`).join('')}</section>` : ''}
  </div>`;
}
function ago(t) { const m = Math.max(0, Math.round((Date.now() - Date.parse(t)) / 60000));
  return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' hr ago' : Math.round(m / 1440) + ' day' + (Math.round(m / 1440) === 1 ? '' : 's') + ' ago'; }
function feedCard() {
  const f = S.feed;
  const tile = (n, t) => `<div class="ftile"><b>${n}</b><span>${t}</span></div>`;
  const row = (e) => `<div class="fe${e.mine ? ' mine' : ''}"><div><b>${esc(e.who)} · ${esc(e.city)}</b>${e.credit ? ` <span class="msg">· credit ${esc(e.credit)}</span>` : ''}<div class="msg">${esc(e.stage)}</div></div><span class="msg" style="white-space:nowrap">${ago(e.at)}</span></div>`;
  const ev = f ? f.events : [], loop = ev.length >= 5;
  return `<div id="feed" style="display:grid;gap:18px">
    <section class="float" style="padding:28px">
      <div style="display:flex;align-items:center;gap:10px"><span class="live"></span><h2 class="bigt" style="margin:0">Live client activity</h2></div>
      ${!f ? `<div class="msg" style="margin-top:12px">Loading live activity…</div>` : `<div class="ftiles">${tile(f.mine.active, 'Preparing in ' + esc(f.city || 'your city') + ' · last 30 days')}${tile(f.mine.today, 'New today in ' + esc(f.city || 'your city'))}${tile(S.shop ? S.shop.available : 0, 'Available to buy now')}</div>`}
    </section>
    ${f ? `<div class="feed${loop ? ' loop' : ''}"><div class="feedTrack">${ev.length ? ev.map(row).join('') + (loop ? ev.map(row).join('') : '') : `<div class="msg">No activity yet. New clients show here the moment they start preparing.</div>`}</div></div>
    <div class="msg" style="font-size:12px;margin-top:-8px">Real clients moving through preparation right now. Full details unlock when a client is delivered to you.</div>` : ''}
  </div>`;
}
async function loadFeed() {
  try { S.feed = await bapi('live_feed'); } catch (e) { return; }
  if (S.tab !== 'clients') return;
  const el = document.getElementById('feed'); if (el) el.outerHTML = feedCard();
}
setInterval(() => { if (S.tab === 'clients' && !document.hidden) loadFeed(); }, 20000);
// Feed auto-scroll: smooth and nonstop, pauses on hover, and the member can scroll it up or down any time (hidden scrollbar).
(function feedLoop() {
  let last = performance.now(), pos = null, el = null, hold = 0;
  const step = (t) => {
    const dt = Math.min(64, t - last); last = t;
    const f = document.querySelector('.feed.loop');
    if (f !== el) { el = f; pos = null; if (f) {
      const pause = () => { hold = performance.now() + 2500; pos = null; };
      f.addEventListener('wheel', pause, { passive: true }); f.addEventListener('touchstart', pause, { passive: true });
      f.addEventListener('mouseenter', () => (f.dataset.hover = '1')); f.addEventListener('mouseleave', () => { delete f.dataset.hover; pos = null; }); } }
    if (f && !document.hidden) {
      const half = f.querySelector('.feedTrack').scrollHeight / 2;
      if (f.scrollTop >= half) f.scrollTop -= half; else if (f.scrollTop <= 0 && half) f.scrollTop += half - 1;
      if (!f.dataset.hover && t > hold) { if (pos == null) pos = f.scrollTop; pos += dt * 0.022; if (pos >= half) pos -= half; f.scrollTop = pos; }
    }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
})();

function bookedCard() {
  const b = S.book; if (!b) return '';
  const cap = S.capDraft ?? (b.cap || 5), unit = b.unit_cents, re = S.ws.industry === 'real estate';
  const up = (b.bookings || []).filter((x) => new Date(x.starts_at) > new Date());
  return `<section class="float" style="padding:28px">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap">
      <div><h2 class="bigt">Outbound booked calls</h2><div class="label" style="color:var(--red);margin-top:6px">${esc(b.hub || '')}</div><div style="font-size:22px;font-weight:900;margin-top:4px">${usd(unit)} per booked call${re ? ' + 25% at closing' : ''}</div></div>
      ${b.enabled ? `<span style="font-weight:800;color:var(--navy)">On</span>` : `<span class="msg">Off</span>`}</div>
    <div class="msg" style="margin-top:8px">These clients took the extra step and booked a time for you to call them, so they're a little more serious. They land on your calendar, and we charge your card on file when each call books. You choose the most you get each month.</div>
    ${b.enabled ? `<div style="margin-top:16px"><div class="msg"><b style="color:var(--navy);font-size:16px">${b.used} of ${b.cap}</b> booked this month · ${usd(b.used * unit)} of ${usd(b.cap * unit)}</div>
      <div class="bar" style="margin-top:8px"><i style="width:${Math.min(100, b.cap ? b.used / b.cap * 100 : 0)}%"></i></div>${b.used >= b.cap ? `<div class="msg" style="color:var(--red);margin-top:8px;font-weight:600">You reached your cap. Raise it to keep getting booked calls.</div>` : ''}</div>` : ''}
    <div style="display:flex;align-items:center;gap:14px;margin-top:20px;flex-wrap:wrap"><span class="msg">Max booked calls per month</span>
      <div style="display:flex;align-items:center;gap:6px;background:rgba(255,255,255,.7);border-radius:999px;padding:6px">
        <button class="btn ghost" id="cMinus" style="width:40px;height:40px;padding:0;font-size:20px">−</button>
        <input id="capIn" inputmode="numeric" value="${cap}" style="width:56px;text-align:center;font-size:22px;font-weight:900;border:none;background:none;color:var(--navy)">
        <button class="btn ghost" id="cPlus" style="width:40px;height:40px;padding:0;font-size:20px">+</button></div></div>
    <div style="margin-top:12px;font-size:15px">Most you could pay: <b style="font-size:20px">${usd(cap * unit)}</b> a month <span class="msg">(${cap} × ${usd(unit)})</span></div>
    <label class="msg" style="display:flex;gap:10px;align-items:flex-start;line-height:1.5;margin-top:14px"><input type="checkbox" id="capAgree" style="margin-top:3px;flex:none"><span>I authorize LeadLeve to charge my card on file ${usd(unit)} for each booked call, up to ${cap} a month (${usd(cap * unit)}). Payments are non-refundable. All prices are subject to change.</span></label>
    <div style="display:flex;gap:10px;margin-top:16px;flex-wrap:wrap"><button class="btn" id="capSave">${b.enabled ? 'Update my cap' : 'Turn on booked calls'}</button>${b.enabled ? `<button class="btn ghost" id="capOff">Turn off</button>` : ''}</div>
    <div id="capMsg" class="msg" style="margin-top:10px"></div>
    ${up.length ? `<div class="label" style="margin-top:22px">Upcoming calls</div>${up.map((x) => `<div class="msg" style="display:flex;justify-content:space-between;gap:10px;padding:10px 0;border-bottom:1px solid rgba(2,17,36,.06)"><span><b style="color:var(--navy)">${esc(x.name || 'Client')}</b> · ${esc(telFmt(x.phone))}</span><span>${new Date(x.starts_at).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span></div>`).join('')}` : ''}
  </section>`;
}
function bindClients() {
  document.querySelectorAll('[data-goclients-crm]').forEach((b) => (b.onclick = () => go('crm')));
  const q = document.getElementById('qty'), max = S.shop.available;
  const set = (n) => { S.qty = Math.max(1, Math.min(max, n || 1)); shell(clientsView()); bindClients(); };
  if (q) { q.onchange = () => set(parseInt(q.value, 10));
    document.getElementById('qMinus').onclick = () => set(S.qty - 1); document.getElementById('qPlus').onclick = () => set(S.qty + 1);
    document.getElementById('maxBtn').onclick = () => set(max); }
  app.querySelectorAll('[data-addcard]').forEach((b) => (b.onclick = () => renderCard()));
  const buy = document.getElementById('buyBtn');
  if (buy && !S.card) { buy.textContent = 'Add a card on file to buy'; buy.onclick = () => renderCard(); }
  else if (buy) buy.onclick = async () => {
    buy.disabled = true; buy.textContent = 'Processing…';
    try { const r = await api('buy_leads', { qty: S.qty }); await loadPipeline(); S.qty = 1;
      shell(clientsView(`✓ ${r.delivered} client${r.delivered === 1 ? '' : 's'} added to your CRM.${r.credit_added_cents ? ' ' + usd(r.credit_added_cents) + ' credited.' : ''}`)); bindClients(); }
    catch (e) { shell(clientsView(e.message)); bindClients(); }
  };
  const ask = async (n) => { try { await api('request_leads', { qty: n }); shell(clientsView('✓ Request sent. We\'ll reach out soon.')); bindClients(); } catch (e) { shell(clientsView(e.message)); bindClients(); } };
  const rb = document.getElementById('reqBtn'); if (rb) rb.onclick = () => ask(parseInt(document.getElementById('reqQty').value, 10) || 1);
  const ro = document.getElementById('reqOpen'); if (ro) ro.onclick = () => { const n = prompt('How many clients do you want?'); if (n) ask(parseInt(n, 10) || 1); };
  const ci = document.getElementById('capIn');
  if (ci) {
    const setc = (n) => { S.capDraft = Math.max(1, Math.min(200, n || 1)); shell(clientsView()); bindClients(); };
    ci.onchange = () => setc(parseInt(ci.value, 10));
    document.getElementById('cMinus').onclick = () => setc((S.capDraft ?? (S.book.cap || 5)) - 1);
    document.getElementById('cPlus').onclick = () => setc((S.capDraft ?? (S.book.cap || 5)) + 1);
    const cm = document.getElementById('capMsg');
    const save = async (enabled) => { try { S.book = await bapi('prefs_save', { enabled, cap: S.capDraft ?? (S.book.cap || 5), agree: document.getElementById('capAgree').checked }); S.capDraft = null; shell(clientsView()); bindClients(); document.getElementById('capMsg').textContent = enabled ? '✓ Saved.' : 'Booked calls are off.'; } catch (e) { cm.textContent = e.message; cm.style.color = 'var(--red)'; } };
    document.getElementById('capSave').onclick = () => save(true);
    const off = document.getElementById('capOff'); if (off) off.onclick = () => save(false);
  }
  app.querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => go(b.dataset.tab)));
}

/* ---------- membership payment (card on file, 3-day trial) ---------- */
async function renderPayment(note = '') {
  const td = Number(S.ws.trial_days ?? 3), tl = td + ' days';
  app.innerHTML = `<div class="auth"><div class="auth-top"><a class="mark" href="/" style="text-decoration:none;color:inherit"><span>LEAD</span>LEVE</a><button class="linkbtn" id="out3">Log out</button></div>
    <div class="auth-panel" style="max-width:560px">
      <div class="steps-row"><span>Account</span><span class="on">Payment</span><span>Calendar</span></div>
      <h1>Start your ${tl} free</h1>
      <div style="display:flex;align-items:baseline;gap:8px;margin-top:14px"><span style="font-size:44px;font-weight:900;letter-spacing:-.03em">$39</span><span class="msg">/ month</span></div>
      <div style="color:var(--red);font-weight:800;margin-top:2px">${tl} free. Nothing is charged today. Cancel any time before day ${td + 1} and you're never charged.</div>
      <div class="msg" style="margin-top:8px">Includes your LeadLeve CRM, webinar room and booking calendar. You must be a member to access leads.</div>
      <form id="payForm" style="margin-top:22px">
        <div id="payEl" style="min-height:120px"><div class="msg">Loading secure card form…</div></div>
        <label class="msg" style="display:flex;gap:10px;align-items:flex-start;line-height:1.5;margin-top:6px"><input type="checkbox" name="terms" required style="margin-top:3px;flex:none"><span>I agree to the <a href="/terms/" target="_blank" style="color:var(--red);font-weight:700">Terms of Service</a>. After my ${tl} free, LeadLeve charges this card $39 a month, plus any clients I buy. I can cancel any time before day ${td + 1} and pay nothing. Payments are non-refundable. Prices are subject to change.</span></label>
        <button class="btn" type="submit" disabled>Start my ${tl} free</button>
        <div class="msg" id="payMsg" style="text-align:center;color:${note ? 'var(--red)' : 'var(--muted)'}">${esc(note) || 'Secured by Stripe. Your card details never touch our servers.'}</div>
      </form>
    </div></div>`;
  document.getElementById('out3').onclick = async () => { try { await api('logout'); } catch (e) {} setToken(null); location.href = '/app/?login=1'; };
  const f = document.getElementById('payForm'), btn = f.querySelector('button'), msg = document.getElementById('payMsg');
  if (!window.Stripe || !PH_CONFIG.stripePk) { msg.textContent = 'Payments are being connected. Please check back shortly.'; return; }
  let clientSecret;
  try { ({ clientSecret } = await api('billing_setup')); } catch (err) { msg.textContent = err.message; msg.style.color = 'var(--red)'; return; }
  const stripe = Stripe(PH_CONFIG.stripePk);
  const elements = stripe.elements({ clientSecret, appearance: { theme: 'stripe', variables: { colorPrimary: '#D22630', colorText: '#021124', fontFamily: 'Inter, system-ui, sans-serif', borderRadius: '14px' } } });
  const el = elements.create('payment', { layout: 'tabs' });
  document.getElementById('payEl').innerHTML = '';
  el.mount('#payEl'); btn.disabled = false;
  f.onsubmit = async (e) => {
    e.preventDefault();
    if (!f.terms.checked) { msg.textContent = 'Please check the box to agree to the billing terms.'; msg.style.color = 'var(--red)'; return; }
    btn.disabled = true; btn.textContent = 'Saving your card…';
    const { error, setupIntent } = await stripe.confirmSetup({ elements, redirect: 'if_required', confirmParams: { return_url: location.origin + '/app/' } });
    if (error) { btn.disabled = false; btn.textContent = 'Start my 3 days free'; msg.textContent = error.message; msg.style.color = 'var(--red)'; return; }
    try { await api('billing_activate', { setupIntentId: setupIntent.id, terms: true }); await loadPipeline(); render(); }
    catch (err) { btn.disabled = false; btn.textContent = 'Start my 3 days free'; msg.textContent = err.message; msg.style.color = 'var(--red)'; }
  };
}

/* ---------- card on file (add or replace) ---------- */
const cardTxt = (c) => c ? c.brand + (c.last4 ? ' •••• ' + c.last4 : '') : '';
async function renderCard(note = '') {
  const trial = S.ws.billing_status === 'trialing' && S.ws.trial_ends_at, ends = trial ? new Date(S.ws.trial_ends_at).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }) : '';
  app.innerHTML = `<div class="auth"><div class="auth-top"><a class="mark" href="/" style="text-decoration:none;color:inherit"><span>LEAD</span>LEVE</a><button class="linkbtn" id="cardBack">← Back</button></div>
    <div class="auth-panel" style="max-width:560px">
      <div class="label">Membership</div><h1>${S.card ? 'Update your card' : 'Add a card on file'}</h1>
      ${S.card ? `<div class="msg" style="margin-top:8px">Card on file now: <b style="color:var(--navy)">${esc(cardTxt(S.card))}</b>. The new card replaces it.</div>` : ''}
      <div class="msg" style="margin-top:8px">${trial ? `Your free trial runs until <b style="color:var(--navy)">${esc(ends)}</b>. Nothing is charged today.` : 'Nothing is charged today.'} Your card is used for your $39/month membership${trial ? ' after your free trial' : ''} and for clients you buy.</div>
      <form id="cardForm" style="margin-top:22px">
        <div id="cardEl" style="min-height:120px"><div class="msg">Loading secure card form…</div></div>
        <label class="msg" style="display:flex;gap:10px;align-items:flex-start;line-height:1.5;margin-top:6px"><input type="checkbox" name="terms" required style="margin-top:3px;flex:none"><span>I agree to the <a href="/terms/" target="_blank" style="color:var(--red);font-weight:700">Terms of Service</a>. LeadLeve charges this card $39 a month${trial ? ' starting ' + esc(ends) : ''}, plus any clients I buy. I can cancel any time${trial ? ' before ' + esc(ends) + ' and pay nothing' : ''}. Payments are non-refundable. Prices are subject to change.</span></label>
        <button class="btn" type="submit" disabled>Save my card</button>
        <div class="msg" id="cardMsg" style="text-align:center;color:${note ? 'var(--red)' : 'var(--muted)'}">${esc(note) || 'Secured by Stripe. Your card details never touch our servers.'}</div>
      </form></div></div>`;
  document.getElementById('cardBack').onclick = () => render();
  const f = document.getElementById('cardForm'), btn = f.querySelector('button'), msg = document.getElementById('cardMsg');
  if (!window.Stripe || !PH_CONFIG.stripePk) { msg.textContent = 'Payments are being connected. Please check back shortly.'; return; }
  let clientSecret; try { ({ clientSecret } = await api('billing_setup')); } catch (err) { msg.textContent = err.message; msg.style.color = 'var(--red)'; return; }
  const stripe = Stripe(PH_CONFIG.stripePk);
  const elements = stripe.elements({ clientSecret, appearance: { theme: 'stripe', variables: { colorPrimary: '#D22630', colorText: '#021124', fontFamily: 'Inter, system-ui, sans-serif', borderRadius: '14px' } } });
  const el = elements.create('payment', { layout: 'tabs' }); document.getElementById('cardEl').innerHTML = ''; el.mount('#cardEl'); btn.disabled = false;
  f.onsubmit = async (e) => { e.preventDefault();
    if (!f.terms.checked) { msg.textContent = 'Please check the box to agree.'; msg.style.color = 'var(--red)'; return; }
    btn.disabled = true; btn.textContent = 'Saving your card…';
    const { error, setupIntent } = await stripe.confirmSetup({ elements, redirect: 'if_required', confirmParams: { return_url: location.origin + '/app/' } });
    if (error) { btn.disabled = false; btn.textContent = 'Save my card'; msg.textContent = error.message; msg.style.color = 'var(--red)'; return; }
    try { const r = await api('card_save', { setupIntentId: setupIntent.id }); S.card = r.card; await loadPipeline(); render(); toast('Card saved: ' + cardTxt(r.card)); }
    catch (err) { btn.disabled = false; btn.textContent = 'Save my card'; msg.textContent = err.message; msg.style.color = 'var(--red)'; } };
}

/* ---------- one-tap calendar setup ---------- */
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const HOURS = Array.from({ length: 29 }, (_, i) => { const m = 360 + i * 30; return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); });
const h12 = (t) => { const [h, m] = t.split(':').map(Number); return ((h + 11) % 12 + 1) + ':' + String(m).padStart(2, '0') + (h < 12 ? ' AM' : ' PM'); };
function renderCalendarSetup(note = '') {
  const c = S.cal || {}, r = c.rules || [];
  if (!S.hrs) { S.hrs = {}; (r.length ? r : [1, 2, 3, 4, 5, 6, 0].map((d) => ({ weekday: d, start_time: '09:00', end_time: '17:00' })))
    .forEach((x) => { (S.hrs[x.weekday] = S.hrs[x.weekday] || []).push([x.start_time.slice(0, 5), x.end_time.slice(0, 5)]); }); }
  const sel = (d, k, i, v) => `<select class="input hsel" data-d="${d}" data-k="${k}" data-i="${i}">${HOURS.map((h) => `<option value="${h}"${h === v ? ' selected' : ''}>${h12(h)}</option>`).join('')}</select>`;
  const rows = [1, 2, 3, 4, 5, 6, 0].map((d) => { const on = !!(S.hrs[d] && S.hrs[d].length);
    return `<div class="dayrow"><button type="button" class="pw${on ? ' on' : ''}" data-tog="${d}" style="min-width:64px">${DAYS[d]}</button>
      <div style="flex:1;display:grid;gap:8px">${on ? S.hrs[d].map(([a, b], i) => `<div class="hrow">${sel(d, 0, i, a)}<span class="msg">to</span>${sel(d, 1, i, b)}
        ${i ? `<button type="button" class="xbtn" data-rm="${d}" data-i="${i}" title="Remove">×</button>` : ''}</div>`).join('') +
        `<button type="button" class="addh" data-add="${d}">+ Add hours</button>` : '<span class="msg" style="padding-top:10px">Not available</span>'}</div></div>`; }).join('');
  app.innerHTML = `<div class="auth"><div class="auth-top"><a class="mark" href="/" style="text-decoration:none;color:inherit"><span>LEAD</span>LEVE</a></div>
    <style>.dayrow{display:flex;gap:12px;align-items:flex-start;padding:10px 0;border-bottom:1px solid rgba(2,17,36,.06)}.hrow{display:flex;gap:8px;align-items:center}.hrow .input{flex:1;min-width:0;padding:10px 12px}@media(max-width:600px){.dayrow{gap:8px}.dayrow .pw{min-width:46px!important;padding:6px 4px}.hrow{gap:4px}.hrow .input{padding:10px 4px;font-size:14px}.hrow .msg{font-size:12px}}
    .addh,.xbtn{border:none;background:none;color:var(--red);font:600 13px Inter;cursor:pointer;text-align:left;padding:2px 0}.xbtn{font-size:20px;color:var(--muted);padding:0 6px}</style>
    <div class="auth-panel" style="max-width:620px">
      <div class="steps-row"><span>Account</span><span>Payment</span><span class="on">Calendar</span></div>
      <h1>Set up your calendar</h1>
      <div class="msg" style="margin-top:8px">Set your hours for each day. Booked calls only land in these times.</div>
      <form id="calForm">
        <label class="fl"><span>Email for bookings</span><input class="input" type="email" name="email" required value="${esc(c.notify_email || S.user.email)}"></label>
        <label class="fl"><span>Mobile for reminders</span><input class="input" name="phone" required inputmode="tel" autocomplete="tel" placeholder="(555) 555-5555" value="${esc(c.notify_phone || '')}"></label>
        <div class="fl"><span>Your hours (Eastern)</span><div>${rows}</div></div>
        <button class="btn" type="submit">Save my calendar</button>
        <div class="msg" style="text-align:center;color:${note ? 'var(--red)' : 'var(--muted)'}">${esc(note) || 'You can change this any time under Calendar.'}</div>
      </form>
    </div></div>`;
  const f = document.getElementById('calForm');
  const keep = () => { f.querySelectorAll('.hsel').forEach((x) => { S.hrs[x.dataset.d][x.dataset.i][x.dataset.k] = x.value; }); S.calEmail = f.email.value; S.calPhone = f.phone.value; };
  const redo = () => { keep(); const em = f.email.value, ph = f.phone.value; renderCalendarSetup(); const g = document.getElementById('calForm'); g.email.value = em; g.phone.value = ph; };
  f.querySelectorAll('[data-tog]').forEach((b) => (b.onclick = () => { keep(); const d = b.dataset.tog; S.hrs[d] = S.hrs[d] && S.hrs[d].length ? [] : [['09:00', '17:00']]; redo(); }));
  f.querySelectorAll('[data-add]').forEach((b) => (b.onclick = () => { keep(); S.hrs[b.dataset.add].push(['18:00', '20:00']); redo(); }));
  f.querySelectorAll('[data-rm]').forEach((b) => (b.onclick = () => { keep(); S.hrs[b.dataset.rm].splice(+b.dataset.i, 1); redo(); }));
  f.onsubmit = async (e) => {
    e.preventDefault(); keep();
    const hours = []; Object.entries(S.hrs).forEach(([d, l]) => l.forEach(([a, b]) => hours.push({ weekday: +d, start: a, end: b })));
    const btn = f.querySelector('button[type=submit]'); btn.disabled = true; btn.textContent = 'Saving…';
    try { await bapi('hours_save', { email: f.email.value, phone: f.phone.value, hours }); const first = !(S.cal && S.cal.setup_done_at); S.hrs = null; await loadPipeline(); S.tab = first ? 'crm' : 'calendar'; render(); }
    catch (err) { btn.disabled = false; btn.textContent = 'Save my calendar'; const m = f.querySelector('.msg:last-child'); m.textContent = err.message; m.style.color = 'var(--red)'; }
  };
}
const upcoming = () => allBookings().filter((x) => x.status !== 'canceled' && new Date(x.starts_at) > new Date(Date.now() - 15 * 60000)).sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
const fmtCallDay = (d) => { const k = (x) => x.toLocaleDateString('en-CA', { timeZone: 'America/New_York' }); const t = new Date();
  return k(d) === k(t) ? 'Today' : k(d) === k(new Date(Date.now() + 864e5)) ? 'Tomorrow' : d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'America/New_York' }); };
const fmtCallTime = (d) => d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' });
const telFmt = (p) => { const d = String(p || '').replace(/\D/g, '').slice(-10); return d.length === 10 ? d.slice(0, 3) + '-' + d.slice(3, 6) + '-' + d.slice(6) : (p || ''); };
function callsCard() {
  const all = allBookings().filter((x) => x.status !== 'canceled');
  const ek = (d) => d.toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
  const today = ek(new Date());
  if (!S.calMonth) S.calMonth = today.slice(0, 7);
  if (!S.calDay) S.calDay = today;
  const [Y, M] = S.calMonth.split('-').map(Number);
  const first = new Date(Date.UTC(Y, M - 1, 1, 12)), dim = new Date(Date.UTC(Y, M, 0, 12)).getUTCDate(), lead = (first.getUTCDay() + 6) % 7;
  const byDay = {}; all.forEach((x) => { const k = ek(new Date(x.starts_at)); (byDay[k] = byDay[k] || []).push(x); });
  Object.values(byDay).forEach((l) => l.sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at)));
  const monthName = first.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const cells = [];
  for (let i = 0; i < lead; i++) cells.push('<div class="mc empty"></div>');
  for (let d = 1; d <= dim; d++) {
    const k = `${Y}-${String(M).padStart(2, '0')}-${String(d).padStart(2, '0')}`, l = byDay[k] || [];
    cells.push(`<button class="mc${k === today ? ' today' : ''}${k === S.calDay ? ' on' : ''}${l.length ? ' has' : ''}" data-day="${k}"><span class="mn">${d}</span>
      ${l.slice(0, 2).map((x) => `<span class="chip">${fmtCallTime(new Date(x.starts_at)).replace(':00', '').replace(' ', '')} ${esc((x.name || 'Client').split(' ')[0])}</span>`).join('')}${l.length > 2 ? `<span class="more">+${l.length - 2} more</span>` : ''}
      ${l.length ? `<span class="dot">${l.length}</span>` : ''}</button>`);
  }
  const sel = byDay[S.calDay] || [], selDate = new Date(S.calDay + 'T12:00:00Z');
  const selName = S.calDay === today ? 'Today' : selDate.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });
  const up = upcoming().length;
  return `<section style="display:grid;gap:16px;max-width:900px">
    <div style="display:flex;justify-content:space-between;align-items:flex-end;gap:12px;flex-wrap:wrap"><h1 class="bigt" style="font-size:clamp(30px,5vw,40px)">Your booked calls</h1><span class="msg"><b style="color:var(--navy)">${up}</b> upcoming</span></div>
    <div class="mcal">
      <div class="mcal-h"><button class="mnav" data-mon="-1" aria-label="Previous month">‹</button><b>${monthName}</b><button class="mnav" data-mon="1" aria-label="Next month">›</button></div>
      <div class="mgrid">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((w) => `<div class="mw">${w}</div>`).join('')}${cells.join('')}</div>
    </div>
    <div class="label" style="color:var(--red);margin-top:4px" data-tour="daycalls">${esc(selName)}</div>
    ${sel.length ? sel.map((x) => `<div class="call">
      <div class="call-t">${fmtCallTime(new Date(x.starts_at))}<small>15 min · phone</small></div>
      <div style="flex:1;min-width:0"><b style="font-size:17px">${esc(x.name || 'Client')}</b><div class="msg">${esc(telFmt(x.phone))}</div></div>
      ${x.phone ? `<a class="btn callbtn" data-lead="${esc(x.lead_id || '')}" href="tel:${esc(String(x.phone).replace(/[^0-9+]/g, ''))}">Call</a>` : ''}</div>`).join('')
    : `<div class="call" style="justify-content:center"><span class="msg">No calls this day.${!all.length ? (S.book && S.book.enabled ? ' New bookings show up here the moment a client books.' : ' Turn on booked calls under Get clients to start getting booked.') : ''}</span></div>`}
  </section>`;
}
function bindCalls() {
  document.querySelectorAll('[data-day]').forEach((b) => (b.onclick = () => { S.calDay = b.dataset.day; render(); }));
  document.querySelectorAll('[data-mon]').forEach((b) => (b.onclick = () => { const [y, m] = S.calMonth.split('-').map(Number); const d = new Date(Date.UTC(y, m - 1 + Number(b.dataset.mon), 1)); S.calMonth = d.toISOString().slice(0, 7); S.calDay = S.calMonth + '-01'; render(); }));
}
/* ---------- 7-day activity seat ---------- */
function seatBanner() {
  const z = S.seat; if (S.pilot || !z || z.status !== 'active' || z.upcoming > 0) return '';
  const d = new Date(z.deadline).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'America/New_York' });
  if (z.days_left > 3) return `<div class="seatline">Your ${esc(z.city || '')} seat is active through <b>${esc(d)}</b>. Buy a client to keep it going.</div>`;
  return `<a href="#" class="seatwarn" data-goclients><span class="live"></span><div style="flex:1"><b>${z.days_left <= 1 ? 'Last day' : z.days_left + ' days left'} to keep your ${esc(z.city || '')} seat</b><div class="msg">Seats are activity based. Buy at least 1 client by ${esc(d)} or your seat goes to the next member.</div></div><span class="btn" style="height:44px;padding:0 18px;display:inline-flex;align-items:center">Get clients</span></a>`;
}
function bindReact() {
  const b = document.getElementById('reactBtn'); if (!b) return;
  b.onclick = async () => { b.disabled = true; b.textContent = 'Reactivating…';
    try { S.seat = await bapi('reactivate'); S.tab = 'clients'; shell(clientsView('✓ Your seat is back. Buy at least 1 client now to keep it.')); bindClients(); loadFeed(); }
    catch (e) { shell(suspendedView(e.message)); bindReact(); } };
}
function suspendedView(note = '') {
  const z = S.seat || {};
  return `<div style="max-width:620px;display:grid;gap:18px">
    <section class="float" style="padding:34px">
      <h1 class="bigt" style="font-size:clamp(30px,5vw,40px)">Your ${esc(z.city || '')} seat is paused</h1>
      <p class="msg" style="font-size:16px;margin-top:12px">LeadLeve seats are activity based. No clients were bought in ${7} days and no calls were booked, so your seat was released for another member.</p>
      <ul class="ticks" style="margin-top:18px"><li>Tap Reactivate to take a seat back, if one is open</li><li>Buy at least 1 client to keep it</li><li>Your CRM and clients stay right where they are</li></ul>
      <button class="btn" id="reactBtn" style="margin-top:22px;width:100%;height:56px;font-size:17px">Reactivate my seat</button>
      <div id="reactMsg" class="msg" style="margin-top:12px;color:var(--red);font-weight:600">${esc(note)}</div>
    </section></div>`;
}
function calendarView() {
  const c = S.cal || {}, r = c.rules || [];
  const by = {}; r.forEach((x) => (by[x.weekday] = by[x.weekday] || []).push(h12(x.start_time.slice(0, 5)) + ' – ' + h12(x.end_time.slice(0, 5))));
  return `<div style="display:grid;gap:22px">${callsCard()}<section class="float" style="padding:32px;border-radius:26px;max-width:620px">
    <div class="label">Your hours · Eastern</div>
    <div style="margin-top:12px">${[1, 2, 3, 4, 5, 6, 0].map((d) => `<div style="display:flex;justify-content:space-between;gap:12px;padding:10px 0;border-bottom:1px solid rgba(2,17,36,.06)"><b>${DAYS[d]}</b><span class="msg" style="text-align:right">${by[d] ? by[d].join('<br>') : 'Not available'}</span></div>`).join('')}</div>
    <div class="msg" style="margin-top:14px">Bookings go to ${esc(c.notify_email || '')} · Reminders to ${esc(c.notify_phone || '')}</div>
    <button class="btn ghost" id="editCal" style="margin-top:20px">Edit hours</button></section></div>`;
}

async function render() {
  if (!['trialing', 'active'].includes(S.ws.billing_status)) {
    const si = new URLSearchParams(location.search).get('setup_intent');
    if (si) { try { await api('billing_activate', { setupIntentId: si, terms: true }); history.replaceState(null, '', '/app/'); await loadPipeline(); } catch (e) {} }
    if (!['trialing', 'active'].includes(S.ws.billing_status)) return renderPayment();
  }
  if (S.agreement?.required && !S.agreement.signed) return renderAgreementSign();
  if (!S.cal?.setup_done_at || S.tab === 'calendar-edit') return renderCalendarSetup();
  if (S.seat && S.seat.status === 'suspended' && ['clients', 'crm'].includes(S.tab)) { shell(suspendedView()); bindReact(); return; }
  if (S.tab === 'crm') shell(crmView());
  else if (S.tab === 'lead') shell(leadView());
  else if (S.tab === 'setup') shell(setupView());
  else if (S.tab === 'agreement') shell(agreementView());
  else if (S.tab === 'calendar') shell(calendarView());
  else if (S.tab === 'clients') { shell(clientsView()); bindClients(); if (!S.feed) loadFeed(); return; }
  else if (PROMO) shell(webinarDemo());
  else shell(soon('Webinar', 'Webinar upload and watch tracking are being built next.'));
  bind();
}
/* ---------- promo replay tour (?promo=1): plays the whole site by itself for screen recording ---------- */
const PROMO = /[?&]promo=1/.test(location.search);
function webinarDemo() {
  return `<section class="wd" data-tour="webinar">
    <div class="wd-top"><div><div class="label" style="color:var(--red)">Your webinar room</div><h1 class="bigt" style="font-size:clamp(30px,5vw,42px)">Webinar</h1></div><button class="btn ghost" type="button">Upload a new video</button></div>
    <div class="wd-player" data-tour="player">
      <div class="wd-scene"><div class="wd-glow"></div><div class="wd-host"><i></i><b></b></div>
        <div class="wd-slide"><span>FIRST-TIME HOMEBUYER</span><strong>Get ready to buy<br>in 4 steps</strong><em>Credit · Income · Work history · Taxes</em></div></div>
      <div class="wd-badge"><span class="live"></span>Replay · plays 24/7</div>
      <div class="wd-cta">Book my free call</div>
      <div class="wd-bar"><span class="wd-play">❚❚</span><div class="wd-track"><i></i></div><span class="wd-time">04:12 / 18:30</span></div>
    </div>
    <div class="wd-stats" data-tour="wstats">
      <div><strong>128</strong><span>Watched this month</span></div><div><strong>74%</strong><span>Average watched</span></div><div><strong>31</strong><span>Clicked Book my call</span></div><div><strong>19</strong><span>Calls booked</span></div>
    </div>
    <p class="msg">Every client who watches is tracked on their card, so you know who's warm before you call.</p>
  </section>`;
}
const PROMO_TOUR = () => { const k = S.leads.find((x) => x.id === 's4') ? 's4' : (S.leads[0] || {}).id;
  return [
  { sel: '[data-tour="title"]', tab: 'crm', t: 'Welcome to LeadLeve', d: 'Pre-qualified first-time homebuyers, delivered to your own CRM. Here is everything you get.' },
  { sel: '[data-tour="counters"]', t: 'Every client, every stage', d: 'New, Engaged / Preparation, Engaged / Processing and Closed. Clients move across as they work with you.' },
  { sel: '[data-tour="prio"]', t: 'Top Priorities', d: 'Your call list for today, worst first. Call, open or check off each client in one tap.' },
  { sel: `tr[data-open="${k}"]`, t: 'Open any client', d: 'Tap a client to open their dashboard.', act: () => { S.open = null; S.stOpen = S.stOpen || {}; S.stOpen[(S.leads.find((x) => x.id === k) || {}).section || 'new'] = true; render(); } },
  { sel: '.cd', t: 'The client dashboard', d: 'Score, engagement, status and next step, all in one place.', act: () => { S.open = k; render(); } },
  { sel: `[data-tour="pay-${k}"]`, t: 'Call in one tap', d: 'Tap their number. Your phone rings, then LeadLeve connects the client. Every call is recorded.' },
  { sel: `[data-calls="${k}"]`, t: 'AI writes the call notes', d: 'After every call, AI writes the summary and the next step. No notes to type.' },
  { sel: '#nextCall', t: 'Booked calls on your calendar', d: 'Clients book a time with you. Your next call is always right here.', act: () => { S.open = null; render(); window.scrollTo(0, 0); } },
  { sel: '.mcal', tab: 'calendar', act: () => { const f = upcoming()[0]; if (f) { S.calDay = new Date(f.starts_at).toLocaleDateString('en-CA', { timeZone: 'America/New_York' }); S.calMonth = S.calDay.slice(0, 7); render(); } }, t: 'Your booking calendar', d: 'You set your days and hours. Clients book straight into them.' },
  { sel: '[data-tour="player"]', tab: 'webinar', t: 'Your webinar room', d: 'Upload your video once. It plays 24/7 and sends viewers to book a call with you.' },
  { sel: '[data-tour="wstats"]', t: 'See who is watching', d: 'Views, watch time and booked calls, tracked on every client.' },
  { sel: '#feed', tab: 'clients', t: 'Live clients in your city', d: 'Homebuyers preparing right now, ready to be delivered to you.' },
  { sel: '[data-tour="buy"]', t: 'Get clients on demand', d: 'Buy clients or booked calls whenever you want more. They land in your CRM instantly.' },
  { sel: '[data-tour="title"]', tab: 'crm', t: 'That is LeadLeve', d: 'Clients, calls, calendar, webinar and AI notes. One place. Claim your seat at leadleve.com.' }];
};
/* ---------- guided tour ---------- */
const TOUR = () => { const cr = S.ws.industry === 'credit repair', k = S.leads.find((x) => x.id === 's4') ? 's4' : (S.leads[0] || {}).id;
  return [
  { sel: '[data-tour="title"]', tab: 'crm', t: 'This is your CRM', d: S.sample ? 'Right now it shows a sample so you can see how it works. Your real clients land here once you get clients.' : 'Every client you get lands here. Here is how it all works.' },
  ...(S.pilot ? [{ sel: '[data-tour="cities"]', t: 'Every city in one place', d: 'Pick a city to see only its clients. All cities shows everyone.' }] : []),
  { sel: '[data-tour="counters"]', t: 'Your four stages', d: 'New / Not Engaged → Engaged / Preparation → Engaged / Processing → Closed. Clients move across as they engage with you.' },
  { sel: `details[data-stage="${(S.leads.find((x) => x.id === k) || {}).section || 'new'}"] summary`, t: 'Open a stage', d: 'Each stage has an All clients dropdown. Tap it to see every client in that stage.', act: () => { S.open = null; S.stOpen = S.stOpen || {}; S.stOpen[(S.leads.find((x) => x.id === k) || {}).section || 'new'] = true; render(); } },
  { sel: `tr[data-open="${k}"]`, t: 'Open a client', d: 'Tap any client to open their dashboard: score, engagement, status and next step, all in one place.', act: () => { S.open = k; render(); } },
  ...(cr ? [{ sel: `[data-tour="score-${k}"]`, t: 'Credit score', d: 'Type in their newest score and tap Save. The goal is 640+.' },
    { sel: `[data-prep="${k}"]`, t: '640+ Prepared', d: 'Once a client reaches 640, this button shows up. Tap it when they are prepared.' }] : []),
  { sel: `[data-tour="eng-${k}"]`, t: 'Engagement', d: 'Check off your engagement points as the client does them. They move stages on their own.' },
  { sel: `[data-tour="pay-${k}"]`, t: 'Payments', d: 'Call them from here, turn on Recurring payment if they pay you monthly, and tap Mark closed when they become a customer.' },
  { sel: '#nextCall', t: 'Your next booked call', d: 'When clients book your calendar, the next call shows here. Tap it to see your calendar.', act: () => { S.open = null; render(); window.scrollTo(0, 0); } },
  { sel: '.mcal', tab: 'calendar', act: () => { const f = upcoming()[0]; if (f) { S.calDay = new Date(f.starts_at).toLocaleDateString('en-CA', { timeZone: 'America/New_York' }); S.calMonth = S.calDay.slice(0, 7); render(); } }, t: 'Your calendar', d: 'Every booked call shows on the day it happens. Tap any day to see its calls.' },
  { sel: '[data-tour="daycalls"]', t: 'Calls for that day', d: 'Each call shows the time, the client, and a Call button.' },
  { sel: '#feed', tab: 'clients', t: 'Live client activity', d: 'Real clients preparing in your city right now. Hover to pause it, or scroll it yourself.' },
  { sel: '[data-tour="buy"]', t: 'Get clients', d: 'Buy outbound calls here: clients ready for you to call. They go straight into your CRM, and the sample goes away. Outbound booked calls go one step further: the client books a time on your calendar.' },
  { sel: '[data-tab="setup"]', t: 'Engagement setup', d: 'Set the engagement points your clients go through. That is it, you are ready.' }];
};
function tour(start = 0, first = false) {
  const steps = PROMO ? PROMO_TOUR() : TOUR(); let i = start;
  document.querySelectorAll('.tour').forEach((x) => x.remove());
  const wrap = document.createElement('div'); wrap.className = 'tour';
  wrap.innerHTML = '<div class="tour-hole"></div><div class="tour-dot"></div><div class="tour-card"></div>'; document.body.appendChild(wrap);
  const hole = wrap.querySelector('.tour-hole'), dot = wrap.querySelector('.tour-dot'), card = wrap.querySelector('.tour-card');
  const end = () => { clearTimeout(timer); wrap.remove(); window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true); try { localStorage.setItem('ll_tour_done_' + S.ws.id, '1'); } catch (e) {} };
  let el = null, timer = null;
  function place() { if (!el) return; const r = el.getBoundingClientRect(), p = 8;
    Object.assign(hole.style, { left: r.left - p + 'px', top: r.top - p + 'px', width: r.width + p * 2 + 'px', height: r.height + p * 2 + 'px' });
    Object.assign(dot.style, { left: Math.min(r.right - 18, r.left + Math.min(r.width / 2, 60)) + 'px', top: r.top + Math.min(r.height / 2, 30) + 'px' });
    const cw = Math.min(360, window.innerWidth - 24), below = r.bottom + 16 + 190 < window.innerHeight;
    Object.assign(card.style, { width: cw + 'px', left: Math.max(12, Math.min(r.left, window.innerWidth - cw - 12)) + 'px', top: (below ? r.bottom + 18 : Math.max(12, r.top - 18 - card.offsetHeight)) + 'px' }); }
  async function show() {
    clearTimeout(timer); const st = steps[i];
    if (st.tab && S.tab !== st.tab) { S.tab = st.tab; S.leadId = null; await render(); }
    if (st.act) st.act();
    await new Promise((r) => setTimeout(r, 260));
    el = document.querySelector(st.sel); if (!el) { if (i < steps.length - 1) { i++; return show(); } return end(); }
    el.scrollIntoView({ block: 'center', behavior: 'smooth' }); await new Promise((r) => setTimeout(r, 380));
    const last = i === steps.length - 1, dur = 4200 + st.d.length * 28;
    if (PROMO) { card.innerHTML = `<div class="label" style="color:var(--red)">LeadLeve · ${i + 1} of ${steps.length}</div><h3>${st.t}</h3><p>${st.d}</p>${last ? '' : `<div class="tour-bar"><i style="animation-duration:${dur}ms"></i></div>`}`;
      if (!last) timer = setTimeout(() => { i++; show(); }, dur); place(); dot.classList.remove('tap'); void dot.offsetWidth; dot.classList.add('tap'); return; }
    card.innerHTML = `<div class="label" style="color:var(--red)">Tour · ${i + 1} of ${steps.length}</div><h3>${st.t}</h3><p>${st.d}</p>${last ? '' : `<div class="tour-bar"><i style="animation-duration:${dur}ms"></i></div>`}
      <div class="tour-btns">${i === steps.length - 1 ? '<button class="tour-skip tour-replay">↺ Replay tour</button>' : first ? '<span></span>' : '<button class="tour-skip">Close tour</button>'}<span style="flex:1"></span>${i ? '<button class="btn ghost tour-back">Back</button>' : ''}<button class="btn tour-next">${i === steps.length - 1 ? 'Get my first clients' : 'Next'}</button></div>`;
    const rp = card.querySelector('.tour-replay'), sk = card.querySelector('.tour-skip'); if (sk) sk.onclick = rp ? () => { i = 0; show(); } : end;
    const bk = card.querySelector('.tour-back'); if (bk) bk.onclick = () => { i--; show(); };
    card.querySelector('.tour-next').onclick = () => { if (i < steps.length - 1) { i++; show(); } else { end(); go('clients'); } };
    // Plays by itself like a video: each step moves on after a few seconds. Next/Back still work for anyone who wants to go faster.
    if (!last) timer = setTimeout(() => { i++; show(); }, dur);
    place(); dot.classList.remove('tap'); void dot.offsetWidth; dot.classList.add('tap');
  }
  window.addEventListener('resize', place); window.addEventListener('scroll', place, true);
  show();
}
function bind() {
  const tb = document.getElementById('tourBtn'); if (tb) tb.onclick = () => tour(0);
  app.querySelectorAll('[data-city]').forEach((b) => (b.onclick = () => { S.cityF = b.dataset.city || null; render(); }));
  app.querySelectorAll('[data-range]').forEach((b) => (b.onclick = () => { S.range = b.dataset.range; try { localStorage.setItem('ll_range_' + S.ws.id, S.range); } catch (e) {} render(); }));
  app.querySelectorAll('[data-open-btn]').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); S.open = b.dataset.openBtn; render(); }));
  app.querySelectorAll('[data-stop]').forEach((a) => (a.onclick = (e) => e.stopPropagation()));
  app.querySelectorAll('[data-prio-done]').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); let d = {}; try { d = JSON.parse(localStorage.getItem('ll_prio_' + S.ws.id) || '{}'); } catch (x) {}
    d[b.dataset.prioDone] = new Date().toDateString(); try { localStorage.setItem('ll_prio_' + S.ws.id, JSON.stringify(d)); } catch (x) {} render(); }));
  if (S.tab === 'crm' && !S.tourAuto) { S.tourAuto = true; let done = false; try { done = !!localStorage.getItem('ll_tour_done_' + S.ws.id); } catch (e) {} if (!done || PROMO) setTimeout(() => tour(0, true), PROMO ? 2500 : 500); }
  bindCalls(); document.querySelectorAll('[data-goclients]').forEach((b) => (b.onclick = (e) => { e.preventDefault(); go('clients'); }));
  const nc = document.getElementById('nextCall'); if (nc) nc.onclick = (e) => { e.preventDefault(); go('calendar'); };
  const ec = document.getElementById('editCal'); if (ec) ec.onclick = () => { S.tab = 'calendar-edit'; render(); };
  app.querySelectorAll('[data-lead]').forEach((a) => (a.onclick = (e) => { e.preventDefault(); go('lead', a.dataset.lead); }));
  const back = document.getElementById('back'); if (back) back.onclick = (e) => { e.preventDefault(); go('crm'); };
  const add = document.getElementById('addLead');
  if (add) add.onclick = async () => {
    const full = prompt('Lead name'); if (!full) return;
    const phone = prompt('Phone (optional)') || null;
    await api('add_lead', { name: full, phone }); await loadPipeline(); render();
  };
  app.querySelectorAll('[data-step]').forEach((b) => (b.onclick = async () => {
    await api('toggle_step', { leadId: S.leadId, stepId: b.dataset.step }); await loadPipeline(); render();
  }));
  app.querySelectorAll('[data-add]').forEach((f) => (f.onsubmit = async (e) => {
    e.preventDefault();
    await api('add_step', { stage: f.dataset.add, label: f.label.value.trim() });
    await loadPipeline(); render();
  }));
  app.querySelectorAll('[data-del]').forEach((b) => (b.onclick = async () => {
    await api('delete_step', { stepId: b.dataset.del }); await loadPipeline(); render();
  }));
  app.querySelectorAll('details[data-stage]').forEach((d) => (d.ontoggle = () => { S.stOpen = S.stOpen || {}; S.stOpen[d.dataset.stage] = d.open; }));
  app.querySelectorAll('[data-open]').forEach((r) => (r.onclick = r.onkeydown = (e) => { if (e.target.closest('input,button,details,a,summary')) return; if (e.type === 'keydown' && e.key !== 'Enter') return; S.open = r.dataset.open; render(); }));
  const moveTo = async (ids, to) => { try { for (const id of ids) await bapi('move_stage', { leadId: id, section: to }); S.sel = {}; if (!S.sample) await loadPipeline(); S.stOpen = S.stOpen || {}; S.stOpen[to] = true; render(); toast(ids.length > 1 ? `Moved ${ids.length} clients to ${stageName(to)}` : `Moved to ${stageName(to)}`); } catch (err) { alert(err.message); } };
  app.querySelectorAll('[data-move]').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); moveTo([b.dataset.move], b.dataset.to); }));
  app.querySelectorAll('[data-bulk]').forEach((b) => (b.onclick = () => { const st = b.dataset.bulk; moveTo(S.leads.filter((l) => l.section === st && S.sel[l.id]).map((l) => l.id), b.dataset.to); }));
  app.querySelectorAll('[data-sel]').forEach((c) => (c.onchange = () => { S.sel = S.sel || {}; S.sel[c.dataset.sel] = c.checked; render(); }));
  app.querySelectorAll('[data-all]').forEach((c) => (c.onchange = () => { S.sel = S.sel || {}; S.leads.filter((l) => l.section === c.dataset.all && (!S.cityF || (l.city || 'Other') === S.cityF)).forEach((l) => (S.sel[l.id] = c.checked)); render(); }));
  app.querySelectorAll('[data-clear]').forEach((b) => (b.onclick = () => { S.sel = {}; render(); }));
  app.querySelectorAll('[data-tk]').forEach((b) => (b.onclick = async (e) => { e.stopPropagation(); b.disabled = true;
    try { await api('toggle_step', { leadId: b.dataset.tk, stepId: b.dataset.step2 }); if (!S.sample) await loadPipeline(); render(); } catch (err) { alert(err.message); b.disabled = false; } }));
  const mvClose = () => { const f = document.getElementById('mvFloat'); if (f) f.remove(); };
  app.querySelectorAll('details.mv').forEach((d) => (d.querySelector('summary').onclick = (e) => { e.preventDefault(); e.stopPropagation(); mvClose();
    const r = e.currentTarget.getBoundingClientRect(), f = document.createElement('div'); f.id = 'mvFloat'; f.className = 'dd-m mv-m'; f.innerHTML = d.querySelector('.mv-m').innerHTML; document.body.appendChild(f);
    const h = f.offsetHeight; f.style.left = Math.max(8, Math.min(r.right - f.offsetWidth, innerWidth - f.offsetWidth - 8)) + 'px'; f.style.top = (r.bottom + 6 + h > innerHeight ? r.top - h - 6 : r.bottom + 6) + 'px';
    f.querySelectorAll('[data-move]').forEach((x) => (x.onclick = (ev) => { ev.stopPropagation(); mvClose(); moveTo([x.dataset.move], x.dataset.to); })); }));
  if (!S.mvBound) { S.mvBound = true; addEventListener('scroll', mvClose, true); addEventListener('resize', mvClose); document.addEventListener('click', (e) => { if (!e.target.closest('#mvFloat')) mvClose(); }); }
  const cdx = () => { S.open = null; render(); }, cx = document.getElementById('cdX'), cb = document.getElementById('cdBg');
  if (cx) cx.onclick = cdx; if (cb) cb.onclick = (e) => { if (e.target === cb) cdx(); };
  if (cb && !S.escBound) { S.escBound = true; document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && S.open && !document.querySelector('.tour')) { S.open = null; render(); } }); }
  app.querySelectorAll('[data-scoreform]').forEach((f) => (f.onsubmit = async (e) => { e.preventDefault(); const id = f.dataset.scoreform; S.open = id;
    try { await bapi('set_score', { leadId: id, score: Number(f.score.value) }); await loadPipeline(); render(); } catch (err) { alert(err.message); } }));
  app.querySelectorAll('[data-rec]').forEach((c) => (c.onchange = async () => { S.open = c.dataset.rec;
    try { await bapi('set_recurring', { leadId: c.dataset.rec, on: c.checked }); await loadPipeline(); render(); } catch (err) { alert(err.message); c.checked = !c.checked; } }));
  app.querySelectorAll('[data-close]').forEach((b) => (b.onclick = async () => { b.disabled = true; S.open = b.dataset.close;
    try { await bapi('mark_closed', { leadId: b.dataset.close }); await loadPipeline(); render(); } catch (err) { alert(err.message); b.disabled = false; } }));
  app.querySelectorAll('[data-prep]').forEach((b) => (b.onclick = async (e) => { e.preventDefault(); b.disabled = true; b.textContent = 'Sending…';
    try { await bapi('prepared', { leadId: b.dataset.prep }); await loadPipeline(); render(); } catch (err) { alert(err.message); b.disabled = false; b.textContent = '640+ Prepared · Complete'; } }));
  const mcl = document.getElementById('markClosed');
  if (mcl) mcl.onclick = async () => { mcl.disabled = true; mcl.textContent = 'SAVING…';
    try { await bapi('mark_closed', { leadId: S.leadId }); await loadPipeline(); render(); } catch (e) { alert(e.message); mcl.disabled = false; mcl.textContent = 'MARK CLOSED'; } };
  const mc = document.getElementById('markComplete');
  if (mc) mc.onclick = async () => {
    const c = document.getElementById('consent');
    if (c && !c.checked) { alert("Check the client consent box first."); return; }
    mc.disabled = true; mc.textContent = 'SAVING…';
    try { await api('mark_complete', { leadId: S.leadId, consent: c ? c.checked : false }); await loadPipeline(); render(); }
    catch (e) { alert(e.message); mc.disabled = false; mc.textContent = 'MARK COMPLETE'; }
  };
  const rf = document.getElementById('readyForm');
  if (rf) rf.onsubmit = async (e) => {
    e.preventDefault();
    await api('set_ready_label', { label: rf.ready.value.trim() }); await loadPipeline(); render();
  };
}

/* ---------- boot ---------- */
(async function boot() {
  const qs = new URLSearchParams(location.search);
  if (!TOKEN) {
    const ind = qs.get('industry');
    if (ind && LEVE[ind]) { S.industry = ind; S.city = qs.get('city') || ''; S.state = qs.get('state') || ''; return renderSignup(); }
    if (qs.get('login') === null) return renderSignup();
    return renderLogin();
  }
  try { await loadPipeline(); render(); }
  catch (e) { setToken(null); renderLogin(e.status === 401 ? 'Please log in again.' : e.message); }
})();

/* Tells PREPHUB when a booked client is picked up (card opened) and called (Call tapped). */
const _touched = new Set();
function bookingTouch(leadId, kind) {
  if (!leadId || S.sample || _touched.has(kind + leadId)) return; _touched.add(kind + leadId);
  api('booking_touch', { leadId, kind }).catch(() => _touched.delete(kind + leadId));
}
/* Click-to-call: Twilio rings the member's phone, then connects the client. Recorded and summarized by AI. */
const VOICE = () => PH_CONFIG.api.replace('workspace-api', 'leadleve-voice');
async function vapi(action, body) {
  const res = await fetch(VOICE(), { method: 'POST', headers: { 'Content-Type': 'application/json', ...(TOKEN ? { 'x-ws-session': TOKEN } : {}) }, body: JSON.stringify({ action, ...body }) });
  const data = await res.json().catch(() => ({})); if (!res.ok) { const e = new Error(data.error || 'Something went wrong.'); e.status = res.status; throw e; } return data;
}
document.addEventListener('click', async (e) => {
  const a = e.target.closest('a[href^="tel:"][data-lead]'); if (!a || !a.dataset.lead) return;
  e.preventDefault(); e.stopPropagation(); if (a.dataset.busy) return; a.dataset.busy = '1';
  try { const r = await vapi('dial', { leadId: a.dataset.lead }); toast(`Calling your phone now. Answer to connect to ${r.name}.`); _calls.delete(a.dataset.lead); }
  catch (err) { if (err.status === 503) { bookingTouch(a.dataset.lead, 'call'); location.href = a.getAttribute('href'); } else toast(err.message); }
  finally { setTimeout(() => delete a.dataset.busy, 4000); }
}, true);
const _calls = new Map();
const dur = (s) => s ? (s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`) : '';
const CALL_ST = { completed: 'Connected', connected: 'Connected', no_answer: 'No answer', busy: 'Busy', agent_missed: 'You missed it', dialing: 'Calling', agent_answered: 'Calling' };
async function paintCalls(id) {
  const box = document.querySelector(`[data-calls="${id}"]`); if (!box) return;
  if (!_calls.has(id)) { _calls.set(id, null); try { _calls.set(id, (await vapi('call_log', { leadId: id })).calls || []); } catch (e) { _calls.set(id, []); } }
  const list = _calls.get(id); if (!list) return;
  box.innerHTML = `<div class="cd-l">Call summaries</div>` + (list.length ? list.map((c) => { const j = c.summary_json || {};
    return `<div class="cd-call"><div class="cd-call-h"><b>${new Date(c.started_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</b><span>${esc(CALL_ST[c.status] || c.status)}${c.duration_sec ? ' · ' + dur(c.duration_sec) : ''}</span>${j.interest ? `<i class="cd-int ${esc(j.interest)}">${esc(j.interest)}</i>` : ''}</div>
      ${c.summary ? `<p>${esc(c.summary)}</p>` : c.status === 'completed' ? '<p class="cd-sub">Summary is being written…</p>' : ''}
      ${j.next_step ? `<p class="cd-next"><b>Next step:</b> ${esc(j.next_step)}</p>` : ''}</div>`; }).join('') : '<div class="cd-sub">No calls yet. Tap the phone number to call through LeadLeve. The AI writes the summary for you.</div>');
}
setInterval(() => { if (S.open) { bookingTouch(S.open, 'pickup'); paintCalls(S.open); } }, 1500);
setInterval(() => { if (S.open) _calls.delete(S.open); }, 20000);
