// The goals on each track, and how many people reached each one. Only a step someone really took is counted as reached.
const first = (...k) => x => { const d = k.flatMap(q => x.e[q] || []); return d.length ? new Date(Math.min(...d)) : null; };
const ready = x => x.D ? x.in : null;
// at: the date someone reached the goal. need: skip people this goal doesn't apply to. all: everyone on the track is here. also: a smaller step to show on the way. yet: how to say who is still here. No "at" means nothing records it yet.
export const GOALS = {
  start: { who: () => true, list: [{ n: 'Call booked', at: first('bk') }, { n: 'Call completed', at: first('lc', 'pu') }] },
  credit: { who: x => x.C, list: [{ n: 'Logged in', at: first('lg') }, { n: 'Credit path chosen' }, { n: 'Report uploaded', at: first('rc') }, { n: 'Report reviewed', at: first('rv') }, { n: 'Credit done', at: x => x.dC?.length ? new Date(Math.min(...x.dC)) : null }, { n: 'DPA Ready', at: ready }] },
  tax: { who: x => x.T, list: [{ n: 'Logged in', at: first('lg') }, { n: 'Returns uploaded', at: first('up') }, { n: 'Taxes done', at: first('dT') }, { n: 'DPA Ready', at: ready }] },
  income: { who: x => x.R, list: [{ n: 'Logged in', at: first('lg') }, { n: 'Income + debts', at: first('dI'), need: x => x.I }, { n: 'Job history', at: first('dJ'), need: x => x.J }, { n: 'DPA Ready', at: ready }] },
  // The same people as the DPA Department page (x.D), so the two always match. No booked call is part of it.
  dpa: { who: x => x.D, list: [{ n: 'DPA Ready', at: x => x.in, all: true }, { n: 'Application started', at: first('ap'), yet: 'not started yet' }, { n: 'Pre-approved', at: first('la'), yet: 'not pre-approved yet', also: ['submitted', first('sb')] }, { n: 'Realtor booked', at: x => x.rB?.length ? new Date(Math.min(...x.rB)) : null }, { n: 'Met the realtor', at: first('ac') }] }
};
const DAY = 864e5;
// The choices in the menu, in days back from today. Months are real calendar months.
export const SPANS = [['0', 'Today'], ['1', 'Yesterday'], ['6', '7 days'], ['13', '14 days'], ['29', '30 days'], ['89', '90 days'], ['6m', '6 months'], ['12m', '12 months']];
export function range(v, now = Date.now()) {
  const from = new Date(now); from.setHours(0, 0, 0, 0); const today = +from;
  if (v.endsWith('m')) from.setMonth(from.getMonth() - parseInt(v)); else from.setDate(from.getDate() - v);
  return [+from, v === '1' ? today : now];
}
// Everything between two moments: who was at each goal, who reached it, what we sent them there, and who was still there at the end.
// Someone archived counts until the day they were archived, and is never called stalled after it.
export function score(track, people, from = 0, to = Date.now()) {
  const { who, list } = GOALS[track], tot = new Set();
  const spots = people.filter(who).map(x => {
    const start = +(track === 'dpa' ? x.in : x.t), dates = list.map(g => +(g.at?.(x) || Infinity));
    // Their own steps and replies. A text we sent is not them moving.
    const did = [start, ...Object.values(x.e).flat(), ...(x.dC || []), ...x.m.filter(q => !q.out).map(q => q.t)].map(Number).filter(d => d < to);
    // own: the day they took this step. hit: the day it was behind them, which a later step also does.
    return { x, start, own: dates.map(q => Math.max(start, q)), hit: list.map((g, i) => Math.max(start, Math.min(...dates.slice(i)))), gone: x.arc ? +(x.arcAt || x.last) : Infinity, last: Math.max(...did) };
  });
  const out = list.map((g, i) => {
    if (!g.at) return { n: g.n, uncounted: true };
    let reached = 0, skipped = 0, waiting = 0, stalled = 0, archived = 0, helped = 0; const sent = { call: 0, sms: 0, email: 0 };
    for (const { x, start, own, hit, gone, last } of spots) {
      if (g.need && !g.need(x)) continue;
      let p = i - 1; while (p >= 0 && (!list[p].at || list[p].need && !list[p].need(x))) p--;
      const came = p < 0 ? start : hit[p], left = Math.min(hit[i], Math.max(gone, came));
      if (own[i] >= from && own[i] < to && own[i] > hit[i]) { reached++; tot.add(x); continue; } // took this step after a later one
      if (came >= to || left < from || (hit[i] === Infinity && gone < from)) continue; // not at this goal in these days
      tot.add(x);
      const ours = x.m.filter(q => q.out && q.t >= came && q.t < Math.min(left, to));
      ours.forEach(q => { if (q.t >= from) sent[q.ch]++; });
      if (own[i] < to && own[i] === hit[i]) { reached++; if (ours.length) helped++; } else if (hit[i] < to) skipped++; else if (gone < to) archived++; else { waiting++; if (to - last > DAY) stalled++; }
    }
    const also = g.also && [spots.filter(s => { const q = g.also[1](s.x); return q && +q >= from && +q < to; }).length, g.also[0]];
    return { n: g.n, all: g.all, yet: g.yet, also, reached, of: reached + waiting + archived, skipped, waiting, stalled, archived, sent, helped };
  });
  const worst = out.filter(g => !g.uncounted && g.stalled).sort((a, b) => b.stalled - a.stalled || b.waiting - a.waiting)[0] || null;
  return { total: tot.size, goals: out, worst };
}
