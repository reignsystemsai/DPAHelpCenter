// Program Tracks (2.0): every lead falls into the program with the most money open to them, then to Ready or the other side.
// The sorting runs in Supabase (program_lanes). Same look, city list and days as the DPA Department page. Credit, Taxes and Income stay as they are.
import FLC from './florida-cities.mjs?v=1';
import { SPANS, range } from './call-journey-goals.mjs?v=4';
const db = () => (typeof supabaseClient !== 'undefined' ? supabaseClient : window.supabaseClient);
const H = (t, c, ...k) => { const e = document.createElement(t); if (c) e.className = c; k.flat().forEach(x => x != null && x !== '' && e.append(x)); return e; };
const btn = (c, ...k) => { const b = H('button', c, ...k); b.type = 'button'; return b; };
const money = n => n == null || n === '' ? '' : '$' + Math.round(Number(n)).toLocaleString('en-US');
const pct = (a, b) => b ? Math.round(a / b * 100) : 0;
// [key, menu name, first word, second word, what it takes]
export const TRACKS = [['local', 'City and county', 'CITY ', '+ COUNTY', '600+ score'], ['florida', 'Florida programs', 'FLORIDA ', 'PROGRAMS', '640+ score'], ['zero', 'Zero down', 'ZERO ', 'DOWN', 'no income limit'], ['fha', 'FHA loan', 'FHA ', 'LOAN', '580 to 599'], ['bank', '1099 loan', '1099 ', 'LOAN', '660+, statements']];
export const STOPS = [['cherry', 'Ready', 'money saved and every mark met, go now'], ['ask', 'Ask savings', 'nobody has asked yet'], ['savings', 'Savings', 'everything lines up, they need the money'], ['price', 'Home price', 'high for their income, talk about a lower price'],
  ['credit', 'Credit', 'the score is only the start, the report still needs a look'], ['taxes', 'Taxes', 'two years of returns first'], ['job', 'Job history', 'two years of work first'], ['income', 'Income', 'under $70,000'], ['info', 'Missing info', 'no home price or city on file'], ['confirm', 'Confirm the money', 'they fit, call the program to see if the money is there'], ['none', 'No program yet', 'nothing open fits them today'], ['score', 'Score not sure', 'ask their score, then they drop into a program']];
export const SAVED = [['0', '$0'], ['1-2500', 'Under $2,500'], ['2500-5000', '$2,500 to $5,000'], ['5000-10000', '$5,000 to $10,000'], ['10000-15000', '$10,000 to $15,000'], ['15000-20000', '$15,000 to $20,000'], ['20000-30000', '$20,000 to $30,000'], ['30000-50000', '$30,000 to $50,000'], ['50000+', '$50,000+']];
const PAY = { w2: 'W-2', 1099: '1099', both: 'W-2 and 1099' }, rank = v => SAVED.findIndex(s => s[0] === (v === '20000+' ? '20000-30000' : v));
const AR = {
  'Fort Lauderdale area': /lauderdale|lauderhill|tamarac|sunrise|plantation|hollywood|oakland park|coconut creek|pompano|coral springs|davie|miramar|pembroke|margate|weston|deerfield|cooper city|hallandale|dania/,
  'Jacksonville area': /jacksonville|orange park|st\.? augustine|fernandina|ponte vedra/, 'Tallahassee area': /tallahassee|quincy|crawfordville/,
  'Miami area': /miami|homestead|hialeah|doral|kendall|opa.?locka|florida city|cutler/, 'Tampa area': /tampa|riverview|lakeland|brandon|st\.? pete|clearwater|plant city|wesley chapel|largo/,
  'Orlando area': /orlando|kissimmee|altamonte|deltona|deba|sanford|apopka|ocoee|winter|clermont|lake mary/,
};
// The rest of the state goes by ZIP, so a lead from any city lands in a named area.
const ZIPS = { 'Palm Beach area': /^334/, 'Daytona Beach area': /^321/, 'Space Coast area': /^329/, 'Treasure Coast area': /^349/, 'Southwest Florida area': /^(339|341)/, 'Sarasota area': /^342/, 'Gainesville and Ocala area': /^(326|344)/, 'Panhandle area': /^32[45]/,
  'Fort Lauderdale area': /^(333|3300[49]|33019|3302[0-9]|330[6-9])/, 'Miami area': /^33(0(1[0-8]|3|5[4-6])|1|2)/, 'Tampa area': /^(33[5-8]|346)/, 'Orlando area': /^(327|328|347)/, 'Jacksonville area': /^32[02]/, 'Tallahassee area': /^323/ };
const AREAS = [...new Set([...Object.keys(AR), ...Object.keys(ZIPS)])];
const ck = s => String(s || '').toLowerCase().trim().replace(/[\s,]+(florida|fl)\.?$/, '').replace(/^debart$/, 'debary').replace(/^pompano$/, 'pompano beach').replace(/\bsaint\b/g, 'st').replace(/[^a-z]/g, '');
const F = { loc: 'All Florida', cur: 'all', who: 'all', program: '', score: '', saved: '', pay: '', income: '' };
let P = [], page = 'programs', busy = false, error = '', at = null; const opened = new Set(), seen = new Set(), stay = new Map(), note = {};

const area = x => Object.keys(AR).find(q => AR[q].test(String(x.city || '').toLowerCase())) || Object.keys(ZIPS).find(q => ZIPS[q].test(String(x.zip || ''))) || 'Other Florida';
export const inL = (x, l) => l === 'All Florida' || (l.startsWith('c:') ? ck(x.city) === ck(l.slice(2)) : area(x) === l);
export const inDays = (x, v, now = Date.now()) => { if (v === 'all') return true; const [a, b] = range(v, now), t = +new Date(x.came); return t >= a && t < b + (v === '1' ? 0 : 1); };
/** Test clients only ever show under Test clients. They never count with real people. */
export const inWho = (x, w) => w === 'test' ? !!x.test : !x.test && (w === 'open' ? !x.archived : w === 'arch' ? !!x.archived : true);
/** Looking at one program: Ready is ready for that program, by its own marks. Anything else shows what that program still needs. */
export function forProgram(x, slug) {
  const p = x.programs.find(q => q.slug === slug); if (!p?.miss) return x;
  const b = p.miss.filter(k => k !== 'over'); return p.miss.includes('over') ? { ...x, bucket: 'none', blocks: ['none'] } : { ...x, bucket: b[0] || 'cherry', blocks: b, need: p.need ?? x.need };
}
/** Ready means money saved, on top of every other mark. A 100% lead nobody has asked about savings goes to the top of Ask savings. */
export function settle(x) {
  const b = x.blocks || []; if (x.track === 'unsure' || !b.length || !(x.ready >= 100)) return x;
  if (b.every(k => k === 'price') && x.saved) return { ...x, bucket: 'cherry', blocks: [], open: b };
  return b.every(k => k === 'ask' || k === 'price') && b.includes('ask') ? { ...x, bucket: 'ask', blocks: ['ask', ...b.filter(k => k !== 'ask')] } : x;
}
/** Score, program, savings, pay and income. City, days and archive are checked on their own so the city list can count without itself. */
export function keep(x, f) {
  if (f.program && !x.programs.some(p => p.slug === f.program && !p.later)) return false;
  if (f.score && (x.score || 0) < Number(f.score)) return false;
  if (f.saved && (f.saved === 'ask' ? x.saved : !(rank(x.saved) >= rank(f.saved)))) return false;
  if (f.pay && !(x.pay === f.pay || x.pay === 'both')) return false;
  return !f.income || (x.income || 0) >= Number(f.income);
}
const base = l => P.filter(x => (x.track !== 'credit' || stay.has(x.id)) && inL(x, l) && inDays(x, F.cur) && inWho(x, F.who) && keep(x, F)).map(x => F.program ? forProgram(x, F.program) : x), mine = a => page === 'programs' ? a : a.filter(x => x.track === page);

const WHY = { score: () => 'They’re not sure of their score', taxes: () => 'Two years of tax returns', job: () => 'Two years of work history', income: () => 'Income under $70,000', price: x => `Home price high for their income. About ${money(x.fits_price)} fits.`, ask: () => 'Savings not asked yet',
  savings: x => `Savings. They need about ${money(x.need)}${x.gap ? ` and are around ${money(x.gap)} short` : ''}.`, none: () => 'No open program fits them today', confirm: () => 'They fit. Nobody has confirmed the money yet', info: x => !x.price ? 'No home price on file' : 'City or ZIP not on file' };
/** Same name and same phone is one person, even with two emails. An open record wins over an archived one, then the newest. */
export function once(a) {
  const best = new Map(), key = x => { const p = String(x.phone || '').replace(/\D/g, '').slice(-10), n = `${x.first || ''} ${x.last || ''}`.toLowerCase().replace(/[^a-z]/g, ''); return p.length === 10 && n ? n + p : x.id; };
  a.forEach(x => { const k = key(x), o = best.get(k); if (!o || (!!o.archived !== !!x.archived ? o.archived : new Date(x.came) > new Date(o.came))) best.set(k, x); });
  const keep = new Set(best.values()); return a.filter(x => keep.has(x));
}
/** One plain next step per person. */
export function move(x) {
  const b = x.bucket;
  if (b === 'cherry') return (x.app === 'submitted' ? (x.credit_ok ? 'Application is in and credit is OK’d. Pull their credit' : 'Application is in. Get credit permission in writing') : x.app === 'started' ? 'Get them to finish the application' : 'Call now, get the application in') + (x.gap > 0 ? `. About ${money(x.gap)} short on savings` : '') + (x.open?.includes('price') ? `. Homes around ${money(x.fits_price)} fit` : '');
  if (b === 'score') return 'Ask their credit score';
  if (b === 'ask') return `Ask savings. Needs ${money(x.need)}`;
  if (b === 'price') return `Talk about homes around ${money(x.fits_price)}`;
  if (b === 'savings') return `Needs about ${money(x.need)}. It may be a gift`;
  if (b === 'taxes') return x.score >= 660 && !x.pay && x.work_ok ? 'Ask if they’re 1099. Bank statements could work' : 'Help them file';
  return { job: 'Build two years of work', income: 'PREPHUB. Reopens at $70,000 with a co-borrower or other income', info: 'Ask for the home price and city', none: 'Watch for new programs', confirm: 'Call the program. Is the money there?' }[b];
}

// The bar everyone knows: state, city with counts, and days.
function select(label, opts, now, set) {
  const s = H('select'); s.setAttribute('aria-label', label);
  opts.forEach(o => { const list = o.group ? H('optgroup') : s; if (o.group) { list.label = o.group; s.append(list); } (o.items || [o]).forEach(([v, t]) => { const e = H('option', '', t); e.value = v; e.selected = v === now; list.append(e); }); });
  s.onchange = () => set(s.value); return s;
}
function bar(a, b) {
  const c = l => mine(base(l)).length, with_ = FLC.map(n => [n, c('c:' + n)]).filter(q => q[1]).sort((x, y) => y[1] - x[1]), have = new Set(with_.map(q => q[0]));
  const go = (k, v) => { F[k] = v; draw(); };
  return H('div', 'bar', H('h2', 'cv-wm', a, H('span', '', b)), H('span', 'dt', new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })),
    select('City', [['All Florida', `Florida (${c('All Florida')})`], { group: 'Cities with leads', items: with_.map(([n, q]) => ['c:' + n, `${n} (${q})`]) }, { group: 'Areas', items: [...AREAS, 'Other Florida'].map(n => [n, `${n} (${c(n)})`]) }, { group: 'All other Florida cities', items: FLC.filter(n => !have.has(n)).map(n => ['c:' + n, n]) }], F.loc, v => go('loc', v)),
    select('Time', [['all', 'All time'], ...SPANS], F.cur, v => go('cur', v)));
}
function filters(rows) { // counts come from everyone in view, so a program shows who is ready for it
  const n = {}; rows.forEach(x => x.programs.forEach(p => { if (!p.later) { const e = n[p.slug] ||= [p.name, 0, 0]; e[1]++; if (p.miss && !p.miss.length) e[2]++; } })); const go = k => v => { F[k] = v; draw(); };
  if (F.program && !n[F.program]) n[F.program] = [P.flatMap(x => x.programs).find(p => p.slug === F.program)?.name || 'Program', 0, 0];
  return H('div', 'bar pt-f', select('Who', [['all', 'Everyone'], ['open', 'Open only'], ['arch', 'Archive only'], ['test', 'Test clients']], F.who, v => { const t = F.who === 'test' || v === 'test'; F.who = v; t ? load() : draw(); }),
    select('Program', [['', 'Program'], ...Object.entries(n).sort((p, q) => q[1][2] - p[1][2] || q[1][1] - p[1][1]).map(([s, [t, q, k]]) => [s, `${t} (${k} ready of ${q})`])], F.program, go('program')),
    select('Score', [['', 'Score'], ...[580, 600, 640, 660, 700].map(q => [String(q), q + '+'])], F.score, go('score')),
    select('Savings', [['', 'Savings'], ['ask', 'Savings not asked'], ...SAVED.slice(1).map(([v, t]) => [v, t.replace(/ to .*/, '').replace('+', '') + '+ saved'])], F.saved, go('saved')),
    select('Pay', [['', 'Pay'], ['w2', 'W-2'], ['1099', '1099']], F.pay, go('pay')), select('Income', [['', 'Income'], ...[60000, 70000, 90000, 120000].map(q => [String(q), money(q) + '+'])], F.income, go('income')));
}

// The honeycomb: the same chips, wires and running light as Where they went.
let fill = 0;
const hex = (x, y, q) => Array.from({ length: 6 }, (_, i) => (x + q * Math.sin(i * Math.PI / 3)).toFixed(1) + ',' + (y - q * Math.cos(i * Math.PI / 3)).toFixed(1)).join(' ');
const down = (x, kx, ky, m) => { const e = kx > x ? 12 : -12; return kx === x ? 'V' + ky : 'V' + (m - 12) + 'L' + (x + e) + ' ' + m + 'H' + (kx - e) + 'L' + kx + ' ' + (m + 12) + 'V' + ky; };
function comb(nodes, wires, trails, box, cls) {
  const tiny = cls === 'fun-p', lh = tiny ? 15 : 17; // phones: smaller chips, tighter labels
  const id = 'ptNavy' + (++fill), w = [...wires].sort((p, q) => !!p[1] - !!q[1]).map(([d, on]) => `<path class="gl" d="${d}"/><path class="w${on ? '' : ' no'}" d="${d}"/>`).join('');
  const lights = trails.map((d, i) => { const sec = 5.2, t = `dur="${sec}s" begin="-${((i * 1.3) % sec).toFixed(2)}s" repeatCount="indefinite"`, m = `<animateMotion path="${d}" ${t}/>`;
    return `<path class="tail" pathLength="100" stroke-dasharray="7 100" stroke-dashoffset="7" d="${d}"><animate attributeName="stroke-dashoffset" from="7" to="-93" ${t}/></path><circle class="halo" r="9">${m}</circle><circle class="run" r="4.5">${m}</circle>`; }).join('');
  const chips = nodes.map(({ x, y, r, n, t, s, go, red, side, note }) => { if (note) return `<g>${note.map(([q, nx, ny, c]) => `<text class="${c}" x="${nx}" y="${ny}">${q}</text>`).join('')}</g>`; const small = r < 27, g = r + (tiny ? 5.5 : small ? 5 : 9), k = r + (tiny ? 8 : small ? 9 : 13), b = tiny ? 6 : 9, off = r + (tiny ? 16 : 24), lines = String(t).split('|'), low = y + r + (tiny ? 22 : small ? 26 : 36), wide = Math.max(...lines.map(q => q.length), (s || '').length * .85) * (tiny ? 6.6 : 8.2) + (tiny ? 6 : 10);
    return `<g class="nd${n ? '' : ' z'}${red ? ' red' : ''}"${go ? ` data-go="${go}" tabindex="0" role="button" aria-label="${lines.join(' ')}, ${n}"` : ''}><polygon class="pad" points="${hex(x, y, r + (tiny ? 7 : small ? 8 : 15))}"/><polygon class="edge" points="${hex(x, y, g)}"/><polygon class="core" points="${hex(x, y, r + (tiny ? 2 : 3))}"/><path class="brk" d="${[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => `M${x + i * k} ${y + j * (k - b)}V${y + j * k}H${x + i * (k - b)}`).join('')}"/><text class="q" x="${x}" y="${(y + r * .28).toFixed(1)}" font-size="${(r * .82).toFixed(1)}">${n}</text>`
      + (side ? `<text class="a"${side < 0 ? ' style="text-anchor:end"' : ''} x="${x + side * off}" y="${y + (s ? -1 : 5)}">${lines.join(' ')}</text>${s ? `<text class="b"${side < 0 ? ' style="text-anchor:end"' : ''} x="${x + side * off}" y="${y + (tiny ? 14 : 17)}">${s}</text>` : ''}`
        : `<rect class="lb" x="${x - wide / 2}" y="${low - (tiny ? 13 : 15)}" width="${wide}" height="${(lines.length + (s ? 1 : 0)) * lh + 4}" rx="8"/>${lines.map((q, i) => `<text class="a m" x="${x}" y="${low + i * lh}">${q}</text>`).join('')}${s ? `<text class="b m" x="${x}" y="${low + lines.length * lh}">${s}</text>` : ''}`) + '</g>'; }).join('');
  return `<svg class="${cls}" viewBox="0 0 ${box.join(' ')}" style="--navy:url(#${id}) #021124" role="group" aria-label="Where did the leads go"><defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#17407A"/><stop offset=".55" stop-color="#021124"/></linearGradient></defs>${w}${lights}${chips}</svg>`;
}
const OTHER = [['credit', 'Credit'], ['ask', 'Ask|savings'], ['savings', 'Savings'], ['price', 'Home|price'], ['taxes', 'Taxes'], ['job', 'Job|history'], ['income', 'Income'], ['confirm', 'Confirm|the money'], ['info', 'Missing|info']];
// A problem fills with everyone who has it. PREPHUB itself still counts each person once.
// A score they typed in isn't a credit check. Everyone in Prep stays in Credit until their report has been reviewed.
const file = x => (window.mbPeople?.() || []).find(p => (p.ids || [p.id]).includes(x.id)) || {};
export const has = (x, b) => b === 'credit' ? x.bucket !== 'cherry' && !file(x).rv : b === 'cherry' ? x.bucket === 'cherry' : (x.blocks || [x.bucket]).includes(b);
export const count = (a, b) => a.filter(x => has(x, b) || (b === 'info' && has(x, 'none'))).length;
// Someone with an application is on the road whether or not savings has been asked yet.
const applied = x => !!(x.app || x.approved || file(x).ap || file(x).sb);
// The road to closing, counted the same way as the DPA Department map.
const filled = (w, ...k) => k.some(q => w[q] && !/^(—|-|no|none|pending|not .*|needed|select.*)$/i.test(String(w[q]).trim()));
export function road(ch, people = []) {
  const by = new Map(people.flatMap(p => (p.ids || [p.id]).map(i => [i, p]))), a = ch.map(x => { const p = by.get(x.id) || {}, w = p.wf || {}, stg = p.stg || '';
    const title = filled(w, 'titlePhone', 'coordinateTitle', 'titleCommitmentReceived'), home = filled(w, 'insurancePhone', 'callInsurance', 'insuranceAmount', 'insuranceBinderReceived'), look = filled(w, 'inspectorPhone', 'callInspector', 'inspectionDate', 'inspectionResults');
    const clear = /^(clear to close|closed date)$/i.test(stg) || /^yes$/i.test(w.clearToClose || ''), under = clear || /^(underwriting|conditional approval|approved)$/i.test(w.loanStatus || ''), lender = !!(p.la || x.approved);
    const price = under || /^(ordered|scheduled|completed|waived)$/i.test(w.appraisalStatus || ''), seen = look || price, escrow = filled(w, 'earnestMoney') && !/^(not confirmed|instructions sent)$/i.test(w.earnestMoney) || seen || title || home, deal = /^(under contract|clear to close|closed date)$/i.test(stg) || /^yes$/i.test(w.executedContractReceived || '') || escrow, shown = /^(scheduled|complete)$/i.test(w.showingStatus || '') || deal;
    return { app: !!(x.app || p.ap || p.sb || lender), lender, price, under, realtor: !!p.ac || filled(w, 'realtorName', 'realtorPhone') || shown, shown, deal, escrow, title, home, look: seen, clear, done: /^closed date$/i.test(stg) || /^(funded|closed)$/i.test(w.fundingStatus || '') }; });
  return Object.fromEntries(['app', 'lender', 'price', 'under', 'realtor', 'shown', 'deal', 'escrow', 'title', 'home', 'look', 'clear', 'done'].map(k => [k, a.filter(q => q[k]).length]));
}
// Ready: DPA ready, application, lender, realtor, showings, contract, escrow deposit, then the inspection, title and insurance meet at clear to close. Everyone else: PREPHUB and what's in the way.
const SPOT = {
  wide: { dpa: [180, 612, 37], app: [180, 746, 28], lender: [180, 880, 37], realtor: [180, 1014, 28], shown: [180, 1134, 28], deal: [180, 1254, 28], escrow: [180, 1374, 28], look: [70, 1508, 28], title: [180, 1508, 28], home: [290, 1508, 28], price: [70, 1640, 28], under: [70, 1760, 28], clear: [180, 1924, 37], done: [180, 2058, 28], hub: [670, 612, 37], list: [752, 746, 123, 28] },
  tall: { dpa: [78, 306, 26], app: [78, 432, 18], lender: [78, 530, 22], realtor: [78, 632, 18], shown: [78, 722, 18], deal: [78, 812, 18], escrow: [78, 902, 18], look: [38, 46, 18], title: [122, 46, 18], home: [206, 46, 18], price: [38, 150, 18], under: [38, 246, 18], clear: [122, 380, 24], done: [122, 456, 18], hub: [216, 306, 26], list: [250, 376, 55, 16] },
};
function lower(size, dy, ch, other, rows) {
  const S = SPOT[size], N = [], W = [], T = [], phone = size === 'tall', [lx, ly, gap, lr] = S.list;
  // One line down from Prep. Only the problems somebody has, the biggest first.
  const live = rows.map(([k, t]) => [k, t, count(other, k)]).filter(q => q[2]).sort((p, q) => q[2] - p[2]);
  // On a phone the closing steps use the full width, so they start under whichever side runs longer.
  const turn = phone ? Math.max(976, ly + (live.length - 1) * gap + 38) : 0, late = ['price', 'under', 'title', 'home', 'look', 'clear', 'done'], at = k => [S[k][0], S[k][1] + dy + (late.includes(k) ? turn : 0), S[k][2]], R = road([...ch, ...other.filter(applied)], window.mbPeople?.() || []), n = { dpa: ch.length, ...R };
  const chip = (k, t, s, side, extra) => { const [x, y, r] = at(k); N.push({ x, y, r, n: n[k], t, s, side, go: k === 'dpa' ? 'list:cherry' : 'nav:crm', ...extra }); };
  const wire = (a, b, m) => { const [x, y] = at(a), [kx, ky] = at(b), d = down(x, kx, ky, m ?? (y + ky) / 2 + 4); W.push([`M${x} ${y}${d}`, n[b]]); return d; };
  const bend = at('clear')[1] - at('clear')[2] - 32, lead = [wire('dpa', 'app'), wire('app', 'lender')], fan = phone ? turn + dy : undefined, legs = { realtor: wire('lender', 'realtor'), shown: wire('realtor', 'shown'), deal: wire('shown', 'deal'), escrow: wire('deal', 'escrow') }; ['look', 'title', 'home'].forEach(k => { legs[k] = wire('escrow', k, fan); }); legs.price = wire('look', 'price'); legs.under = wire('price', 'under');
  ['under', 'title', 'home'].forEach(k => wire(k, 'clear', bend)); wire('clear', 'done');
  const run = ['realtor', 'shown', 'deal', 'escrow', 'look', 'price', 'under'], stop = run.findIndex(k => !R[k]), tail = R.app ? lead[0] + (R.lender ? lead[1] + run.slice(0, stop < 0 ? run.length : stop).map(k => legs[k]).join('') : '') : '';
  const right = phone ? 0 : 1; chip('dpa', 'Ready', 'money saved', -right, { red: 1 }); chip('app', 'Loan application', '', right); chip('lender', 'Lender', 'pre-approval', right); chip('realtor', 'Realtor', 'after approval', right); chip('shown', 'Showings', '', right); chip('deal', 'Contract', 'offer accepted', right); chip('escrow', 'Escrow deposit', '', right);
  chip('price', 'Appraisal', '', 0); chip('under', phone ? 'Under-|writing' : 'Underwriting', '', 0); chip('title', 'Title|company', '', 0); chip('home', 'Home|insurance', '', 0); chip('look', 'Home|inspector', '', 0); chip('clear', 'Clear to close', 'everything is in', 1); chip('done', 'Closed', '', 1);
  const [hx, hy, hr] = at('hub');
  live.forEach(([k, t, q], i) => { const y = ly + dy + i * gap, d = `M${hx} ${hy}V${y - 12}L${hx + 12} ${y}H${lx}`; W.push([d, q]); N.push({ x: lx, y, r: lr, n: q, t: t.replace('|', ' '), side: 1, go: 'list:' + k }); if (i % 2 === 0) T.push(d); });
  // The crossover: when the last problem is fixed, that person leaves Prep and becomes ready.
  const near = other.filter(x => (x.blocks || [x.bucket]).length === 1).length, [dx, dY, dr] = at('dpa'), cross = `M${hx} ${hy}H${dx}`, say = `${near} one step away`, sub = 'fix it and they cross to Ready', mid = (hx + dx) / 2;
  W.push([cross, near]); if (near) T.push(cross);
  N.push({ n: near, note: phone ? [[near + ' one', mid, hy - 23, 'a m'], ['step away', mid, hy - 9, 'a m'], ['fixed =', mid, hy + 17, 'b m'], ['ready', mid, hy + 30, 'b m']] : [[say, mid, hy - 14, 'a m'], [sub, mid, hy + 25, 'b m']] });
  N.push({ x: hx, y: hy, r: hr, n: other.length, t: 'Prep', s: 'PREPHUB', side: 1, go: 'nav:prephub' });
  return { N, W, T, tail, dpa: at('dpa'), hub: [hx, hy, hr], end: Math.max(at('done')[1], hy, live.length ? ly + dy + (live.length - 1) * gap : 0) + (phone ? 40 : 62) };
}
// Every program drops into one shared line, and that line goes to Ready and to Prep. People not sure of their score wait in the list below.
function overview(all) {
  const a = all.filter(x => x.track !== 'unsure'), ch = a.filter(x => x.bucket === 'cherry'), other = a.filter(x => x.bucket !== 'cherry');
  const each = TRACKS.map(([k, t, , , s]) => { const m = a.filter(x => x.track === k), c = m.filter(x => x.bucket === 'cherry').length; return { k, t, s, n: m.length, c, o: m.length - c }; });
  const wide = () => {
    const { N, W, T, tail, dpa, hub, end } = lower('wide', -112, ch, other, OTHER), xs = [110, 290, 470, 650, 830], first = 'M470 62';
    N.push({ x: 470, y: 62, r: 42, n: a.length, t: 'Leads came in', s: F.cur === 'all' ? 'all time' : SPANS.find(q => q[0] === F.cur)[1].toLowerCase(), side: 1 });
    each.forEach(({ k, t, s, n, c, o }, i) => {
      const x = xs[i], y = 208, p = down(470, x, y, 138), edge = i === 0 ? `V368L${x + 12} 380` : i === 4 ? `V368L${x - 12} 380` : 'V380', l = `${edge}H${dpa[0]}V${dpa[1]}`, q = `${edge}H${hub[0]}V${hub[1]}`;
      W.push([first + p, n], [`M${x} ${y}${l}`, c], [`M${x} ${y}${q}`, o]); N.push({ x, y, r: 33, n, t: t.replace(' and ', ' +|').replace(' programs', '|programs'), s, go: 'page:' + k });
      if (c) T.push(first + p + l + tail); if (o) T.push(first + p + q);
    });
    return comb(N, W, T, [940, end], 'fun-w');
  };
  // Phones read the same picture in one look: five small programs across, then Ready and Prep side by side.
  const tall = () => {
    const { N, W, T, tail, dpa, hub, end } = lower('tall', 0, ch, other, OTHER), first = 'M180 36', xs = [38, 109, 180, 251, 322], short = { zero: 'any income', fha: '580–599', bank: '660+' };
    N.push({ x: 180, y: 36, r: 24, n: a.length, t: 'Leads came in', s: F.cur === 'all' ? 'all time' : SPANS.find(q => q[0] === F.cur)[1].toLowerCase(), side: 1 });
    each.forEach(({ k, t, s, n, c, o }, i) => {
      const x = xs[i], y = 128, p = down(180, x, y, 86), edge = i === 0 ? `V210L${x + 12} 222` : i === 4 ? `V210L${x - 12} 222` : 'V222', l = `${edge}H${dpa[0]}V${dpa[1]}`, q = `${edge}H${hub[0]}V${hub[1]}`;
      W.push([first + p, n], [`M${x} ${y}${l}`, c], [`M${x} ${y}${q}`, o]); N.push({ x, y, r: 19, n, t: t.replace(' and ', ' +|').replace(/ (programs|down|loan)$/, '|$1'), s: short[k] || s.replace(' score', ''), go: 'page:' + k });
      if (c) T.push(first + p + l + tail); if (o) T.push(first + p + q);
    });
    return comb(N, W, T, [360, end], 'fun-p');
  };
  return wide() + tall();
}
function single(a, k) {
  const t = TRACKS.find(q => q[0] === k), ch = a.filter(x => x.bucket === 'cherry'), other = a.filter(x => x.bucket !== 'cherry'), rows = OTHER;
  const make = (size, dy, x, y, r, box, cls) => { const { N, W, T, tail, dpa, hub, end } = lower(size, dy, ch, other, rows), l = down(x, dpa[0], dpa[1], dpa[1] - dpa[2] - (cls === 'fun-p' ? 28 : 38)), q = down(x, hub[0], hub[1], hub[1] - hub[2] - (cls === 'fun-p' ? 28 : 38)), m = `M${x} ${y}`;
    W.push([m + l, ch.length], [m + q, other.length]); if (ch.length) T.push(m + l + tail); if (other.length) T.push(m + q); N.push({ x, y, r, n: a.length, t: t[1], s: t[4], side: 1 }); return comb(N, W, T, [box, end], cls); };
  return make('wide', -398, 470, 62, 42, 940, 'fun-w') + make('tall', -152, 180, 36, 24, 360, 'fun-p');
}

// People, in the same rows as every other page.
const PRICES = Array.from({ length: 23 }, (_, i) => 150000 + i * 25000);
function answers(x) {
  const pick = (k, label, now, opts) => { const s = select(label, [...(now ? [] : [['', 'Pick one']]), ...opts.map(([v, t]) => [String(v), t])], String(now || ''), v => answer(x.id, k, v)); return H('label', '', H('span', '', label), s); }, price = Number(x.price) || 0;
  const num = H('input'); num.type = 'number'; num.min = 300; num.max = 850; num.inputMode = 'numeric'; num.placeholder = 'Type it'; num.value = x.score || ''; num.setAttribute('aria-label', 'Credit score'); num.onchange = () => { const v = Math.round(num.value); v >= 300 && v <= 850 ? answer(x.id, 'score', String(v)) : (note[x.id] = 'Enter a score from 300 to 850.', draw()); };
  return H('div', 'pt-ans', H('label', '', H('span', '', 'Credit score'), num), pick('saved', 'Savings', x.saved, SAVED), pick('price', 'Home price', price, (price && !PRICES.includes(price) ? [...PRICES, price].sort((a, b) => a - b) : PRICES).map(p => [p, money(p)])), pick('pay', 'Pay', x.pay, Object.entries(PAY)), pick('household', 'Household', x.household, [1, 2, 3, 4, 5, 6, 7, 8].map(n => [n, n === 1 ? '1 person' : n + ' people'])));
}
function detail(x) {
  const fit = x.programs.filter(p => !p.later), later = x.programs.filter(p => p.later), li = (t, s, b) => H('li', '', H('span', '', t, H('small', '', s)), H('b', '', b)), day = d => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  return H('div', 'pt-d', H('div', '', H('h4', '', x.blocks.length ? 'In the way' : 'Nothing in the way'), x.blocks.length ? H('ul', 'pt-why', x.blocks.map(b => H('li', '', WHY[b](x)))) : H('p', '', 'Score, income, work, taxes and savings all check out.'), x.open ? H('h4', '', 'Still to talk about') : null, x.open ? H('ul', 'pt-why', x.open.map(b => H('li', '', WHY[b](x)))) : null, has(x, 'credit') ? H('h4', '', 'Credit') : null, has(x, 'credit') ? H('p', '', file(x).rc ? 'Report is in. It still needs a review.' : 'No credit report yet. Get it, then review it.') : null, x.app === 'submitted' ? H('h4', '', 'Permission to pull credit') : null, x.app === 'submitted' ? H('p', '', x.credit_ok ? 'On file. They checked the box on their application.' : 'Not on file. They applied before the box was added.') : null, H('h4', '', 'What they told you'), answers(x)),
    H('div', '', H('h4', '', 'Programs'), x.only_open ? H('p', '', 'Their income is over the other limits. This one has no income limit.') : null, x.track === 'fha' ? H('p', '', `FHA takes 580 and up. On a ${money(x.price)} home, plan for ${money(x.need)} with the appraisal and inspection.`) : null, x.bank ? H('p', '', `Loan using 12 months of bank statements. Plan for ${money(x.need)}, plus closing costs.`) : null,
      fit.length ? H('ul', 'pt-prog', fit.map(p => li(p.name, p.agency + (p.where === 'city' ? '. The home must be inside city limits.' : ''), p.amount ? 'Up to ' + money(p.amount) : 'Ask'))) : null, later.length ? [H('h4', '', 'Out of money right now'), H('ul', 'pt-prog off', later.map(p => li(p.name, p.opens_on ? 'Expected ' + day(p.opens_on) : 'No date yet', p.amount ? money(p.amount) : '')))] : null, fit.length ? H('p', 'note', 'Confirm funds before you quote.') : null));
}
function row(x) {
  const ph = String(x.phone || '').replace(/\D/g, '').slice(-10), a = H('a', '', ph.length === 10 ? `(${ph.slice(0, 3)}) ${ph.slice(3, 6)}-${ph.slice(6)}` : 'No phone'), top = x.programs.filter(p => !p.later).reduce((m, p) => Math.max(m, p.amount || 0), 0), n = x.programs.filter(p => !p.later).length; if (ph.length === 10) a.href = 'tel:+1' + ph;
  const who = btn('pt-n', H('strong', '', `${x.first || ''} ${x.last || ''}`.trim() || 'No name'), H('em', '', `${x.city || 'No city'} · ${new Date(x.came).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}${x.archived ? ' · archive' : ''}`)), on = seen.has(x.id); who.setAttribute('aria-expanded', on);
  who.onclick = () => { on ? seen.delete(x.id) : seen.add(x.id); draw(); };
  return H('div', 'pt-p' + (on ? ' open' : ''), H('div', 'pr', who, H('div', '', a), H('div', '', H('strong', '', x.score || '—'), H('em', '', money(x.income) || 'No income')), H('div', '', H('strong', '', money(x.price) || 'No price'), H('em', '', x.saved ? (Number.isFinite(x.have) && x.have < 50000 ? '$' + x.have.toLocaleString('en-US') : SAVED[rank(x.saved)]?.[1]) + ' saved' : 'savings not asked')),
    H('div', '', H('strong', '', x.track === 'fha' ? money(x.price * .035) : x.bank ? '10% down' : top ? money(top) : '—'), H('em', '', x.track === 'fha' ? '3.5% down' : x.bank ? 'bank statements' : n ? n + (n === 1 ? ' program' : ' programs') : 'none yet')), H('div', 'nx' + (['cherry', 'ask'].includes(x.bucket) ? ' red' : ''), note[x.id] ? H('strong', 'pt-moved', note[x.id]) : null, move(x), x.blocks.length > 1 ? H('em', '', 'Then: ' + x.blocks.slice(1).map(b => STOPS.find(q => q[0] === b)?.[1].toLowerCase()).join(', ')) : null)), on ? detail(x) : null);
}
function group(b, title, sub, rows, total) {
  const id = page + b, on = opened.has(id), r = H('div', 'rg'); r.innerHTML = '<svg width="68" height="68"><circle cx="34" cy="34" r="30"/><circle class="z" cx="34" cy="34" r="30" stroke-dasharray="188.5" stroke-dashoffset="' + 188.5 * (1 - rows.length / (total || 1)) + '"' + (rows.length ? '' : ' style="stroke:transparent"') + '/></svg>'; r.append(H('b', '', rows.length));
  const head = btn('', r, H('div', '', H('h3', '', title), H('p', '', `${rows.length} ${rows.length === 1 ? 'person' : 'people'} · ${b !== 'cherry' && b !== 'credit' && rows.some(x => x.bucket !== b) ? rows.filter(x => x.bucket === b).length + ' start here · ' : ''}${sub}`)), H('div', 'r', ''), H('span', 'ch', '⌄')), g = H('div', 'card gp' + (on ? ' open' : '')); g.dataset.g = b; head.setAttribute('aria-expanded', on); head.onclick = () => { opened[on ? 'delete' : 'add'](id); draw(); };
  g.append(head, H('div', 'bd', H('div', 'pr hd', ['Person', 'Tap to call', 'Score + income', 'Home price', 'Money open', 'Next step'].map(q => H('span', '', q))), rows.length ? rows.map(row) : H('p', 'note', 'Nobody here in this window.'))); return g;
}
function go(where) {
  const [k, v] = where.split(':'); if (k === 'nav') return document.querySelector(`.nav-btn[data-view="${v}"]`)?.click(); if (k === 'page') return show(v); // The list stays closed until its own arrow is tapped.
  document.querySelector(`#programTracks [data-g="${v}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
const stat = (l, v) => H('div', '', H('b', '', v), H('small', '', l));
export function draw() {
  const root = document.getElementById('programTracks'); if (!root) return; root.className = 'mbx';
  if (error || !P.length) return root.replaceChildren(H('p', 'note', error || (busy ? 'Sorting your leads…' : 'No leads yet.')));
  const t = TRACKS.find(q => q[0] === page), a = mine(base(F.loc)), n = b => a.filter(x => has(x, b)).length, one = a.filter(x => x.blocks.length === 1).length, wide = H('div', 'fun-s'); wide.innerHTML = t ? single(a, page) : overview(a);
  wide.querySelectorAll('[data-go]').forEach(g => { g.onclick = () => go(g.dataset.go); g.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(g.dataset.go); } }; });
  const was = root.querySelector('.fun-s'), same = was && was.dataset.k === JSON.stringify([page, F, a.map(x => x.track + x.blocks + x.app + x.approved + has(x, 'credit')), road(a, window.mbPeople?.() || [])]); wide.dataset.k = JSON.stringify([page, F, a.map(x => x.track + x.blocks + x.app + x.approved + has(x, 'credit')), road(a, window.mbPeople?.() || [])]);
  const list = [...STOPS.slice(0, 1), ...STOPS.filter(q => q[0] === 'credit'), ...STOPS.slice(1).filter(q => q[0] !== 'credit')].filter(([b]) => n(b) || !['none', 'info', 'score'].includes(b));
  root.replaceChildren(H('div', 'card cv-hero', bar(t ? t[2] : 'PROGRAM ', t ? t[3] : 'TRACKS'), filters(P.filter(x => inL(x, F.loc) && inDays(x, F.cur) && inWho(x, F.who) && (!t || x.track === page))), H('p', 'note', `Showing ${a.length} of ${P.length} people${at ? ' · as of ' + at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : ''}`),
    H('div', 'cv-strip', stat('Ready', n('cherry')), stat('One step away', one), stat('Need money', n('savings')), stat('Lower price', n('price')), stat('Archived', a.filter(x => x.archived).length))),
    H('div', 'card fun', H('h3', '', 'Where did the leads go'), H('p', 'note', 'Someone with more than one problem fills each one, but they’re still one person in Prep.'), same ? was : wide), ...list.map(([b, title, sub]) => group(b, title, sub, a.filter(x => has(x, b) || stay.get(x.id)?.includes(b)).sort((p, q) => (q.bucket === b) - (p.bucket === b) || (b === 'ask' && (q.ready >= 100) - (p.ready >= 100))), a.length)));
}
/** The drawings on their own, so a test can follow every light along its line. */
export const maps = (a, k) => k ? single(a, k) : overview(a);
const NAMES = { programs: ['Program Tracks', 'Every lead, in the program they belong to.'] };
export function show(p) {
  page = p; if (F.who === 'test') { F.who = 'all'; at = null; } opened.clear(); seen.clear(); stay.clear(); Object.keys(note).forEach(k => delete note[k]);
  const t = TRACKS.find(q => q[0] === p), v = document.getElementById('view-program-tracks'); document.querySelectorAll('.view.active,.nav-btn.active').forEach(e => e.classList.remove('active'));
  v?.classList.add('active'); document.querySelector(`[data-pt="${p}"]`)?.classList.add('active'); const [a, b] = t ? [t[1], 'Who fits, who’s ready, and what’s in the way.'] : NAMES.programs; const h = document.getElementById('topTitle'), s = document.getElementById('topSub'); if (h) h.textContent = a; if (s) s.textContent = b;
  window.scrollTo(0, 0); draw(); if (!P.length || !at || Date.now() - at > 30000) load();
}
async function answer(id, field, value) {
  if (!value) return; let { data, error: bad } = await db().rpc('program_lane_answer', { p_lead: id, p_field: field, p_value: value }); const i = P.findIndex(x => x.id === id);
  if (data) data = settle(data);
  if (bad || !data) note[id] = 'That didn’t save. Try again.';
  else { const was = P[i], name = STOPS.find(q => q[0] === data.bucket)?.[1]; stay.set(id, stay.get(id) || (was.blocks.length ? was.blocks : ['cherry'])); P[i] = data; if (data.track === 'credit') note[id] = 'Saved. Under 580, so they leave Program Tracks.'; const gone = was.blocks.filter(b => !data.blocks.includes(b)).map(b => STOPS.find(q => q[0] === b)?.[1]); if (data.track !== 'credit') note[id] = data.track !== was.track && TRACKS.some(q => q[0] === data.track) ? `Saved. Now in ${TRACKS.find(q => q[0] === data.track)[1]}.` : data.bucket === was.bucket ? gone.length ? `Saved. ${gone.join(' and ')} cleared.` : 'Saved.' : data.bucket === 'cherry' ? 'Saved. They’re ready now.' : `Saved. Moved to ${name}.`; }
  draw();
}
export async function load() {
  if (!db() || busy) return; busy = true; draw(); const r = await db().rpc('program_lanes', { p_tests: F.who === 'test' }); busy = false;
  error = r.error ? 'Your leads didn’t come through. Tap Program Tracks again.' : ''; if (!r.error) { P = once(r.data || []).filter(x => !['area', 'credit'].includes(x.track)).map(settle) /* Florida, 580 and up. Anyone who raises their score to 580 shows up on their own. */; at = new Date(); } draw();
}
/** Adds the page and its menu: Program Tracks, with one dashboard per program under it. */
export function mount() {
  if (document.getElementById('view-program-tracks')) return;
  const v = H('section', 'view mbv', H('div', 'mbx')); v.id = 'view-program-tracks'; v.firstChild.id = 'programTracks'; document.querySelector('.content').append(v);
  const item = (p, label) => { const b = btn('nav-btn', label); b.dataset.pt = p; b.onclick = () => show(p); return b; }, subs = H('div', '', TRACKS.map(q => item(q[0], q[1]))); subs.id = 'mbTracks';
  document.querySelector('.nav-btn[data-view="crm"]').after(item('programs', 'Program Tracks'), subs);
}

// The menu goes in once the Motherboard has laid out its own. If that never happens, the original Manager is left as it was.
if (typeof document !== 'undefined' && document.body) {
  const ready = () => document.body.classList.contains('mb-on') && document.querySelector('.content') && document.querySelector('.nav-btn[data-view="crm"]');
  if (ready()) mount(); else { const o = new MutationObserver(() => { if (ready()) { o.disconnect(); setTimeout(mount); } }); o.observe(document.body, { attributes: true, attributeFilter: ['class'] }); }
  window.addEventListener('mb-people', () => { if (P.length && document.getElementById('view-program-tracks')?.classList.contains('active') && !document.activeElement?.closest?.('#programTracks select, #programTracks input')) draw(); });
  // Someone new came in or something changed: refresh, unless a person is mid-answer.
  window.addEventListener('manager-data-changed', () => { if (document.getElementById('view-program-tracks')?.classList.contains('active') && !document.activeElement?.closest?.('#programTracks select, #programTracks input')) load(); });
}
