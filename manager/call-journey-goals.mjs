// The goals on each track, and how many people reached each one. Only a step someone really took is counted as reached.
const first = (...k) => x => { const d = k.flatMap(q => x.e[q] || []); return d.length ? new Date(Math.min(...d)) : null; };
const ready = x => x.D ? x.in : null;
// at: the date someone reached the goal. need: skip people this goal doesn't apply to. all: everyone on the track is here. also: a smaller step to show on the way. yet: how to say who is still here. No "at" means nothing records it yet.
export const GOALS = {
  start: { who: x => !x.D || x.e.bk.length, list: [{ n: 'Call booked', at: first('bk') }, { n: 'Call completed', at: first('lc', 'pu') }] },
  credit: { who: x => x.C, list: [{ n: 'Logged in', at: first('lg') }, { n: 'Credit path chosen', at: first('pa') }, { n: 'Report uploaded', at: first('rc') }, { n: 'Report reviewed', at: first('rv') }, { n: 'Credit done', at: x => x.dC?.length ? new Date(Math.min(...x.dC)) : null }, { n: 'DPA Ready', at: ready }] },
  tax: { who: x => x.T, list: [{ n: 'Logged in', at: first('lg') }, { n: 'Returns uploaded', at: first('up') }, { n: 'Taxes done', at: first('dT') }, { n: 'DPA Ready', at: ready }] },
  income: { who: x => x.R, list: [{ n: 'Logged in', at: first('lg') }, { n: 'Income + debts', at: first('dI'), need: x => x.I }, { n: 'Job history', at: first('dJ'), need: x => x.J }, { n: 'DPA Ready', at: ready }] },
  // The same people as the DPA Department page (x.D), so the two always match. No booked call is part of it.
  dpa: { who: x => x.D, list: [{ n: 'DPA Ready', at: x => x.in, all: true }, { n: 'Application started', at: first('ap'), yet: 'not started yet' }, { n: 'Pre-approved', at: first('la'), yet: 'not pre-approved yet', also: ['submitted', first('sb')] }, { n: 'Realtor booked', at: x => x.rB?.length ? new Date(Math.min(...x.rB)) : null }, { n: 'Met the realtor', at: first('ac') }] }
};
const DAY = 864e5;
// The choices in the menu, in days back from today. Months are real calendar months.
export const SPANS = [['0', 'Today'], ['1', 'Yesterday'], ['6', '7 days'], ['13', '14 days'], ['29', '30 days'], ['89', '90 days'], ['6m', '6 months'], ['12m', '12 months']];
// A day starts at midnight where Doug is, on every device, so his phone and his computer always show the same clients.
// He is in São Paulo until January 10, 2027. After that, each device's own clock is used.
const AWAY = { zone: 'America/Sao_Paulo', until: Date.parse('2027-01-10T05:00:00Z') };
export function dayStart(now = Date.now()) {
  const d = new Date(now); if (+d >= AWAY.until) { d.setHours(0, 0, 0, 0); return d; }
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: AWAY.zone, hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23' }).formatToParts(d).map(q => [q.type, +q.value]));
  return new Date(Math.floor(+d / 1000) * 1000 - (p.hour * 3600 + p.minute * 60 + p.second) * 1000);
}
export function range(v, now = Date.now()) {
  const from = dayStart(now), today = +from;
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
    // Everyone on the track during these days, and how many of them are new in it.
    if (g.all) { const in_ = spots.filter(s => s.start < to && s.gone >= from); in_.forEach(s => tot.add(s.x)); return { n: g.n, all: true, reached: in_.length, fresh: in_.filter(s => s.start >= from).length, stalled: 0 }; }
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
    return { n: g.n, yet: g.yet, also, reached, of: reached + waiting + archived, skipped, waiting, stalled, archived, sent, helped };
  });
  const worst = out.filter(g => !g.uncounted && g.stalled).sort((a, b) => b.stalled - a.stalled || b.waiting - a.waiting)[0] || null;
  return { total: tot.size, goals: out, worst };
}

// Who each call is for right now. One person sits at one call per track, and is worked on one track at a time.
const has = (x, ...k) => k.some(q => x.e[q]?.length), spoke = x => has(x, 'lc', 'pu');
export const missed = x => has(x, 'bk') && !spoke(x) && !x.nx;
const quiet = (x, now, days) => now - lastMove(x) > days * DAY;
export const lastMove = x => Math.max(+x.in, +x.t, ...Object.values(x.e).flat().map(Number), ...(x.dC || []).map(Number), ...x.m.filter(q => !q.out).map(q => +q.t));
const HERE = {
  start: (x, now) => x.D && !missed(x) || spoke(x) || has(x, 'lg', 'rc') && !has(x, 'bk') ? null : has(x, 'bk') ? 'S2' : now - x.t < 14 * DAY ? 'S1' : 'S3',
  credit: (x, now) => x.D ? null : x.dC?.length ? 'C7' : has(x, 'rv') ? 'C5' : has(x, 'rc') ? 'C4' : has(x, 'pa') ? 'C3' : has(x, 'lg') ? 'C2' : 'C1',
  tax: (x, now) => x.D ? null : has(x, 'dT') ? 'T6' : has(x, 'up') ? quiet(x, now, 7) ? 'T5' : 'T3' : has(x, 'lg') ? 'T2' : 'T1',
  income: (x, now) => { if (x.D) return null; const i = !x.I || has(x, 'dI'), j = !x.J || has(x, 'dJ'); return i && j ? 'I5' : i ? quiet(x, now, 7) ? 'I4' : 'I3' : has(x, 'lg') ? 'I2' : 'I1'; },
  dpa: x => has(x, 'ac') ? null : x.rB?.length ? 'D6' : has(x, 'la') ? 'D5' : has(x, 'sb') ? 'D4' : has(x, 'ap') ? 'D3' : x.ask ? 'D2' : 'D1'
};
// The one track we work someone on first: DPA Ready, then their first call, then credit, taxes, income.
export const mainTrack = x => x.D ? 'dpa' : !spoke(x) && !has(x, 'lg', 'rc') ? 'start' : x.C && !x.dC?.length ? 'credit' : x.T && !has(x, 'dT') ? 'tax' : x.R && !(((!x.I) || has(x, 'dI')) && (!x.J || has(x, 'dJ'))) ? 'income' : x.C ? 'credit' : x.T ? 'tax' : 'income';
const NAMES = { start: 'New lead', credit: 'Credit', tax: 'Taxes', income: 'Income', dpa: 'DPA Ready' };
// When the current spot began: the day they finished the last step, or the day they came in.
const since = (track, x) => { const l = GOALS[track].list, d = l.map(g => g.at?.(x)).filter(Boolean).map(Number), s = +(track === 'dpa' ? x.in : x.t); return Math.max(s, ...d, track === 'dpa' && x.ask && !has(x, 'ap') ? +x.ask : 0); };
const HOURS = t => /^Day (\d+)/.test(t) ? +t.slice(4) * 24 : /hour/.test(t) ? parseInt(t) : /Monthly/.test(t) ? Infinity : t === 'Same day' ? 4 : 0;
export function callList(track, calls, rhythm, people, now = Date.now()) {
  const out = Object.fromEntries(calls.map(c => [c.id, []])), pace = Object.fromEntries(calls.map(c => [c.id, rhythm.find(r => r.id === c.pace)]));
  for (const x of people) {
    if (x.arc || !GOALS[track].who(x)) continue;
    const id = HERE[track](x, now); if (!id || !out[id]) continue;
    const from = since(track, x), sent = { call: 0, sms: 0, email: 0 }, want = { call: 0, sms: 0, email: 0 };
    x.m.filter(q => q.out && q.t >= from).forEach(q => sent[q.ch]++);
    pace[id].steps.forEach(([t, what]) => { if ((now - from) / 36e5 >= HOURS(t)) want[/call/i.test(what) ? 'call' : /text/i.test(what) ? 'sms' : 'email']++; });
    const main = mainTrack(x), first = main === track, ours = x.m.filter(q => q.out).map(q => +q.t), theirs = x.m.filter(q => !q.out).map(q => +q.t);
    out[id].push({ x, from, sent, first, main: NAMES[main], waiting: theirs.length > 0 && Math.max(...theirs) > Math.max(0, ...ours) && !x.stop, missed: missed(x),
      due: first ? ['call', 'sms', 'email'].filter(k => want[k] > sent[k] && !(k === 'sms' && x.stop) && !(k === 'call' && x.nx)) : [], last: ours.length ? Math.max(...ours) : null });
  }
  Object.values(out).forEach(a => a.sort((p, q) => q.first - p.first || q.waiting - p.waiting || q.due.includes('call') - p.due.includes('call') || q.from - p.from));
  return out;
}
