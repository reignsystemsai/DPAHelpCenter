// Doug's Calendar (Tools → Calendar): rolling Day / 7 Days / 2 Weeks / Month / Year views.
// Call blocks come from Doug's booking hours (30-min slots), showing blocks are 5–8 PM hourly,
// classes and the monthly live webinar come from private.doug_calendar_blocks.
const TZ = 'America/New_York';
const SHOW_HOURS = [17, 18, 19];
const WD = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const key = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const add = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const monday = d => add(d, -((d.getDay() + 6) % 7));
const etParts = new Intl.DateTimeFormat('en-US', { timeZone: TZ, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' });
function etToday() { const p = Object.fromEntries(etParts.formatToParts(new Date()).map(x => [x.type, x.value])); return new Date(+p.year, +p.month - 1, +p.day); }
function etInstant(d, hour, minute) { // wall-clock time in New York → epoch ms
  const guess = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), hour, minute);
  const p = Object.fromEntries(etParts.formatToParts(new Date(guess)).map(x => [x.type, x.value]));
  const shown = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
  return guess + (guess - shown);
}
const hm = t => { const [h, m] = String(t).split(':').map(Number); return h + m / 60; };
const label = h => `${Math.floor(h) % 12 || 12}:${pad(Math.round((h % 1) * 60))} ${h < 12 ? 'AM' : 'PM'}`;
const shortLabel = h => (h % 1 ? label(h) : `${Math.floor(h) % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`);

const state = { view: '2w', anchor: null, data: { hours: [], blocks: [], holds: [], bookings: [] }, open: '' };

function lastWeekdayOfMonth(y, m, dow) { const d = new Date(y, m + 1, 0); while (d.getDay() !== dow) d.setDate(d.getDate() - 1); return d; }
function blocksOn(d) {
  const k = key(d), out = [];
  for (const b of state.data.blocks) {
    if (k < b.from_date || (b.to_date && k > b.to_date) || d.getDay() !== b.weekday) continue;
    if (b.rule === 'last_weekday_of_month' && +lastWeekdayOfMonth(d.getFullYear(), d.getMonth(), b.weekday) !== +d) continue;
    out.push({ ...b, start: hm(b.starts), end: hm(b.ends) });
  }
  return out;
}
function prepOn(d) {
  const out = [];
  for (const b of state.data.blocks) {
    if (b.kind !== 'webinar' || !b.prep_days) continue;
    const target = add(d, b.prep_days);
    if (blocksOn(target).some(x => x.id === b.id)) out.push({ ...b, target });
  }
  return out;
}
// Days off and one-day hours are set from Doug's RealtorLeve calendar (same calendar Bobby books into).
const isOff = d => (state.data.off || []).includes(key(d));
function callSlots(d) {
  const out = [], ov = (state.data.day_hours || {})[key(d)];
  if (isOff(d)) return out;
  for (const w of ov ? [ov] : state.data.hours.filter(h => h.weekday === d.getDay()))
    for (let h = hm(w.opens); h + 0.5 <= hm(w.closes); h += 0.5) out.push(h);
  return out;
}
function slotInfo(d, h, kind) {
  const ms = etInstant(d, Math.floor(h), Math.round((h % 1) * 60));
  const span = kind === 'showing' ? 3600e3 : 1800e3;
  const booking = kind === 'call' && state.data.bookings.find(b => Math.abs(Date.parse(b.slot) - ms) < span && Date.parse(b.slot) >= ms);
  const hold = state.data.holds.find(x => x.kind === kind && Date.parse(x.slot) === ms);
  const cls = blocksOn(d).find(b => h < b.end && h + (kind === 'showing' ? 1 : 0.5) > b.start);
  return { ms, booking, hold, blocked: cls, taken: Boolean(booking || hold) };
}

const avatar = who => who && who !== 'Doug' ? `<i class="dc-av" title="Booked by ${esc(who)}">${esc(who.trim()[0].toUpperCase())}</i>` : '';
function chip(text, style, data, who) { return `<button type="button" class="dc-chip ${style}" ${data}>${avatar(who)}${esc(text)}</button>`; }
function dayCell(d, opts = {}) {
  const T = etToday(), isT = +d === +T, dim = opts.month !== undefined && d.getMonth() !== opts.month;
  const calls = callSlots(d), open = calls.filter(h => !slotInfo(d, h, 'call').taken).length;
  const shows = isOff(d) ? [] : SHOW_HOURS.filter(h => !slotInfo(d, h, 'showing').blocked);
  const showOpen = shows.filter(h => !slotInfo(d, h, 'showing').taken).length;
  const items = [];
  for (const b of blocksOn(d)) items.push(chip(`${shortLabel(b.start)} ${b.kind === 'class' ? 'CLASS' : 'WEBINAR'}`, b.kind === 'class' ? 'dc-red' : 'dc-live',
    `data-detail="${esc(`${label(b.start)}–${label(b.end)} · ${b.title}${b.detail ? ' · ' + b.detail : ''}`)}" data-k="${key(d)}${b.id}"${b.kind === 'webinar' ? ` data-webinar="${key(d)}" data-room="${esc(b.webinar_id || '')}"` : ''}`));
  for (const p of prepOn(d)) items.push(chip('PREP DUE', 'dc-prep', `data-detail="${esc(`${p.title} on ${p.target.toDateString()} — have ready: presentation/slides, giveaway, links, talk track`)}" data-k="${key(d)}prep${p.id}" data-webinar="${key(p.target)}" data-room="${esc(p.webinar_id || '')}"`));
  for (const h of calls) { const s = slotInfo(d, h, 'call'); if (s.taken) items.push(chip(label(h), 'dc-navy', `data-detail="${esc(`${label(h)} call · ${s.booking ? s.booking.name + (s.booking.phone ? ' · ' + s.booking.phone : '') : (s.hold.name || 'Held') + ' · booked by ' + s.hold.booked_by}`)}" data-k="${key(d)}c${h}"`, s.hold?.booked_by)); }
  for (const h of SHOW_HOURS) { const s = slotInfo(d, h, 'showing'); if (s.hold) items.push(chip(`${shortLabel(h)} SHOWING`, 'dc-showing', `data-detail="${esc(`${label(h)} showing · ${s.hold.name || 'Held'} · booked by ${s.hold.booked_by}`)}" data-k="${key(d)}s${h}"`, s.hold.booked_by)); }
  return `<div class="dc-day${isT ? ' is-today' : ''}${(d < T && !isT) || dim ? ' is-past' : ''}" style="min-height:${opts.h || 92}px">
    <div class="dc-day-head"><span>${WD[d.getDay()]}</span><b>${d.getDate()}</b></div>${isOff(d) ? '<div class="dc-line dc-line-show">Off</div>' : ''}
    ${calls.length ? `<div class="dc-line dc-line-call">Calls ${open} of ${calls.length} open</div>` : ''}
    ${shows.length ? `<div class="dc-line dc-line-show">Showings ${showOpen} of ${shows.length} open</div>` : ''}
    ${items.join('')}</div>`;
}
const grid = (days, o) => { let h = ''; for (let i = 0; i < days.length; i += 7) h += `<div class="dc-grid">${days.slice(i, i + 7).map(d => dayCell(d, o)).join('')}</div>`; return h; };
const fmt = (d, o) => d.toLocaleDateString('en-US', o || { month: 'short', day: 'numeric' });

function dayView(a) {
  const rows = [];
  const blocks = blocksOn(a);
  for (let h = 8; h <= 22; h++) {
    let slot = '';
    const cls = blocks.find(b => h >= Math.floor(b.start) && h < b.end);
    const calls = callSlots(a).filter(x => Math.floor(x) === h);
    if (cls) slot = `<div class="dc-band ${cls.kind === 'class' ? 'dc-red' : 'dc-live'}">${esc(cls.kind === 'class' ? 'CLASS · ' + cls.title : cls.title)}</div>`;
    else if (calls.length) slot = `<div class="dc-pair">${calls.map(x => { const s = slotInfo(a, x, 'call');
      return `<button type="button" class="dc-slot ${s.taken ? 'is-taken' : ''}" data-hold="call" data-ms="${s.ms}" ${s.booking ? 'data-locked' : ''}>${avatar(s.hold?.booked_by)}${label(x)} · ${s.booking ? esc(s.booking.name) : s.hold ? esc(s.hold.name || 'Held') : 'Open'}</button>`; }).join('')}</div>`;
    else if (SHOW_HOURS.includes(h)) { const s = slotInfo(a, h, 'showing');
      slot = `<button type="button" class="dc-slot dc-slot-show ${s.taken ? 'is-taken' : ''}" data-hold="showing" data-ms="${s.ms}">${avatar(s.hold?.booked_by)}${label(h)} Showing · ${s.hold ? esc(s.hold.name || 'Held') : 'Open'}</button>`; }
    rows.push(`<div class="dc-hour"><span>${shortLabel(h)}</span><div>${slot}</div></div>`);
  }
  const prep = prepOn(a).map(p => `<div class="dc-band dc-prep">PREP DUE · ${esc(p.title)} on ${esc(p.target.toDateString())} — slides, giveaway, links, talk track</div>`).join('');
  return `<div class="dc-dayview">${prep}${rows.join('')}</div>`;
}
function yearView(y) {
  const T = etToday(); let h = '<div class="dc-year">';
  for (let m = 0; m < 12; m++) {
    const first = new Date(y, m, 1), s = monday(first), ds = [...Array(42)].map((_, i) => add(s, i));
    h += `<button type="button" class="dc-ymonth" data-month="${m}"><strong>${fmt(first, { month: 'long' })}</strong><div class="dc-ygrid">${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map(x => `<i>${x}</i>`).join('')}${ds.map(d => {
      const b = blocksOn(d); const cls = d.getMonth() !== m ? 'out' : +d === +T ? 'today' : b.some(x => x.kind === 'webinar') ? 'live' : b.length ? 'class' : '';
      return `<span class="${cls}">${d.getDate()}</span>`; }).join('')}</div></button>`;
  }
  return h + '</div>';
}
function body() {
  const v = state.view, a = state.anchor;
  if (v === '1d') return { label: fmt(a, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }), html: dayView(a) };
  if (v === '7d') { const ds = [...Array(7)].map((_, i) => add(monday(a), i)); return { label: `${fmt(ds[0])} – ${fmt(ds[6])}`, html: grid(ds, { h: 200 }) }; }
  if (v === '1m') { const first = new Date(a.getFullYear(), a.getMonth(), 1), s = monday(first), last = new Date(a.getFullYear(), a.getMonth() + 1, 0);
    const n = Math.ceil(((last - s) / 864e5 + 1) / 7) * 7; return { label: fmt(first, { month: 'long', year: 'numeric' }), html: grid([...Array(n)].map((_, i) => add(s, i)), { month: a.getMonth(), h: 104 }) }; }
  if (v === '1y') return { label: String(a.getFullYear()), html: yearView(a.getFullYear()) };
  const ds = [...Array(14)].map((_, i) => add(monday(a), i)); return { label: `${fmt(ds[0])} – ${fmt(ds[13])}`, html: grid(ds, {}) };
}
function header(lbl, overlay) {
  return `<div class="dc-head"><div><div class="dc-kicker">TOOLS · CALENDAR</div><h2>My Calendar</h2></div><div class="dc-tools">
    <div class="dc-views">${[['1d', 'Day'], ['7d', '7 Days'], ['2w', '2 Weeks'], ['1m', 'Month'], ['1y', 'Year']].map(([k, l]) => `<button type="button" data-view-mode="${k}" class="${state.view === k ? 'on' : ''}">${l}</button>`).join('')}</div>
    <button type="button" class="dc-btn" data-nav="-1" aria-label="Back">‹</button><button type="button" class="dc-btn" data-today>Today</button><button type="button" class="dc-btn" data-nav="1" aria-label="Forward">›</button>
    ${overlay ? '<button type="button" class="dc-btn dc-close" data-close aria-label="Close">✕</button>' : ''}<span class="dc-range">${esc(lbl)}</span></div></div>`;
}
const setters = () => { const T = etToday(), from = new Date(T.getFullYear(), T.getMonth(), 1).getTime(), tally = {};
  for (const h of state.data.holds) if (h.booked_by && h.booked_by !== 'Doug' && Date.parse(h.slot) >= from) tally[h.booked_by] = (tally[h.booked_by] || 0) + 1;
  const rows = Object.entries(tally).sort((a, b) => b[1] - a[1]);
  return `<div class="dc-setters"><b>Setters this month</b>${rows.length ? rows.map(([who, n], i) => `<span>${i === 0 ? '★ ' : ''}${avatar(who)}${esc(who)} · ${n} booked</span>`).join('') : '<span>No bookings by setters yet</span>'}</div>`; };
const legendBase = '<div class="dc-legend"><span class="dc-key dc-navy"></span>Call blocks 2–4 PM (30 min) <span class="dc-key dc-showing"></span>Showing blocks 5–8 PM (1 hr) <span class="dc-key dc-red"></span>Class (blocked) <span class="dc-key dc-live"></span>Live webinar <span class="dc-key dc-prep"></span>Prep due</div>';
const legendTail = '<div class="dc-detail" aria-live="polite"></div>';

function anchorFor(v) { const T = etToday(); return v === '1y' ? new Date(T.getFullYear(), 0, 1) : v === '1m' ? new Date(T.getFullYear(), T.getMonth(), 1) : T; }
function shift(dir) { const v = state.view, a = state.anchor;
  state.anchor = v === '1d' ? add(a, dir) : v === '7d' ? add(a, 7 * dir) : v === '2w' ? add(a, 14 * dir) : v === '1m' ? new Date(a.getFullYear(), a.getMonth() + dir, 1) : new Date(a.getFullYear() + dir, 0, 1); }

async function rpc(action, extra = {}) {
  const db = client(); if (!db) return;
  const from = add(state.anchor || etToday(), -45), to = add(state.anchor || etToday(), 400);
  const { data, error } = await db.rpc('doug_calendar', { p_action: action, p_from: key(from), p_to: key(to), ...extra });
  if (error) throw error;
  state.data = { hours: data.hours || [], off: data.off || [], day_hours: data.day_hours || {}, blocks: data.blocks || [], holds: data.holds || [], bookings: data.bookings || [] };
}

function wire(root) {
  root.querySelectorAll('[data-view-mode]').forEach(b => b.onclick = () => { state.view = b.dataset.viewMode; state.anchor = anchorFor(state.view); render(); });
  root.querySelectorAll('[data-nav]').forEach(b => b.onclick = () => { shift(+b.dataset.nav); render(); });
  root.querySelectorAll('[data-today]').forEach(b => b.onclick = () => { state.anchor = anchorFor(state.view); render(); });
  root.querySelectorAll('[data-close]').forEach(b => b.onclick = () => { state.view = '2w'; state.anchor = etToday(); render(); });
  root.querySelectorAll('[data-month]').forEach(b => b.onclick = () => { state.anchor = new Date(state.anchor.getFullYear(), +b.dataset.month, 1); state.view = '1m'; render(); });
  root.querySelectorAll('.dc-chip').forEach(c => c.onclick = () => {
    const box = root.querySelector('.dc-detail');
    if (c.dataset.webinar && c.dataset.room && c.dataset.webinar === key(etToday()) && !c.classList.contains('dc-prep')) { openRoom(c.dataset.room); return; }
    if (state.open === c.dataset.k) { state.open = ''; box.innerHTML = ''; return; }
    state.open = c.dataset.k; box.innerHTML = `<div class="dc-card">${c.dataset.detail}</div>`;
    if (c.dataset.webinar) webinarCard(box, c.dataset.webinar, c.dataset.room);
  });
  root.querySelectorAll('[data-hold]').forEach(b => b.onclick = async () => {
    if (b.hasAttribute('data-locked')) return;
    const slot = new Date(+b.dataset.ms).toISOString();
    b.disabled = true;
    try { await rpc(b.classList.contains('is-taken') ? 'release' : 'hold', { p_kind: b.dataset.hold, p_slot: slot }); }
    catch (e) { console.warn('Calendar update failed', e); }
    render();
  });
}

const client = () => (typeof supabaseClient !== 'undefined' ? supabaseClient : window.supabaseClient);
function openRoom(id) { const url = new URL('/manager/live-room/', location.origin); url.searchParams.set('id', id); window.open(url, '_blank', 'noopener'); }
async function webinarCard(box, day, room) {
  const wrap = document.createElement('div'); wrap.className = 'dc-card dc-webcard';
  wrap.innerHTML = `<div class="dc-webrow">${room ? '<button type="button" class="dc-btn dc-go">Go to live room</button>' : ''}
    <label class="dc-btn dc-upload">Upload slides<input type="file" accept="application/pdf,image/png,image/jpeg,image/webp" multiple hidden></label>
    <span class="dc-upstatus" role="status"></span></div><ul class="dc-slides"><li>Loading slides…</li></ul>`;
  box.append(wrap);
  wrap.querySelector('.dc-go')?.addEventListener('click', () => openRoom(room));
  const list = wrap.querySelector('.dc-slides'), status = wrap.querySelector('.dc-upstatus');
  async function load() {
    const { data, error } = await client().storage.from('webinar-slides').list(day, { sortBy: { column: 'name', order: 'asc' } });
    if (error) { list.innerHTML = `<li>${esc(error.message)}</li>`; return; }
    const files = (data || []).filter(f => f.name && !f.name.startsWith('.'));
    list.innerHTML = files.length ? files.map(f => `<li><button type="button" data-open="${esc(f.name)}">${esc(f.name)}</button></li>`).join('') : '<li>No slides uploaded yet for this webinar.</li>';
    list.querySelectorAll('[data-open]').forEach(b => b.onclick = async () => {
      const { data: signed } = await client().storage.from('webinar-slides').createSignedUrl(`${day}/${b.dataset.open}`, 900);
      if (signed?.signedUrl) window.open(signed.signedUrl, '_blank', 'noopener');
    });
  }
  wrap.querySelector('input[type=file]').addEventListener('change', async e => {
    const files = [...e.target.files]; e.target.value = '';
    for (const f of files) {
      status.textContent = `Uploading ${f.name}…`;
      const name = f.name.replace(/[^\w.\- ]+/g, '').trim() || 'slides';
      const { error } = await client().storage.from('webinar-slides').upload(`${day}/${name}`, f, { upsert: true, contentType: f.type });
      status.textContent = error ? `Upload failed: ${error.message}` : `${name} uploaded.`;
    }
    load();
  });
  load();
}

function render() {
  const host = document.getElementById('dougCalendar'); if (!host) return;
  if (!state.anchor) state.anchor = etToday();
  const big = state.view !== '2w', b = body();
  let ov = document.getElementById('dougCalendarOverlay');
  if (big) {
    const ds = [...Array(14)].map((_, i) => add(monday(etToday()), i));
    host.innerHTML = `<div class="dc-panel">${header(`${fmt(ds[0])} – ${fmt(ds[13])}`, false)}${grid(ds, {})}${legendBase}${setters()}${legendTail}</div>`;
    if (!ov) { ov = document.createElement('div'); ov.id = 'dougCalendarOverlay'; ov.className = 'dc-overlay'; document.body.append(ov); }
    ov.innerHTML = `${header(b.label, true)}${b.html}${legendBase}${setters()}${legendTail}`; wire(ov);
  } else { ov?.remove(); host.innerHTML = `<div class="dc-panel">${header(b.label, false)}${b.html}${legendBase}${setters()}${legendTail}</div>`; }
  wire(host);
}

async function refresh() {
  try { await rpc('get'); } catch (e) { console.warn('Calendar could not load', e); }
  render();
}
document.addEventListener('click', e => { if (e.target.closest('[data-view="calendar"]')) refresh(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && document.getElementById('dougCalendarOverlay')) { state.view = '2w'; state.anchor = etToday(); render(); } });
window.addEventListener('prephub-manager-authenticated', refresh, { once: true });
setInterval(() => { if (document.getElementById('view-calendar')?.classList.contains('active') && !document.getElementById('dougCalendarOverlay')) refresh(); }, 120000);
render();
