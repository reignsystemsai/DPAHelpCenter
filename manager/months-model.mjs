// The tank, month by month. A lead lives in the month they came in until they are moved to the next one.
// Across: months. Down: how far they are. Someone who closes, or never does anything themselves, stays in that month for good.
export const ROWS = ['PREPHUB', 'Ready to work', 'Under Contract', 'Clear to Close', 'Closed'];
const ET = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit' });
export const monthOf = d => ET.format(d).slice(0, 7);
export const shift = (m, n) => { const d = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5) - 1 + n, 1)); return d.toISOString().slice(0, 7); };
export const nameOf = (m, long) => new Date(m + '-15T12:00:00Z').toLocaleDateString('en-US', { month: long ? 'long' : 'short', timeZone: 'UTC' });
export const rowOf = x => /^closed/i.test(x.stg || '') ? 4 : /^clear/i.test(x.stg || '') ? 3 : /^under/i.test(x.stg || '') ? 2 : (x.tier ?? +x.D) ? 1 : 0;
// Who the DPA Department works, in the order Doug calls them. Everyone else is PREPHUB's.
// 1: 640+ credit, $70K+ income, two years of taxes and work. 2: 600+ with the taxes and work in place, and money saved. 3: 600+ and $70K+, one year of taxes short.
export const TIERS = ['', '100% DPA ready', '100% other program', 'Missing 1 year taxes'];
const two = x => /^(filed_2_years|filed taxes for the last 2 years)$/i.test(x.txh || ''), one = x => /^(filed_1_year|only 1 year filed)$/i.test(x.txh || ''), work = x => /^(employed_2_years|switched_jobs_(continuous_)?2_years|recent_college_graduate|employed past two years)$/i.test(x.jb || '');
const other = x => x.cr >= 600 && two(x) && work(x) && !(x.cr >= 640 && x.inc >= 70000), kept = x => x.as?.savings_range;
// Good for another program except for the savings: 'zero' said $0, 'ask' never answered. They live on PREPHUB's Savings page, never on the DPA page.
export const savingsOf = x => !other(x) || rowOf({ ...x, tier: 0 }) > 1 ? '' : kept(x) === '0' ? 'zero' : kept(x) ? '' : 'ask';
export const tierOf = x => other(x) ? (savingsOf(x) ? 0 : 2) : x.cr >= 640 && x.inc >= 70000 && two(x) && work(x) ? 1 : x.cr >= 600 && x.inc >= 70000 && one(x) && work(x) ? 3
  : x.D ? 1 : 0; // anyone PREPHUB brought to 100% another way still belongs here
// Engaged is something they did themselves after they came in. A call they answered counts. Our own texts and emails don't, and neither does the first look at PREPHUB right after the form.
const DID = ['pu', 'rc', 'bk', 'ap', 'sb', 'lc', 'rp', 'up', 'dT', 'dI', 'dJ', 'dC', 'rB'];
export const engagedAt = x => [...DID.flatMap(k => x.e?.[k] || x[k] || []).filter(d => d instanceof Date), ...(x.e?.lg || []).filter(d => d - x.t > 36e5), ...(x.m || []).filter(q => !q.out || (q.ch === 'call' && q.hit)).map(q => q.t)].filter(d => d >= x.t);
// The month they closed, when the closing date is on file.
const closedIn = x => { const d = new Date(x.wf?.closingDateTime || ''); return isNaN(d) ? '' : monthOf(d); };
// When a month ends, engaged people, Under Contract and Clear to Close go on to the next one by themselves.
// Never did anything themselves, and not Under Contract or further.
export const quiet = x => rowOf(x) < 2 && !engagedAt(x).length;
// One choice for the whole page: the DPA lists and the months hide and show together.
let HIDE = false; try { HIDE = localStorage.getItem('mt-hide') === '1'; } catch { /* Shows everyone. */ }
export const hiding = () => HIDE;
export const setHiding = on => { HIDE = on; try { localStorage.setItem('mt-hide', on ? '1' : '0'); } catch { /* This visit only. */ } globalThis.dispatchEvent?.(new Event('mb-hide')); };
// marks: { id: { '2026-12': { act: 'go' | 'stay', row } } }. A mark is a move somebody made, or one already kept, and it always wins. row is how far they were that month.
export function tank(people, marks = {}, now = new Date()) {
  const today = monthOf(now), all = people.map(x => {
    const came = monthOf(x.t), mk = Object.assign({}, ...(x.ids || [x.id]).map(i => marks[i])), path = [{ m: came }], row = rowOf(x), acts = engagedAt(x).map(monthOf), end = closedIn(x);
    for (let n = 0; n < 120; n++) { const q = path.at(-1), k = mk[q.m], goes = k ? k.act === 'go' : q.m < today && (row === 4 ? q.m < end : row >= 2 || acts.some(a => a >= q.m)); if (!goes) { q.held = k?.act === 'stay'; break; } q.left = k?.row ?? row; q.auto = !k; path.push({ m: shift(q.m, 1) }); }
    return { x, came, path, at: path.at(-1).m, row, acts };
  });
  // carried: they came in engaged from last month and have done nothing yet this month. They still show when people who aren't engaged are hidden.
  const see = m => all.flatMap(p => {
    const k = p.path.findIndex(q => q.m === m); if (k < 0) return [];
    const last = k === p.path.length - 1, row = last ? p.row : p.path[k].left, hot = row >= 2 || p.acts.some(a => a >= m); // under contract or further is always engaged
    return [{ ...p, row, m, carried: k > 0, to: last ? '' : p.path[k + 1].m, hot, state: !last ? 'moved' : row === 4 ? 'closed' : m < today ? 'stayed' : hot ? 'engaged' : k > 0 ? 'carried' : 'quiet' }];
  });
  const sum = m => { const a = see(m), n = f => a.filter(f).length, v = f => a.filter(f).reduce((s, p) => s + (p.x.hp || 0), 0), at = f => ROWS.map((_, r) => a.filter(p => p.row === r && f(p)).length); return { m, all: a, came: n(p => !p.carried), carried: n(p => p.carried), engaged: n(p => p.hot), moved: n(p => p.state === 'moved'), closed: n(p => p.state === 'closed'), stayed: n(p => p.state === 'stayed' || p.state === 'quiet'), volume: v(p => p.state === 'closed'), rows: at(p => p.state !== 'moved'), lit: at(p => ['engaged', 'carried', 'closed'].includes(p.state)), gone: at(p => p.state === 'moved') }; };
  // Moves that happened by themselves and aren't kept yet, with how far each person was.
  const fresh = () => all.flatMap(p => p.path.filter(q => q.auto).map(q => ({ id: p.x.id, month: q.m, row: q.left })));
  return { today, sum, fresh, find: id => all.find(p => (p.x.ids || [p.x.id]).includes(id)) };
}
