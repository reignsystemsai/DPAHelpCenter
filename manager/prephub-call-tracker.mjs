// PREPHUB call registrations: who booked a call, which hub, which agent the round robin picked,
// and how fast it moved (came in -> booked -> assigned -> picked up -> called).
const HUBS = [
  { key: 'credit repair', label: 'Credit Leve' },
  { key: 'real estate', label: 'Realtor Leve' },
  { key: 'mortgage', label: 'Lender Leve' }
];
const hubLabel = k => (HUBS.find(h => h.key === k) || { label: k || 'Hub' }).label;
const RANGES = [['today', 'Today'], ['yesterday', 'Yesterday'], ['7', 'Last 7 days'], ['30', 'Last 30 days'], ['day', 'Pick a day']];
const etDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' });
const etTime = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const t = v => v ? etTime.format(new Date(v)) : '';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const phoneFmt = p => { const d = String(p || '').replace(/\D/g, '').slice(-10); return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : (p || ''); };
const gap = (a, b) => {
  if (!a || !b) return '';
  const m = Math.max(0, Math.round((Date.parse(b) - Date.parse(a)) / 60000));
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60); if (h < 48) return `${h}h ${m % 60 ? (m % 60) + 'm' : ''}`.trim();
  return `${Math.round(h / 24)}d`;
};
const avgGap = (rows, a, b) => {
  const xs = rows.filter(r => r[a] && r[b]).map(r => Date.parse(r[b]) - Date.parse(r[a]));
  if (!xs.length) return '—';
  const iso0 = new Date(0).toISOString();
  return gap(iso0, new Date(xs.reduce((s, x) => s + x, 0) / xs.length).toISOString());
};

// ET midnight -> UTC for a YYYY-MM-DD day.
function etStart(ymd) {
  const guess = new Date(ymd + 'T05:00:00Z');
  const hour = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hourCycle: 'h23' }).format(guess));
  return new Date(guess.getTime() - hour * 3600000);
}
function rangeOf(key, day) {
  const today = etDay.format(new Date());
  const add = (ymd, n) => { const d = new Date(ymd + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  let from = today, through = today;
  if (key === 'yesterday') from = through = add(today, -1);
  if (key === '7') from = add(today, -6);
  if (key === '30') from = add(today, -29);
  if (key === 'day' && /^\d{4}-\d{2}-\d{2}$/.test(day || '')) from = through = day;
  return { from: etStart(from), to: etStart(add(through, 1)) };
}

function sample() {
  const now = Date.now(), m = n => new Date(now - n * 60000).toISOString();
  return [
    { id: 's1', state: 'assigned', industry: 'credit repair', first_name: 'Tasha', last_name: 'Green', phone: '3055550142', email: 'tasha@example.com', city: 'Miami', came_in: m(2900), booked_at: m(95), assigned_at: m(95), picked_up_at: m(80), first_called_at: m(40), call_at: m(40), agent: 'Pilot test (Doug)', calls: [{ started_at: m(40), status: 'completed', duration_sec: 412, summary: 'Client wants to raise her score above 640 before applying in the spring. Two collections and one late payment she believes is an error. Sending her credit report today.' }] },
    { id: 's2', state: 'assigned', industry: 'mortgage', first_name: 'Marcus', last_name: 'Hill', phone: '4045550188', email: 'marcus@example.com', city: 'Atlanta', came_in: m(1500), booked_at: m(70), assigned_at: m(70), picked_up_at: m(22), first_called_at: null, call_at: new Date(now + 90 * 60000).toISOString(), agent: 'Lender member' },
    { id: 's3', state: 'assigned', industry: 'real estate', first_name: 'Alicia', last_name: 'Ramos', phone: '4075550111', email: 'alicia@example.com', city: 'Orlando', came_in: m(600), booked_at: m(30), assigned_at: m(30), picked_up_at: null, first_called_at: null, call_at: new Date(now + 26 * 60 * 60000).toISOString(), agent: 'Realtor member' },
    { id: 's4', state: 'unassigned', industry: 'credit repair', first_name: 'Dre', last_name: 'Johnson', phone: '8135550190', email: 'dre@example.com', city: 'Tampa', came_in: m(300), booked_at: m(12), call_at: new Date(now + 5 * 60 * 60000).toISOString() }
  ];
}

export function mountCallTracker(root, { client, preview = false }) {
  const st = { range: 'today', day: '', hub: 'all', rows: [], sample: false, loading: true, error: '', open: new Set(), live: [], liveSample: false, busy: '' };

  async function load() {
    st.loading = true; paint();
    const r = rangeOf(st.range, st.day);
    try {
      const { data, error } = await client.rpc('manager_call_registrations', { p_from: r.from.toISOString(), p_to: r.to.toISOString() });
      if (error) throw error;
      st.rows = Array.isArray(data) ? data : [];
      st.error = '';
    } catch (e) { st.rows = []; st.error = 'Call registrations could not load.'; }
    st.sample = preview && !st.rows.length;
    if (st.sample) st.rows = sample();
    st.loading = false; paint();
  }

  async function loadLive() {
    try { const { data, error } = await client.rpc('manager_live_calls'); if (error) throw error; st.live = Array.isArray(data) ? data : []; } catch (e) { st.live = []; }
    st.liveSample = preview && !st.live.length;
    if (st.liveSample) st.live = [{ id: 'demo', status: 'connected', connected_at: new Date(Date.now() - 194000).toISOString(), industry: 'credit repair', agent: 'Pilot test (Doug)', client: 'Tasha Green', city: 'Miami' }];
    const box = root.querySelector('[data-ct-live]'); if (box) box.outerHTML = liveStrip();
  }
  async function join(callId, mode) {
    if (st.liveSample) { flash('Preview: on a real call, Twilio now rings your cell ' + (mode === 'whisper' ? 'so you can talk to the agent only.' : 'so you can listen muted.')); return; }
    st.busy = callId + mode;
    try { const { data, error } = await client.functions.invoke('leadleve-voice', { body: { action: 'listen', callId, mode } });
      if (error) { let m = error.message; try { m = (await error.context.json()).error || m; } catch (_) {} throw new Error(m); }
      flash(mode === 'whisper' ? 'Calling your cell. Answer to whisper to the agent. The client can\'t hear you.' : 'Calling your cell. Answer to listen in. You\'re muted.');
    } catch (e) { flash(e.message || 'Could not join the call.'); }
    st.busy = '';
  }
  function flash(msg) { const n = root.querySelector('[data-ct-flash]'); if (n) { n.textContent = msg; n.hidden = false; clearTimeout(flash.t); flash.t = setTimeout(() => { n.hidden = true; }, 6000); } }
  const since = v => { const s = Math.max(0, Math.round((Date.now() - Date.parse(v)) / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  function liveStrip() {
    if (!st.live.length) return '<div data-ct-live></div>';
    return `<div class="ct-live" data-ct-live>${st.live.map(c => `<div class="ct-lv">
      <span class="ct-dot"></span><b>LIVE</b>
      <span class="ct-lv-who"><strong>${esc(c.client || 'Client')}</strong><small>${esc(hubLabel(c.industry))} · ${esc(c.agent || '')}</small></span>
      <span class="ct-lv-t">${c.connected_at ? esc(since(c.connected_at)) : 'Ringing'}</span>
      <button type="button" data-ct-join="${esc(c.id)}" data-mode="listen">Listen</button>
      <button type="button" class="alt" data-ct-join="${esc(c.id)}" data-mode="whisper">Whisper</button></div>`).join('')}</div>`;
  }

  function stepCell(label, at, from, done) {
    return `<div class="ct-step ${at ? 'on' : ''} ${done ? 'done' : ''}"><i></i><b>${label}</b><span>${at ? esc(t(at)) : 'Waiting'}</span>${at && from ? `<em>+${esc(gap(from, at))}</em>` : ''}</div>`;
  }

  function row(r) {
    const name = `${r.first_name || ''} ${r.last_name || ''}`.trim() || 'Client';
    const status = r.state === 'unassigned' ? ['ct-red', 'Unassigned'] : r.first_called_at ? ['ct-green', 'Called'] : r.picked_up_at ? ['ct-blue', 'Picked up'] : ['ct-amber', 'Not picked up'];
    const open = st.open.has(r.id);
    return `<article class="ct-row ${open ? 'open' : ''}">
      <button class="ct-head" type="button" data-ct-open="${esc(r.id)}" aria-expanded="${open}">
        <span class="ct-who"><strong>${esc(name)}</strong><small>${esc(phoneFmt(r.phone))}${r.city ? ' · ' + esc(r.city) : ''}</small></span>
        <span class="ct-hub">${esc(hubLabel(r.industry))}</span>
        <span class="ct-agent">${r.agent ? `<small>Round robin to</small><strong>${esc(r.agent)}</strong>` : '<small>Round robin</small><strong class="ct-none">No agent free</strong>'}</span>
        <span class="ct-when"><small>Booked</small><strong>${esc(t(r.booked_at))}</strong></span>
        <span class="ct-pill ${status[0]}">${status[1]}</span>
        <svg class="ct-chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="m6 9 6 6 6-6"/></svg>
      </button>
      ${open ? `<div class="ct-body">
        <div class="ct-steps">
          ${stepCell('Came in', r.came_in, null, true)}
          ${stepCell('Registered for call', r.booked_at, r.came_in, true)}
          ${stepCell(r.agent ? 'Assigned to ' + r.agent : 'Assigned', r.assigned_at, r.booked_at, true)}
          ${stepCell('Agent picked up', r.picked_up_at, r.assigned_at, true)}
          ${stepCell('Client called', r.first_called_at, r.booked_at, true)}
          ${stepCell('Connected', r.first_connected_at || (r.calls || []).find(c => c.status === 'completed')?.started_at, r.first_called_at, true)}
        </div>
        ${(r.calls || []).length ? `<div class="ct-calls"><small>Call summaries (AI)</small>${r.calls.map(c => `<div class="ct-call"><b>${esc(t(c.started_at))}</b><span>${esc({ completed: 'Connected', connected: 'Connected', no_answer: 'No answer', busy: 'Busy', agent_missed: 'Agent missed it' }[c.status] || c.status)}${c.duration_sec ? ' · ' + Math.round(c.duration_sec / 60) + ' min' : ''}</span>${c.summary ? `<p>${esc(c.summary)}</p>` : ''}</div>`).join('')}</div>` : ''}
        <div class="ct-meta"><span><small>Scheduled call</small>${esc(t(r.call_at))}</span><span><small>Email</small>${esc(r.email || '')}</span>${r.state === 'unassigned' ? '<span class="ct-warn">No member was open at that time. Sent to info@leadleve.com to place.</span>' : ''}</div>
      </div>` : ''}
    </article>`;
  }

  function paint() {
    const all = st.rows;
    const list = st.hub === 'all' ? all : all.filter(r => r.industry === st.hub);
    const count = k => (k === 'all' ? all : all.filter(r => r.industry === k)).length;
    const assigned = list.filter(r => r.state === 'assigned');
    const tiles = [
      ['Registered', list.length, ''],
      ['Round robined', assigned.length, ''],
      ['Unassigned', list.length - assigned.length, list.length - assigned.length ? 'red' : ''],
      ['Picked up', assigned.filter(r => r.picked_up_at).length, ''],
      ['Called', assigned.filter(r => r.first_called_at).length, ''],
      ['Avg booked → called', avgGap(assigned, 'booked_at', 'first_called_at'), '']
    ];
    root.innerHTML = `<section class="ct">
      <header class="ct-top">
        <div><div class="ct-eyebrow">PREPHUB · LEADLEVE</div><h3>Call registrations</h3></div>
        <div class="ct-tools">
          <select data-ct-range aria-label="Date range">${RANGES.map(([k, l]) => `<option value="${k}" ${k === st.range ? 'selected' : ''}>${l}</option>`).join('')}</select>
          ${st.range === 'day' ? `<input type="date" data-ct-day value="${esc(st.day)}" aria-label="Pick a day">` : ''}
        </div>
      </header>
      ${liveStrip()}<p class="ct-flash" data-ct-flash hidden></p>
      <nav class="ct-hubs">${[{ key: 'all', label: 'All hubs' }, ...HUBS].map(h => `<button type="button" data-ct-hub="${esc(h.key)}" class="${st.hub === h.key ? 'on' : ''}">${esc(h.label)}<b>${count(h.key)}</b></button>`).join('')}</nav>
      ${st.sample ? '<p class="ct-note">Preview: no real bookings in this range yet, so sample rows are shown.</p>' : ''}
      <div class="ct-tiles">${tiles.map(([l, v, c]) => `<div class="ct-tile ${c}"><strong>${esc(v)}</strong><span>${l}</span></div>`).join('')}</div>
      <div class="ct-list">${st.loading ? '<p class="ct-empty">Loading…</p>' : st.error ? `<p class="ct-empty">${esc(st.error)}</p>` : list.length ? list.map(row).join('') : '<p class="ct-empty">No one registered for a call in this range.</p>'}</div>
    </section>`;
  }

  root.addEventListener('change', e => {
    if (e.target.matches('[data-ct-range]')) { st.range = e.target.value; if (st.range !== 'day') load(); else paint(); }
    if (e.target.matches('[data-ct-day]')) { st.day = e.target.value; load(); }
  });
  root.addEventListener('click', e => {
    const h = e.target.closest('[data-ct-hub]'); if (h) { st.hub = h.dataset.ctHub; paint(); return; }
    const j = e.target.closest('[data-ct-join]'); if (j) { join(j.dataset.ctJoin, j.dataset.mode); return; }
    const o = e.target.closest('[data-ct-open]'); if (o) { const id = o.dataset.ctOpen; st.open.has(id) ? st.open.delete(id) : st.open.add(id); paint(); }
  });
  paint();
  loadLive(); setInterval(() => { if (!document.hidden) loadLive(); }, 8000);
  return { refresh: () => { load(); loadLive(); } };
}
