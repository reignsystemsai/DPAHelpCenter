// The tank, month by month. A lead lives in the month they came in until they are moved to the next one.
// Across: months. Down: how far they are. Someone who closes, or never moves on, stays in that month for good.
export const ROWS = ['PREPHUB', 'DPA ready', 'Under Contract', 'Clear to Close', 'Closed'];
const ET = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit' });
export const monthOf = d => ET.format(d).slice(0, 7);
export const shift = (m, n) => { const d = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5) - 1 + n, 1)); return d.toISOString().slice(0, 7); };
export const nameOf = (m, long) => new Date(m + '-15T12:00:00Z').toLocaleDateString('en-US', { month: long ? 'long' : 'short', timeZone: 'UTC' });
export const rowOf = x => /^closed/i.test(x.stg || '') ? 4 : /^clear/i.test(x.stg || '') ? 3 : /^under/i.test(x.stg || '') ? 2 : x.D ? 1 : 0;
// Engaged is something they did themselves after they came in. A call they answered counts. Our own texts and emails don't, and neither does the first look at PREPHUB right after the form.
const DID = ['pu', 'rc', 'bk', 'ap', 'sb', 'lc', 'rp', 'up', 'dT', 'dI', 'dJ', 'dC', 'rB'];
export const engagedAt = x => [...DID.flatMap(k => x.e?.[k] || x[k] || []).filter(d => d instanceof Date), ...(x.e?.lg || []).filter(d => d - x.t > 36e5), ...(x.m || []).filter(q => !q.out || (q.ch === 'call' && q.hit)).map(q => q.t)].filter(d => d >= x.t);
// moves: { id: [{ to: '2027-02', row: 2 }] }, oldest first. row is how far they were when they left the month before.
export function tank(people, moves = {}, now = new Date()) {
  const today = monthOf(now), all = people.map(x => {
    const came = monthOf(x.t), mv = (x.ids || [x.id]).map(i => moves[i]).find(Boolean) || [], path = [{ m: came }], row = rowOf(x);
    for (const q of mv) { path.at(-1).left = q.row; path.push({ m: q.to }); }
    const acts = engagedAt(x).map(monthOf);
    return { x, came, path, at: path.at(-1).m, row, acts };
  });
  const see = m => all.flatMap(p => {
    const k = p.path.findIndex(q => q.m === m); if (k < 0) return [];
    const last = k === p.path.length - 1, row = last ? p.row : p.path[k].left ?? p.row, hot = row >= 2 || p.acts.some(a => a >= m); // under contract or further is always engaged
    return [{ ...p, row, carried: k > 0, to: last ? '' : p.path[k + 1].m, hot, state: !last ? 'moved' : row === 4 ? 'closed' : hot ? 'engaged' : m < today ? 'stayed' : 'quiet' }];
  });
  const sum = m => { const a = see(m), n = f => a.filter(f).length, v = f => a.filter(f).reduce((s, p) => s + (p.x.hp || 0), 0); return { m, all: a, came: n(p => !p.carried), carried: n(p => p.carried), engaged: n(p => p.hot), moved: n(p => p.state === 'moved'), closed: n(p => p.state === 'closed'), stayed: n(p => p.state === 'stayed' || p.state === 'quiet'), ready: a.filter(p => p.state === 'engaged'), volume: v(p => p.state === 'closed'), rows: ROWS.map((_, r) => a.filter(p => p.row === r && p.state !== 'moved').length), lit: ROWS.map((_, r) => a.filter(p => p.row === r && ['engaged', 'closed'].includes(p.state)).length), gone: ROWS.map((_, r) => a.filter(p => p.row === r && p.state === 'moved').length) }; };
  return { today, sum };
}
