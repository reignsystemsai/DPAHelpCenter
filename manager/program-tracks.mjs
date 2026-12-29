// Program Tracks (2.0): leads drop into the track with the most money open to them, then into Cherries or the one thing in the way.
// The sorting runs in Supabase (program_lanes). This page only reads. Credit, Tax and Income (1.0) stay exactly as they are.
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const client = () => (typeof supabaseClient !== 'undefined' ? supabaseClient : window.supabaseClient);
const money = n => n == null || n === '' ? '' : '$' + Math.round(Number(n)).toLocaleString('en-US');
export const LANES = [['local', 'City and county', 'Biggest money. 600+ score'], ['florida', 'Florida programs', 'Hometown Heroes and state. 640+'], ['zero', 'Zero down', 'No income limit. 600+ score'], ['fha', 'FHA loan', '3.5% down. 580 to 599'], ['bank', '1099', 'Bank statements, 10% down. 660+']];
export const BUCKETS = [['cherry', 'Cherries', 'Everything checks out. Go now.'], ['ask', 'Ask savings', 'One question away from a cherry.'], ['price', 'Home price', 'High for their income. Talk about a lower price.'], ['savings', 'Savings', 'Everything else lines up. They need the money.'],
  ['taxes', 'Taxes', 'Two years of returns first.'], ['job', 'Job history', 'Two years of work first.'], ['income', 'Income', 'Under $60,000.'], ['none', 'No program yet', 'Nothing open fits them today.'], ['info', 'Missing info', 'No home price or city on file.']];
const NEAR = ['cherry', 'ask', 'price', 'savings'];
const EXTRA = { credit: ['Under 580', 'Credit first', 'They keep working on credit in PREPHUB.'], area: ['Outside Florida', 'Not served today', 'Kept on file for when you open those states.'] };
export const SAVED = [['0', '$0'], ['2500-5000', '$2,500 to $5,000'], ['5000-10000', '$5,000 to $10,000'], ['10000-15000', '$10,000 to $15,000'], ['15000-20000', '$15,000 to $20,000'], ['20000-30000', '$20,000 to $30,000'], ['30000-50000', '$30,000 to $50,000'], ['50000+', '$50,000+']];
const PAY = { w2: 'W-2', 1099: '1099', both: 'W-2 and 1099' };
const rank = v => SAVED.findIndex(s => s[0] === (v === '20000+' ? '20000-30000' : v));
const st = { all: [], arch: false, tests: false, pick: null, program: '', saved: '', pay: '', income: '', score: '', busy: false, error: '', open: new Set(), stay: new Set(), note: {} };

/** The same filters drive the counts and the list. */
export function keep(x, f) {
  if (!f.arch && x.archived) return false;
  if (f.program && !(f.program === 'fha' ? x.track === 'fha' : f.program === 'bank' ? x.bank : x.programs.some(p => p.slug === f.program && !p.later))) return false;
  if (f.saved && (f.saved === 'ask' ? x.saved : !(rank(x.saved) >= rank(f.saved)))) return false;
  if (f.pay && !(x.pay === f.pay || x.pay === 'both')) return false;
  if (f.score && (x.score || 0) < Number(f.score)) return false;
  return !f.income || (x.income || 0) >= Number(f.income);
}
const WHY = { taxes: () => 'Two years of tax returns', job: () => 'Two years of work history', income: () => 'Income under $60,000', price: x => `Home price high for their income. About ${money(x.fits_price)} fits.`, ask: () => 'Savings not asked yet',
  savings: x => `Savings. They need about ${money(x.need)} and are around ${money(x.gap || x.need)} short.`, credit: () => 'Credit under 580', none: () => 'No open program fits them today', info: x => !x.price ? 'No home price on file' : 'City or ZIP not on file', area: () => 'Outside Florida' };
/** One plain next move per person. */
export function move(x) {
  const b = x.bucket;
  if (b === 'cherry') return x.app === 'submitted' ? 'Application is in. Review it.' : (x.app === 'started' ? 'Get them to finish the application.' : 'Call now and get the application in.') + (x.gap > 0 ? ` Heads up: about ${money(x.gap)} short on savings.` : '');
  if (b === 'ask') return `Ask how much they have saved. ${money(x.need)} or more makes them a cherry.`;
  if (b === 'price') return `Talk about homes around ${money(x.fits_price)}${x.saved ? '' : ', and ask what they have saved'}.`;
  if (b === 'savings') return `Needs about ${money(x.need)}. It may be a gift.`;
  if (b === 'taxes') return x.score >= 660 && !x.pay ? 'Ask if they’re 1099. Twelve months of bank statements could work.' : 'Help them file. Step 4 in PREPHUB.';
  if (b === 'job') return 'Build two years of work. Step 3 in PREPHUB.';
  if (b === 'income') return 'See what else counts as income. Step 2 in PREPHUB.';
  if (b === 'info') return 'Ask for the home price and city.';
  if (b === 'credit') return 'Raise the score. 580 opens FHA, 600 opens down payment programs.';
  return b === 'none' ? 'Watch for new programs.' : 'Nothing to do today.';
}
const shown = () => st.all.filter(x => keep(x, st));
const inPick = (x, p) => p.lane === '*' ? x.bucket === p.bucket : p.bucket ? x.track === p.lane && x.bucket === p.bucket : x.track === p.lane;

function lane([k, title, sub], list) {
  const mine = list.filter(x => x.track === k), n = b => mine.filter(x => x.bucket === b).length, on = b => st.pick?.lane === k && st.pick.bucket === b;
  const btn = ([b, t]) => `<button type="button" class="pl-b${n(b) ? '' : ' zero'}" data-lane="${k}" data-bucket="${b}" aria-pressed="${on(b)}"><span>${t}</span><b>${n(b)}</b></button>`;
  const rest = BUCKETS.filter(b => !NEAR.includes(b[0]) && (['taxes', 'job', 'income'].includes(b[0]) || n(b[0])));
  return `<section class="pl-lane"><i class="pl-drop" aria-hidden="true"></i><header><h3>${title}</h3><p>${sub}</p></header>
    <button type="button" class="pl-cherry${n('cherry') ? ' has' : ''}" data-lane="${k}" data-bucket="cherry" aria-pressed="${on('cherry')}"><b>${n('cherry')}</b><span>Cherries</span></button>
    <div class="pl-set"><small>Close</small>${BUCKETS.filter(b => NEAR.includes(b[0]) && b[0] !== 'cherry').map(btn).join('')}</div>
    <div class="pl-set"><small>Working in PREPHUB</small>${rest.map(btn).join('')}</div></section>`;
}
const PRICES = Array.from({ length: 23 }, (_, i) => 150000 + i * 25000);
/** Ask, pick the answer, and they move on the spot. Saved for the tracks only, so nothing goes out to the client. */
function answers(x) {
  const pick = (k, label, now, opts) => `<label><span>${label}</span><select data-ans="${k}" data-id="${x.id}">${now ? '' : '<option value="">Pick one</option>'}${opts.map(([v, t]) => `<option value="${v}"${String(now) === String(v) ? ' selected' : ''}>${t}</option>`).join('')}</select></label>`;
  const price = Number(x.price) || 0, list = price && !PRICES.includes(price) ? [...PRICES, price].sort((a, b) => a - b) : PRICES;
  return `<div class="pl-ans">${pick('saved', 'Savings', x.saved, SAVED)}${pick('price', 'Home price', price, list.map(p => [p, money(p)]))}${pick('pay', 'Pay', x.pay, Object.entries(PAY))}${pick('household', 'Household', x.household, [1, 2, 3, 4, 5, 6, 7, 8].map(n => [n, n === 1 ? '1 person' : n + ' people']))}</div>`;
}
const facts = x => [['Work history', x.work_ok ? 'Two years' : 'Not yet'], ['Tax returns', x.tax_ok ? 'Two years' : 'Not yet'], ['Came in', x.came ? new Date(x.came).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : ''], ['PREPHUB', x.ready + '%']];
function person(x) {
  const name = `${x.first || ''} ${x.last || ''}`.trim() || 'No name', ph = String(x.phone || '').replace(/\D/g, '').slice(-10), fit = x.programs.filter(p => !p.later), later = x.programs.filter(p => p.later), top = fit.reduce((m, p) => Math.max(m, p.amount || 0), 0), open = st.open.has(x.id);
  const what = x.track === 'fha' ? 'FHA loan' : x.bank ? '1099 bank statements' : fit.length ? `${fit.length} program${fit.length === 1 ? '' : 's'}` : 'None yet';
  return `<div class="pl-p${open ? ' open' : ''}"><div class="pl-r"><button type="button" class="pl-n" data-open="${x.id}" aria-expanded="${open}"><b>${esc(name)}</b><small>${esc(x.city || 'No city')}${x.archived ? ' · archive' : ''}${x.test ? ' · test' : ''}</small></button>
      <span><small>Score</small><b>${x.score || '—'}</b></span><span><small>Income</small><b>${money(x.income) || '—'}</b></span><span><small>Home price</small><b>${money(x.price) || '—'}</b></span>
      <span><small>Saved</small><b>${SAVED[rank(x.saved)]?.[1] || 'Ask'}</b></span><span><small>${what}</small><b>${x.track === 'fha' ? money(x.price * .035) + ' down' : x.bank ? '10% down' : top ? 'Up to ' + money(top) : '—'}</b></span>
      ${ph.length === 10 ? `<a class="pl-call" href="tel:+1${ph}">(${ph.slice(0, 3)}) ${ph.slice(3, 6)}-${ph.slice(6)}</a>` : '<em>No phone</em>'}<p>${esc(move(x))}</p></div>
    ${st.note[x.id] ? `<p class="pl-moved" role="status">${esc(st.note[x.id])}</p>` : ''}
    ${open ? `<div class="pl-d"><div><h4>${x.blocks.length ? 'In the way' : 'Nothing in the way'}</h4>${x.blocks.length ? `<ul class="pl-why">${x.blocks.map(b => `<li>${esc(WHY[b](x))}</li>`).join('')}</ul>` : `<p>Score, income, work, taxes and savings all check out.</p>`}<dl>${facts(x).map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl><h4 class="pl-ah">What they told you</h4>${answers(x)}</div>
      <div><h4>Programs</h4>${x.only_open ? '<p>Their income is over the other limits. This one has no income limit.</p>' : ''}${x.track === 'fha' ? `<p>FHA takes 580 and up. On a ${money(x.price)} home, plan for ${money(x.need)} with the appraisal and inspection.</p>` : ''}${x.bank ? `<p>Loan using 12 months of bank statements. Plan for ${money(x.need)}, plus closing costs.</p>` : ''}
        ${fit.length ? `<ul class="pl-prog">${fit.map(p => `<li><span>${esc(p.name)}<small>${esc(p.agency)}${p.where === 'city' ? '. The home must be inside city limits.' : ''}</small></span><b>${p.amount ? 'Up to ' + money(p.amount) : 'Ask'}</b></li>`).join('')}</ul>` : ''}
        ${later.length ? `<h4>Out of money right now</h4><ul class="pl-prog off">${later.map(p => `<li><span>${esc(p.name)}<small>${p.opens_on ? 'Expected ' + new Date(p.opens_on + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : 'No date yet'}</small></span><b>${p.amount ? money(p.amount) : ''}</b></li>`).join('')}</ul>` : ''}
        ${fit.length ? '<p class="pl-fine">Confirm funds before you quote.</p>' : ''}</div></div>` : ''}</div>`;
}
function heading(p) {
  const b = BUCKETS.find(q => q[0] === p.bucket), l = LANES.find(q => q[0] === p.lane), x = EXTRA[p.lane];
  return x ? [x[0], x[2]] : [`${b[1]}${l ? ', ' + l[1] : ''}`, b[2]];
}
const select = (k, label, opts) => `<label><span>${label}</span><select data-f="${k}">${opts.map(([v, t]) => `<option value="${v}"${st[k] === v ? ' selected' : ''}>${t}</option>`).join('')}</select></label>`;
function view() {
  if (st.error) return `<div class="pl-msg">${esc(st.error)}</div>`;
  if (st.busy && !st.all.length) return '<div class="pl-msg">Sorting your leads…</div>';
  const base = st.all.filter(x => st.arch || !x.archived), list = shown(), n = b => list.filter(x => x.bucket === b).length, live = list.filter(x => LANES.some(l => l[0] === x.track));
  const progs = {}; for (const x of base) for (const p of x.programs) if (!p.later) (progs[p.slug] ||= { t: p.name, n: 0 }).n++;
  const fha = base.filter(x => x.track === 'fha').length, bank = base.filter(x => x.bank).length;
  if (!st.pick) st.pick = { lane: '*', bucket: n('cherry') ? 'cherry' : 'ask' };
  const people = list.filter(x => inPick(x, st.pick) || st.stay.has(x.id)), [t, sub] = heading(st.pick), waiting = st.all.filter(x => x.archived).length;
  const tile = (b, label, note) => `<button type="button" data-lane="*" data-bucket="${b}" aria-pressed="${st.pick.lane === '*' && st.pick.bucket === b}"><b>${n(b)}</b><span>${label}</span><small>${note}</small></button>`;
  return `<div class="pl-top"><h2>PROGRAM <span>TRACKS</span></h2><em>Version 2.0</em><label class="pl-sw"><input type="checkbox" data-sw="arch"${st.arch ? ' checked' : ''}><span>Include archive (${waiting})</span></label><label class="pl-sw"><input type="checkbox" data-sw="tests"${st.tests ? ' checked' : ''}><span>Show test clients</span></label></div>
    <div class="pl-tiles">${tile('cherry', 'Cherries', 'Go now')}${tile('ask', 'Ask savings', 'One question away')}${tile('price', 'Home price', 'One conversation away')}${tile('savings', 'Savings', 'Only missing the money')}</div>
    <div class="pl-filter">${select('program', 'Program', [['', 'All'], ...(fha ? [['fha', `FHA loan (${fha})`]] : []), ...(bank ? [['bank', `1099 bank statements (${bank})`]] : []), ...Object.entries(progs).sort((a, b) => b[1].n - a[1].n).map(([s, p]) => [s, `${esc(p.t)} (${p.n})`])])}
      ${select('score', 'Score', [['', 'Any'], ['580', '580+'], ['600', '600+'], ['640', '640+'], ['660', '660+'], ['700', '700+']])}${select('saved', 'Savings', [['', 'Any'], ['ask', 'Not asked yet'], ...SAVED.slice(1).map(([v, x]) => [v, x.replace(/ to .*/, '') + (x.endsWith('+') ? '' : '+')])])}${select('pay', 'Pay', [['', 'W-2 or 1099'], ['w2', 'W-2'], ['1099', '1099']])}${select('income', 'Income', [['', 'Any'], ['60000', '$60,000+'], ['70000', '$70,000+'], ['90000', '$90,000+'], ['120000', '$120,000+']])}</div>
    <div class="pl-in"><b>${live.length}</b><span>Florida leads, matched to programs</span></div>
    <div class="pl-lanes">${LANES.map(l => lane(l, list)).join('')}</div>
    <div class="pl-extra">${Object.entries(EXTRA).map(([k, [a, b]]) => `<button type="button" data-lane="${k}" data-bucket="" aria-pressed="${st.pick.lane === k}"><b>${list.filter(x => x.track === k).length}</b><span>${a}<small>${b}</small></span></button>`).join('')}</div>
    <section class="pl-list" id="plList"><header><h3>${t}</h3><i>${people.length}</i><p>${sub}</p></header>${people.length ? `<div class="pl-scroll">${people.map(person).join('')}</div>` : '<p class="pl-none">Nobody here right now.</p>'}</section>`;
}
export function render() { const h = document.getElementById('programTracks'); if (h) h.innerHTML = view(); }
async function answer(id, field, value) {
  if (!value) return;
  const { data, error } = await client().rpc('program_lane_answer', { p_lead: id, p_field: field, p_value: value }), i = st.all.findIndex(x => x.id === id);
  if (error || !data) st.note[id] = 'That didn’t save. Try again.';
  else {
    const was = st.all[i]; st.all[i] = data; st.stay.add(id);
    const at = LANES.find(l => l[0] === data.track)?.[1]; st.note[id] = data.bucket === was.bucket && data.track === was.track ? 'Saved.' : data.track !== was.track && at ? `Saved. Now in ${at}, ${BUCKETS.find(q => q[0] === data.bucket)?.[1]}.` : data.bucket === 'cherry' ? 'Saved. They’re a cherry now.' : `Saved. Moved to ${BUCKETS.find(q => q[0] === data.bucket)?.[1]}.`;
  }
  render();
}
export async function load() {
  const db = client(); if (!db || st.busy) return; st.busy = true; render();
  const { data, error } = await db.rpc('program_lanes', { p_tests: st.tests });
  st.busy = false; st.error = error ? 'Your leads didn’t come through. Tap Program Tracks again.' : ''; if (!error) st.all = data || []; render();
}
if (typeof document !== 'undefined') {
  document.addEventListener('click', e => {
    if (e.target.closest('[data-view="program-tracks"]')) return void load();
    const h = e.target.closest('#programTracks'); if (!h) return;
    const o = e.target.closest('[data-open]'); if (o) { const id = o.dataset.open; st.open.has(id) ? st.open.delete(id) : st.open.add(id); return render(); }
    const b = e.target.closest('[data-lane]'); if (!b) return;
    st.pick = { lane: b.dataset.lane, bucket: b.dataset.bucket }; st.open.clear(); st.stay.clear(); st.note = {}; render(); document.getElementById('plList')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });
  document.addEventListener('change', e => {
    if (!e.target.closest('#programTracks')) return; const { f, sw, ans, id } = e.target.dataset; if (ans) return void answer(id, ans, e.target.value);
    if (f) st[f] = e.target.value; else if (sw) st[sw] = e.target.checked; else return;
    if (sw === 'tests') load(); else render();
  });
}
