// Program Tracks (2.0): every lead falls into the program with the most money open to them, then to Cherries or the other side.
// The sorting runs in Supabase (program_lanes). Same look, city list and days as the DPA Department page. Credit, Taxes and Income stay as they are.
import FLC from './florida-cities.mjs?v=1';
import { SPANS, range } from './call-journey-goals.mjs?v=3';
const db = () => (typeof supabaseClient !== 'undefined' ? supabaseClient : window.supabaseClient);
const H = (t, c, ...k) => { const e = document.createElement(t); if (c) e.className = c; k.flat().forEach(x => x != null && x !== '' && e.append(x)); return e; };
const btn = (c, ...k) => { const b = H('button', c, ...k); b.type = 'button'; return b; };
const money = n => n == null || n === '' ? '' : '$' + Math.round(Number(n)).toLocaleString('en-US');
const pct = (a, b) => b ? Math.round(a / b * 100) : 0;
// [key, menu name, first word, second word, what it takes]
export const TRACKS = [['local', 'City and county', 'CITY ', '+ COUNTY', '600+ score'], ['florida', 'Florida programs', 'FLORIDA ', 'PROGRAMS', '640+ score'], ['zero', 'Zero down', 'ZERO ', 'DOWN', 'no income limit'], ['fha', 'FHA loan', 'FHA ', 'LOAN', '580 to 599'], ['bank', '1099 loan', '1099 ', 'LOAN', '660+, statements']];
export const STOPS = [['cherry', 'Cherries', 'everything checks out, go now'], ['ask', 'Ask savings', 'one question away from a cherry'], ['savings', 'Savings', 'everything lines up, they need the money'], ['price', 'Home price', 'high for their income, talk about a lower price'],
  ['taxes', 'Taxes', 'two years of returns first'], ['job', 'Job history', 'two years of work first'], ['income', 'Income', 'under $60,000'], ['credit', 'Credit', 'under 580, raising their score'], ['info', 'Missing info', 'no home price or city on file'], ['none', 'No program yet', 'nothing open fits them today'], ['area', 'Outside Florida', 'kept for when you open those states']];
export const SAVED = [['0', '$0'], ['2500-5000', '$2,500 to $5,000'], ['5000-10000', '$5,000 to $10,000'], ['10000-15000', '$10,000 to $15,000'], ['15000-20000', '$15,000 to $20,000'], ['20000-30000', '$20,000 to $30,000'], ['30000-50000', '$30,000 to $50,000'], ['50000+', '$50,000+']];
const PAY = { w2: 'W-2', 1099: '1099', both: 'W-2 and 1099' }, rank = v => SAVED.findIndex(s => s[0] === (v === '20000+' ? '20000-30000' : v));
const AR = {
  'Fort Lauderdale area': /lauderdale|lauderhill|tamarac|sunrise|plantation|hollywood|oakland park|coconut creek|pompano|coral springs|davie|miramar|pembroke|margate|weston|deerfield|cooper city|hallandale|dania/,
  'Jacksonville area': /jacksonville|orange park|st\.? augustine|fernandina|ponte vedra/, 'Tallahassee area': /tallahassee|quincy|crawfordville/,
  'Miami area': /miami|homestead|hialeah|doral|kendall|opa.?locka|florida city|cutler/, 'Tampa area': /tampa|riverview|lakeland|brandon|st\.? pete|clearwater|plant city|wesley chapel|largo/,
  'Orlando area': /orlando|kissimmee|altamonte|deltona|deba|sanford|apopka|ocoee|winter|clermont|lake mary/,
};
const ck = s => String(s || '').toLowerCase().replace(/^debart$/, 'debary').replace(/\bsaint\b/g, 'st').replace(/[^a-z]/g, '');
const F = { loc: 'All states', cur: 'all', who: 'all', program: '', score: '', saved: '', pay: '', income: '' };
let P = [], page = 'programs', busy = false, error = '', at = null; const opened = new Set(), seen = new Set(), stay = new Map(), note = {};

const area = x => Object.keys(AR).find(q => AR[q].test(String(x.city || '').toLowerCase())) || 'Other Florida';
export const inL = (x, l) => l === 'All states' || (x.track !== 'area' && (l === 'All Florida' || (l.startsWith('c:') ? ck(x.city) === ck(l.slice(2)) : area(x) === l)));
export const inDays = (x, v, now = Date.now()) => { if (v === 'all') return true; const [a, b] = range(v, now), t = +new Date(x.came); return t >= a && t < b + (v === '1' ? 0 : 1); };
const inWho = (x, w) => w === 'open' ? !x.archived : w === 'arch' ? x.archived : w === 'test' ? x.test : true;
/** Score, program, savings, pay and income. City, days and archive are checked on their own so the city list can count without itself. */
export function keep(x, f) {
  if (f.program && !x.programs.some(p => p.slug === f.program && !p.later)) return false;
  if (f.score && (x.score || 0) < Number(f.score)) return false;
  if (f.saved && (f.saved === 'ask' ? x.saved : !(rank(x.saved) >= rank(f.saved)))) return false;
  if (f.pay && !(x.pay === f.pay || x.pay === 'both')) return false;
  return !f.income || (x.income || 0) >= Number(f.income);
}
const base = l => P.filter(x => inL(x, l) && inDays(x, F.cur) && inWho(x, F.who) && keep(x, F)), mine = a => page === 'programs' ? a : a.filter(x => x.track === page);

const WHY = { taxes: () => 'Two years of tax returns', job: () => 'Two years of work history', income: () => 'Income under $60,000', price: x => `Home price high for their income. About ${money(x.fits_price)} fits.`, ask: () => 'Savings not asked yet',
  savings: x => `Savings. They need about ${money(x.need)}${x.gap ? ` and are around ${money(x.gap)} short` : ''}.`, credit: () => 'Credit under 580', none: () => 'No open program fits them today', info: x => !x.price ? 'No home price on file' : 'City or ZIP not on file', area: () => 'Outside Florida' };
/** One plain next step per person. */
export function move(x) {
  const b = x.bucket;
  if (b === 'cherry') return (x.app === 'submitted' ? 'Application is in. Review it' : x.app === 'started' ? 'Get them to finish the application' : 'Call now, get the application in') + (x.gap > 0 ? `. About ${money(x.gap)} short on savings` : '');
  if (b === 'ask') return `Ask savings. Needs ${money(x.need)}`;
  if (b === 'price') return `Talk about homes around ${money(x.fits_price)}`;
  if (b === 'savings') return `Needs about ${money(x.need)}. It may be a gift`;
  if (b === 'taxes') return x.score >= 660 && !x.pay ? 'Ask if they’re 1099. Bank statements could work' : 'Help them file';
  return { job: 'Build two years of work', income: 'See what else counts as income', info: 'Ask for the home price and city', credit: 'Raise the score to 580 for FHA, 600 for programs', none: 'Watch for new programs', area: 'Nothing to do today' }[b];
}

// The bar everyone knows: state, city with counts, and days.
function select(label, opts, now, set) {
  const s = H('select'); s.setAttribute('aria-label', label);
  opts.forEach(o => { const list = o.group ? H('optgroup') : s; if (o.group) { list.label = o.group; s.append(list); } (o.items || [o]).forEach(([v, t]) => { const e = H('option', '', t); e.value = v; e.selected = v === now; list.append(e); }); });
  s.onchange = () => set(s.value); return s;
}
function bar(a, b) {
  const all = F.loc === 'All states', c = l => mine(base(l)).length, with_ = FLC.map(n => [n, c('c:' + n)]).filter(q => q[1]).sort((x, y) => y[1] - x[1]), have = new Set(with_.map(q => q[0]));
  const go = (k, v) => { F[k] = v; draw(); };
  return H('div', 'bar', H('h2', 'cv-wm', a, H('span', '', b)), H('span', 'dt', new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })),
    select('State', [['All Florida', `Florida (${c('All Florida')})`], ['All states', `All states (${c('All states')})`]], all ? 'All states' : 'All Florida', v => go('loc', v)),
    all ? null : select('City', [['All Florida', `All cities (${c('All Florida')})`], { group: 'Cities with leads', items: with_.map(([n, q]) => ['c:' + n, `${n} (${q})`]) }, { group: 'Areas', items: [...Object.keys(AR), 'Other Florida'].map(n => [n, `${n} (${c(n)})`]) }, { group: 'All other Florida cities', items: FLC.filter(n => !have.has(n)).map(n => ['c:' + n, n]) }], F.loc, v => go('loc', v)),
    select('Time', [['all', 'All time'], ...SPANS], F.cur, v => go('cur', v)));
}
function filters(rows) {
  const n = {}; rows.forEach(x => x.programs.forEach(p => { if (!p.later) (n[p.slug] ||= [p.name, 0])[1]++; })); const go = k => v => { F[k] = v; draw(); };
  if (F.program && !n[F.program]) n[F.program] = [P.flatMap(x => x.programs).find(p => p.slug === F.program)?.name || 'Program', 0];
  return H('div', 'bar pt-f', select('Who', [['all', 'Everyone'], ['open', 'Open only'], ['arch', 'Archive only'], ['test', 'Test clients']], F.who, v => { const t = F.who === 'test' || v === 'test'; F.who = v; t ? load() : draw(); }),
    select('Program', [['', 'Program'], ...Object.entries(n).sort((p, q) => q[1][1] - p[1][1]).map(([s, [t, q]]) => [s, `${t} (${q})`])], F.program, go('program')),
    select('Score', [['', 'Score'], ...[580, 600, 640, 660, 700].map(q => [String(q), q + '+'])], F.score, go('score')),
    select('Savings', [['', 'Savings'], ['ask', 'Savings not asked'], ...SAVED.slice(1).map(([v, t]) => [v, t.replace(/ to .*/, '').replace('+', '') + '+ saved'])], F.saved, go('saved')),
    select('Pay', [['', 'Pay'], ['w2', 'W-2'], ['1099', '1099']], F.pay, go('pay')), select('Income', [['', 'Income'], ...[60000, 70000, 90000, 120000].map(q => [String(q), money(q) + '+'])], F.income, go('income')));
}

// The honeycomb: the same chips, wires and running light as Where they went.
let fill = 0;
const hex = (x, y, q) => Array.from({ length: 6 }, (_, i) => (x + q * Math.sin(i * Math.PI / 3)).toFixed(1) + ',' + (y - q * Math.cos(i * Math.PI / 3)).toFixed(1)).join(' ');
const down = (x, kx, ky, m) => { const e = kx > x ? 12 : -12; return kx === x ? 'V' + ky : 'V' + (m - 12) + 'L' + (x + e) + ' ' + m + 'H' + (kx - e) + 'L' + kx + ' ' + (m + 12) + 'V' + ky; };
function comb(nodes, wires, trails, box, cls) {
  const id = 'ptNavy' + (++fill), w = wires.map(([d, on]) => `<path class="gl" d="${d}"/><path class="w${on ? '' : ' no'}" d="${d}"/>`).join('');
  const lights = trails.map((d, i) => { const sec = 5.2, t = `dur="${sec}s" begin="-${((i * 1.3) % sec).toFixed(2)}s" repeatCount="indefinite"`, m = `<animateMotion path="${d}" ${t}/>`;
    return `<path class="tail" pathLength="100" stroke-dasharray="7 100" stroke-dashoffset="7" d="${d}"><animate attributeName="stroke-dashoffset" from="7" to="-93" ${t}/></path><circle class="halo" r="9">${m}</circle><circle class="run" r="4.5">${m}</circle>`; }).join('');
  const chips = nodes.map(({ x, y, r, n, t, s, go, red, side }) => { const small = r < 27, g = r + (small ? 5 : 9), k = r + (small ? 9 : 13), lines = String(t).split('|'), low = y + r + (small ? 26 : 36), wide = Math.max(...lines.map(q => q.length), (s || '').length * .85) * 8.2 + 10;
    return `<g class="nd${n ? '' : ' z'}${red ? ' red' : ''}"${go ? ` data-go="${go}" tabindex="0" role="button" aria-label="${lines.join(' ')}, ${n}"` : ''}><polygon class="pad" points="${hex(x, y, r + (small ? 8 : 15))}"/><polygon class="edge" points="${hex(x, y, g)}"/><polygon class="core" points="${hex(x, y, r + 3)}"/><path class="brk" d="${[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => `M${x + i * k} ${y + j * (k - 9)}V${y + j * k}H${x + i * (k - 9)}`).join('')}"/><text class="q" x="${x}" y="${(y + r * .28).toFixed(1)}" font-size="${(r * .82).toFixed(1)}">${n}</text>`
      + (side ? `<text class="a" x="${x + r + 24}" y="${y + (s ? -1 : 5)}">${lines.join(' ')}</text>${s ? `<text class="b" x="${x + r + 24}" y="${y + 17}">${s}</text>` : ''}`
        : `<rect class="lb" x="${x - wide / 2}" y="${low - 15}" width="${wide}" height="${lines.length * 17 + (s ? 17 : 0) + 4}" rx="8"/>${lines.map((q, i) => `<text class="a m" x="${x}" y="${low + i * 17}">${q}</text>`).join('')}${s ? `<text class="b m" x="${x}" y="${low + lines.length * 17}">${s}</text>` : ''}`) + '</g>'; }).join('');
  return `<svg class="${cls}" viewBox="0 0 ${box.join(' ')}" style="--navy:url(#${id}) #021124" role="group" aria-label="Where did the leads go"><defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#17407A"/><stop offset=".55" stop-color="#021124"/></linearGradient></defs>${w}${lights}${chips}</svg>`;
}
const OTHER = [['ask', 'Ask|savings'], ['savings', 'Savings'], ['price', 'Home|price'], ['taxes', 'Taxes'], ['job', 'Job|history'], ['income', 'Income'], ['credit', 'Credit'], ['info', 'Missing|info']];
const count = (a, b) => a.filter(x => b === 'info' ? ['info', 'none'].includes(x.bucket) : x.bucket === b).length;
// Cherries are DPA ready and move down the lender track. Everyone else gets ready in PREPHUB.
const lender = c => ({ ap: c.filter(x => x.app).length, sb: c.filter(x => x.app === 'submitted').length, ok: c.filter(x => x.approved).length });
function overview(a) {
  const ch = a.filter(x => x.bucket === 'cherry'), L = lender(ch), of = k => a.filter(x => x.track === k), other = a.filter(x => x.bucket !== 'cherry' && x.track !== 'area');
  const wide = () => {
    const N = [], W = [], T = [], top = [470, 62], hub = [560, 612], dpa = [150, 612], xs = [72, 206, 340, 474, 608, 742, 868];
    N.push({ x: top[0], y: top[1], r: 42, n: a.length, t: 'Leads came in', s: F.cur === 'all' ? 'all time' : SPANS.find(q => q[0] === F.cur)[1].toLowerCase(), side: 1 });
    [...TRACKS.map(([k, t, , , s]) => [k, t.replace(' and ', ' +|').replace(' programs', '|programs'), s]), ['credit', 'Under 580', 'credit first'], ['area', 'Outside|Florida', '']].forEach(([k, t, s], i) => {
      const x = xs[i], m = of(k), y = 208, p = down(top[0], x, y, 138), first = `M${top[0]} ${top[1]}`; W.push([first + p, m.length]);
      N.push({ x, y, r: 31, n: m.length, t, s, go: ['credit', 'area'].includes(k) ? 'list:' + k : 'page:' + k });
      if (k === 'area') return;
      if (k === 'credit') { const d = down(x, hub[0], hub[1], 530); W.push([`M${x} ${y}${d}`, m.length]); if (m.length) T.push(first + p + d); return; }
      const c = m.filter(q => q.bucket === 'cherry').length, o = m.length - c, z = down(x - 34, dpa[0], dpa[1], 500), l = down(x, x - 34, 408, 344), r = down(x, x + 34, 408, 344), h = down(x + 34, hub[0], hub[1], 530);
      W.push([`M${x} ${y}${l}`, c], [`M${x} ${y}${r}`, o], [`M${x + 34} 408${h}`, o], [`M${x - 34} 408${z}`, c]);
      N.push({ x: x - 34, y: 408, r: 22, n: c, t: 'Cherry', red: 1, go: `cherry:${k}` }, { x: x + 34, y: 408, r: 22, n: o, t: 'Not yet', go: 'page:' + k });
      if (c) T.push(first + p + l + z); if (o) T.push(first + p + r + h);
    });
    OTHER.forEach(([k, t], i) => { const x = 335 + (i % 4) * 150, y = i < 4 ? 752 : 888, n = count(other, k), from = i < 4 ? hub[1] : 806, d = down(hub[0], x, y, y - 70); W.push([`M${hub[0]} ${from}${d}`, n]); N.push({ x, y, r: 28, n, t: t.replace('|', ' '), go: 'list:' + k }); if (n) T.push(`M${hub[0]} ${hub[1]}` + (i < 4 ? '' : 'V806') + d); });
    W.push([`M${dpa[0]} ${dpa[1]}V752`, L.ap], [`M${dpa[0]} 752V888`, L.sb]); if (L.sb || L.ap) T.push(`M${dpa[0]} ${dpa[1]}V${L.sb ? 888 : 752}`);
    N.push({ x: dpa[0], y: dpa[1], r: 37, n: ch.length, t: 'DPA ready', s: 'the cherries', red: 1, side: 1, go: 'list:cherry' }, { x: dpa[0], y: 752, r: 28, n: L.ap, t: 'Application', s: 'started', side: 1 }, { x: dpa[0], y: 888, r: 28, n: L.sb, t: 'Lender track', s: L.ok ? L.ok + ' approved' : 'submitted', side: 1 }, { x: hub[0], y: hub[1], r: 37, n: other.length, t: 'PREPHUB', s: 'getting them ready', side: 1, go: 'nav:prephub' });
    return comb(N, W, T, [940, 962], 'fun-w');
  };
  const tall = () => {
    const N = [], W = [], T = [], hub = [236, 1010]; N.push({ x: 180, y: 50, r: 34, n: a.length, t: 'Leads came in', side: 1 });
    [...TRACKS.map(q => [q[0], q[1], q[4]]), ['credit', 'Under 580', 'credit first'], ['area', 'Outside Florida', '']].forEach(([k, t, s], i) => {
      const y = 168 + i * 116, m = of(k), p = `V100L168 112H26L14 124V${y - 12}L26 ${y}H70`; W.push(['M180 50' + p, m.length]); N.push({ x: 70, y, r: 25, n: m.length, t, s, go: ['credit', 'area'].includes(k) ? 'list:' + k : 'page:' + k });
      if (k === 'area') return; const h = `H334L346 ${y + 12}V${hub[1] - 72}L334 ${hub[1] - 60}H248L236 ${hub[1] - 48}V${hub[1]}`;
      if (k === 'credit') { W.push([`M70 ${y}${h}`, m.length]); if (m.length) T.push('M180 50' + p + h); return; }
      const c = m.filter(q => q.bucket === 'cherry').length, o = m.length - c, over = `V${y - 42}L82 ${y - 54}H278L290 ${y - 42}V${y}`;
      W.push([`M70 ${y}H190`, c], [`M70 ${y}${over}`, o], [`M290 ${y}${h}`, o], [`M190 ${y}H226L238 ${y + 12}V914L226 926H70L58 938V1010`, c]); N.push({ x: 190, y, r: 22, n: c, t: 'Cherry', red: 1, go: 'cherry:' + k }, { x: 290, y, r: 22, n: o, t: 'Not yet', go: 'page:' + k }); if (o) T.push('M180 50' + p + over + h);
    });
    OTHER.forEach(([k, t], i) => { const x = [164, 238, 312][i % 3], y = 1138 + Math.floor(i / 3) * 122, n = count(other, k); W.push([`M236 ${i < 3 ? hub[1] : y - 74}${down(236, x, y, y - 62)}`, n]); N.push({ x, y, r: 23, n, t, go: 'list:' + k }); });
    W.push(['M58 1010V1138', L.ap], ['M58 1138V1260', L.sb]);
    N.push({ x: 58, y: 1010, r: 30, n: ch.length, t: 'DPA ready', red: 1, go: 'list:cherry' }, { x: 58, y: 1138, r: 23, n: L.ap, t: 'Application' }, { x: 58, y: 1260, r: 23, n: L.sb, t: 'Lender track' }, { x: hub[0], y: hub[1], r: 30, n: other.length, t: 'PREPHUB', side: 1, go: 'nav:prephub' });
    return comb(N, W, T, [360, 1450], 'fun-p');
  };
  return wide() + tall();
}
function single(a, k) {
  const t = TRACKS.find(q => q[0] === k), ch = a.filter(x => x.bucket === 'cherry'), o = a.length - ch.length, { ap, sb, ok } = lender(ch), rows = OTHER.filter(q => q[0] !== 'credit');
  const make = (top, c, r, y2, xs, y3, box, cls, R) => {
    const N = [{ x: top[0], y: top[1], r: R[0], n: a.length, t: t[1], s: t[4], side: 1 }], first = `M${top[0]} ${top[1]}`, l = down(top[0], c, y2, y2 - 74), q = down(top[0], r, y2, y2 - 74), W = [[first + l, ch.length], [first + q, o], [`M${c} ${y2}V${y2 + 262}`, ap]], T = [];
    if (ch.length) T.push(first + l + (ap ? 'V' + (y2 + (sb ? 262 : 134)) : '')); if (o) T.push(first + q);
    rows.forEach(([b, name], i) => { const n = count(a, b), x = xs[i % xs.length], y = y3 + Math.floor(i / xs.length) * 124, d = down(r, x, y, y - 68); W.push([`M${r} ${i < xs.length ? y2 : y - 80}${d}`, n]); N.push({ x, y, r: R[2], n, t: name, go: 'list:' + b }); if (n && i < xs.length) T.push(`M${r} ${y2}${d}`); });
    N.push({ x: c, y: y2, r: R[1], n: ch.length, t: 'DPA ready', s: 'the cherries', red: 1, side: 1, go: 'list:cherry' }, { x: c, y: y2 + 134, r: R[2], n: ap, t: 'Application', s: 'started', side: 1 }, { x: c, y: y2 + 262, r: R[2], n: sb, t: 'Lender track', s: ok ? ok + ' approved' : 'submitted', side: 1 }, { x: r, y: y2, r: R[1], n: o, t: 'PREPHUB', s: 'getting them ready', side: 1, go: 'nav:prephub' });
    return comb(N, W, T, box, cls);
  };
  return make([470, 62], 150, 640, 214, [360, 454, 548, 642, 736, 830, 906].map((x, i) => 356 + i * 90), 372, [940, 540], 'fun-w', [42, 39, 27]) + tallOne(a, t, ch, o, ap, sb, rows);
}
function tallOne(a, t, ch, o, ap, sb, rows) {
  const N = [{ x: 180, y: 50, r: 34, n: a.length, t: t[1], side: 1 }], W = [['M180 50' + down(180, 60, 178, 112), ch.length], ['M180 50' + down(180, 212, 178, 112), o], ['M60 178V430', ap]], T = o ? ['M180 50' + down(180, 212, 178, 112)] : [];
  N.push({ x: 60, y: 178, r: 30, n: ch.length, t: 'DPA ready', red: 1, go: 'list:cherry' }, { x: 60, y: 310, r: 24, n: ap, t: 'Application' }, { x: 60, y: 430, r: 24, n: sb, t: 'Lender track' });
  rows.forEach(([b, name], i) => { const x = [168, 256, 324][i % 3] - (i % 3 === 2 ? 0 : 4), y = 310 + Math.floor(i / 3) * 122, n = count(a, b); W.push([`M212 ${i < 3 ? 178 : y - 76}${down(212, x, y, y - 64)}`, n]); N.push({ x, y, r: 23, n, t: name, go: 'list:' + b }); });
  N.push({ x: 212, y: 178, r: 30, n: o, t: 'PREPHUB', side: 1, go: 'nav:prephub' }); return comb(N, W, T, [360, 640], 'fun-p');
}

// People, in the same rows as every other page.
const PRICES = Array.from({ length: 23 }, (_, i) => 150000 + i * 25000);
function answers(x) {
  const pick = (k, label, now, opts) => { const s = select(label, [...(now ? [] : [['', 'Pick one']]), ...opts.map(([v, t]) => [String(v), t])], String(now || ''), v => answer(x.id, k, v)); return H('label', '', H('span', '', label), s); }, price = Number(x.price) || 0;
  return H('div', 'pt-ans', pick('saved', 'Savings', x.saved, SAVED), pick('price', 'Home price', price, (price && !PRICES.includes(price) ? [...PRICES, price].sort((a, b) => a - b) : PRICES).map(p => [p, money(p)])), pick('pay', 'Pay', x.pay, Object.entries(PAY)), pick('household', 'Household', x.household, [1, 2, 3, 4, 5, 6, 7, 8].map(n => [n, n === 1 ? '1 person' : n + ' people'])));
}
function detail(x) {
  const fit = x.programs.filter(p => !p.later), later = x.programs.filter(p => p.later), li = (t, s, b) => H('li', '', H('span', '', t, H('small', '', s)), H('b', '', b)), day = d => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  return H('div', 'pt-d', H('div', '', H('h4', '', x.blocks.length ? 'In the way' : 'Nothing in the way'), x.blocks.length ? H('ul', 'pt-why', x.blocks.map(b => H('li', '', WHY[b](x)))) : H('p', '', 'Score, income, work, taxes and savings all check out.'), H('h4', '', 'What they told you'), answers(x)),
    H('div', '', H('h4', '', 'Programs'), x.only_open ? H('p', '', 'Their income is over the other limits. This one has no income limit.') : null, x.track === 'fha' ? H('p', '', `FHA takes 580 and up. On a ${money(x.price)} home, plan for ${money(x.need)} with the appraisal and inspection.`) : null, x.bank ? H('p', '', `Loan using 12 months of bank statements. Plan for ${money(x.need)}, plus closing costs.`) : null,
      fit.length ? H('ul', 'pt-prog', fit.map(p => li(p.name, p.agency + (p.where === 'city' ? '. The home must be inside city limits.' : ''), p.amount ? 'Up to ' + money(p.amount) : 'Ask'))) : null, later.length ? [H('h4', '', 'Out of money right now'), H('ul', 'pt-prog off', later.map(p => li(p.name, p.opens_on ? 'Expected ' + day(p.opens_on) : 'No date yet', p.amount ? money(p.amount) : '')))] : null, fit.length ? H('p', 'note', 'Confirm funds before you quote.') : null));
}
function row(x) {
  const ph = String(x.phone || '').replace(/\D/g, '').slice(-10), a = H('a', '', ph.length === 10 ? `(${ph.slice(0, 3)}) ${ph.slice(3, 6)}-${ph.slice(6)}` : 'No phone'), top = x.programs.filter(p => !p.later).reduce((m, p) => Math.max(m, p.amount || 0), 0), n = x.programs.filter(p => !p.later).length; if (ph.length === 10) a.href = 'tel:+1' + ph;
  const who = btn('pt-n', H('strong', '', `${x.first || ''} ${x.last || ''}`.trim() || 'No name'), H('em', '', `${x.city || 'No city'} · ${new Date(x.came).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}${x.archived ? ' · archive' : ''}`)), on = seen.has(x.id); who.setAttribute('aria-expanded', on);
  who.onclick = () => { on ? seen.delete(x.id) : seen.add(x.id); draw(); };
  return H('div', 'pt-p' + (on ? ' open' : ''), H('div', 'pr', who, H('div', '', a), H('div', '', H('strong', '', x.score || '—'), H('em', '', money(x.income) || 'No income')), H('div', '', H('strong', '', money(x.price) || 'No price'), H('em', '', x.saved ? SAVED[rank(x.saved)]?.[1] + ' saved' : 'savings not asked')),
    H('div', '', H('strong', '', x.track === 'fha' ? money(x.price * .035) : x.bank ? '10% down' : top ? money(top) : '—'), H('em', '', x.track === 'fha' ? '3.5% down' : x.bank ? 'bank statements' : n ? n + (n === 1 ? ' program' : ' programs') : 'none yet')), H('div', 'nx' + (['cherry', 'ask'].includes(x.bucket) ? ' red' : ''), note[x.id] ? H('strong', 'pt-moved', note[x.id]) : null, move(x))), on ? detail(x) : null);
}
function group(b, title, sub, rows, total) {
  const id = page + b, on = opened.has(id), r = H('div', 'rg'); r.innerHTML = '<svg width="68" height="68"><circle cx="34" cy="34" r="30"/><circle class="z" cx="34" cy="34" r="30" stroke-dasharray="188.5" stroke-dashoffset="' + 188.5 * (1 - rows.length / (total || 1)) + '"' + (rows.length ? '' : ' style="stroke:transparent"') + '/></svg>'; r.append(H('b', '', rows.length));
  const head = btn('', r, H('div', '', H('h3', '', title), H('p', '', `${rows.length} ${rows.length === 1 ? 'person' : 'people'} · ${sub}`)), H('div', 'r', ''), H('span', 'ch', '⌄')), g = H('div', 'card gp' + (on ? ' open' : '')); g.dataset.g = b; head.setAttribute('aria-expanded', on); head.onclick = () => { opened[on ? 'delete' : 'add'](id); draw(); };
  g.append(head, H('div', 'bd', H('div', 'pr hd', ['Person', 'Tap to call', 'Score + income', 'Home price', 'Money open', 'Next step'].map(q => H('span', '', q))), rows.length ? rows.map(row) : H('p', 'note', 'Nobody here in this window.'))); return g;
}
function go(where) {
  const [k, v] = where.split(':'); if (k === 'nav') return document.querySelector(`.nav-btn[data-view="${v}"]`)?.click(); if (k === 'page') return show(v); if (k === 'cherry') show(v); opened.add(page + (k === 'cherry' ? 'cherry' : v)); draw();
  document.querySelector(`#programTracks [data-g="${k === 'cherry' ? 'cherry' : v}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
const stat = (l, v) => H('div', '', H('b', '', v), H('small', '', l));
export function draw() {
  const root = document.getElementById('programTracks'); if (!root) return; root.className = 'mbx';
  if (error || !P.length) return root.replaceChildren(H('p', 'note', error || (busy ? 'Sorting your leads…' : 'No leads yet.')));
  const t = TRACKS.find(q => q[0] === page), a = mine(base(F.loc)), n = b => a.filter(x => x.bucket === b).length, wide = H('div', 'fun-s'); wide.innerHTML = t ? single(a, page) : overview(a);
  wide.querySelectorAll('[data-go]').forEach(g => { g.onclick = () => go(g.dataset.go); g.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(g.dataset.go); } }; });
  const was = root.querySelector('.fun-s'), same = was && was.dataset.k === JSON.stringify([page, F, a.map(x => x.track + x.bucket + x.app + x.approved)]); wide.dataset.k = JSON.stringify([page, F, a.map(x => x.track + x.bucket + x.app + x.approved)]);
  const list = STOPS.filter(([b]) => (t ? !['credit', 'area'].includes(b) : true) && (n(b) || !['none', 'info', 'area'].includes(b)));
  root.replaceChildren(H('div', 'card cv-hero', bar(t ? t[2] : 'PROGRAM ', t ? t[3] : 'TRACKS'), filters(P.filter(x => inL(x, F.loc) && inDays(x, F.cur) && inWho(x, F.who) && (!t || x.track === page))), H('p', 'note', `Showing ${a.length} of ${P.length} people${at ? ' · as of ' + at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : ''}`),
    H('div', 'cv-strip', stat('Cherries', n('cherry')), stat('Ask savings', n('ask')), stat('Need money', n('savings')), stat('Lower price', n('price')), stat('Archived', a.filter(x => x.archived).length))),
    H('div', 'card fun', H('h3', '', 'Where did the leads go'), same ? was : wide), ...list.map(([b, title, sub]) => group(b, title, sub, a.filter(x => (stay.get(x.id) || x.bucket) === b), a.length)));
}
const NAMES = { programs: ['Program Tracks', 'Every lead, in the program they belong to.'] };
export function show(p) {
  page = p; opened.clear(); seen.clear(); stay.clear(); Object.keys(note).forEach(k => delete note[k]);
  const t = TRACKS.find(q => q[0] === p), v = document.getElementById('view-program-tracks'); document.querySelectorAll('.view.active,.nav-btn.active').forEach(e => e.classList.remove('active'));
  v?.classList.add('active'); document.querySelector(`[data-pt="${p}"]`)?.classList.add('active'); const [a, b] = t ? [t[1], 'Who fits, who’s a cherry, and what’s in the way.'] : NAMES.programs; const h = document.getElementById('topTitle'), s = document.getElementById('topSub'); if (h) h.textContent = a; if (s) s.textContent = b;
  window.scrollTo(0, 0); draw(); if (!P.length) load();
}
async function answer(id, field, value) {
  if (!value) return; const { data, error: bad } = await db().rpc('program_lane_answer', { p_lead: id, p_field: field, p_value: value }), i = P.findIndex(x => x.id === id);
  if (bad || !data) note[id] = 'That didn’t save. Try again.';
  else { const was = P[i], name = STOPS.find(q => q[0] === data.bucket)?.[1]; stay.set(id, stay.get(id) || was.bucket); P[i] = data; note[id] = data.bucket === was.bucket ? 'Saved.' : data.bucket === 'cherry' ? 'Saved. They’re a cherry now.' : `Saved. Moved to ${name}.`; }
  draw();
}
export async function load() {
  if (!db() || busy) return; busy = true; draw(); const r = await db().rpc('program_lanes', { p_tests: F.who === 'test' }); busy = false;
  error = r.error ? 'Your leads didn’t come through. Tap Program Tracks again.' : ''; if (!r.error) { P = r.data || []; at = new Date(); } draw();
}
/** Adds the page and its menu: Program Tracks, with one dashboard per program under it. */
export function mount() {
  if (document.getElementById('view-program-tracks')) return;
  const v = H('section', 'view mbv', H('div', 'mbx')); v.id = 'view-program-tracks'; v.firstChild.id = 'programTracks'; document.querySelector('.content').append(v);
  const item = (p, label) => { const b = btn('nav-btn', label); b.dataset.pt = p; b.onclick = () => show(p); return b; }, subs = H('div', '', TRACKS.map(q => item(q[0], q[1]))); subs.id = 'mbTracks';
  document.querySelector('.nav-btn[data-view="crm"]').after(item('programs', 'Program Tracks'), subs);
}
