// The goals on each track, and how many people reached each one. A person counts at a goal once they reach it or any later one.
const first = (...k) => x => { const d = k.flatMap(q => x.e[q] || []); return d.length ? new Date(Math.min(...d)) : null; };
const ready = x => x.D ? x.in : null;
// at: the date someone reached the goal. need: skip people this goal doesn't apply to. No "at" means nothing records it yet.
export const GOALS = {
  start: { who: () => true, list: [{ n: 'Call booked', at: first('bk') }, { n: 'Call completed', at: first('lc', 'pu') }] },
  credit: { who: x => x.C, list: [{ n: 'Logged in', at: first('lg') }, { n: 'Credit path chosen' }, { n: 'Report uploaded', at: first('rc') }, { n: 'Report reviewed', at: first('rv') }, { n: 'Credit done', at: x => x.dC?.length ? new Date(Math.min(...x.dC)) : null }, { n: 'DPA Ready', at: ready }] },
  tax: { who: x => x.T, list: [{ n: 'Logged in', at: first('lg') }, { n: 'Returns uploaded', at: first('up') }, { n: 'Taxes done', at: first('dT') }, { n: 'DPA Ready', at: ready }] },
  income: { who: x => x.R, list: [{ n: 'Logged in', at: first('lg') }, { n: 'Income + debts', at: first('dI'), need: x => x.I }, { n: 'Job history', at: first('dJ'), need: x => x.J }, { n: 'DPA Ready', at: ready }] },
  dpa: { who: x => x.D, list: [{ n: 'Call booked', at: first('bk') }, { n: 'Application started', at: first('ap') }, { n: 'Application submitted', at: first('sb') }, { n: 'Pre-approved', at: first('la') }, { n: 'Realtor meetup', at: first('ac') }] }
};
const DAY = 864e5;
export function score(track, people, since = 0, now = Date.now()) {
  const { who, list } = GOALS[track], start = x => track === 'dpa' ? x.in : x.t;
  const all = people.filter(x => who(x) && !x.arc && start(x) >= since);
  const spots = all.map(x => {
    const dates = list.map(g => g.at?.(x) || null);
    let far = dates.reduce((q, d, i) => d ? i + 1 : q, 0);
    while (far && far < list.length && list[far].need && !list[far].need(x)) far++; // already past a goal they don't need
    return { x, dates, far };
  });
  let before = 0; // the last goal that is counted, so an uncounted one never looks like a stall
  const out = list.map((g, i) => {
    if (!g.at) return { n: g.n, uncounted: true };
    const from = before; before = i + 1;
    const here = spots.filter(s => s.far >= from && s.far <= i), reached = spots.filter(s => s.far > i), sent = { call: 0, sms: 0, email: 0 }; let helped = 0;
    for (const s of [...here, ...reached]) {
      const a = Math.max(+start(s.x), +(s.dates[from - 1] || 0)), b = s.dates[i] ? +s.dates[i] : s.far > i ? a : now;
      const got = s.x.m.filter(q => q.out && q.t >= a && q.t < b); got.forEach(q => sent[q.ch]++); if (s.dates[i] && got.length) helped++;
    }
    return { n: g.n, reached: reached.length, of: here.length + reached.length, waiting: here.length, stalled: here.filter(s => now - s.x.last > DAY).length, sent, helped };
  });
  const worst = out.filter(g => !g.uncounted && g.stalled).sort((a, b) => b.stalled - a.stalled || b.waiting - a.waiting)[0] || null;
  return { total: all.length, goals: out, worst };
}
