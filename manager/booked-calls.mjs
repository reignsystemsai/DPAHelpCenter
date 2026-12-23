// Booked calls: who is booked, when, and who is making the call. One calendar per hub, Day / Week / Month, all in New York time.
const TZ = 'America/New_York';
const H = (t, c, ...k) => { const e = document.createElement(t); if (c) e.className = c; k.forEach(x => x != null && e.append(x)); return e; };
const dayKey = d => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const clock = d => new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' }).format(d);
// Calendar days are plain YYYY-MM-DD, read at noon UTC so no time change can move them.
const noon = k => new Date(k + 'T12:00:00Z'), add = (k, n) => { const d = noon(k); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const say = (k, o) => noon(k).toLocaleDateString('en-US', { timeZone: 'UTC', ...o });
const monday = k => add(k, -((noon(k).getUTCDay() + 6) % 7));
const RED = '#D22630', NAVY = '#021124', GREEN = '#1F8A5B', BLUE = '#2B9BD7';

export const statusOf = (c, now = Date.now()) => {
  const past = Date.parse(c.at) <= now, late = now - Date.parse(c.at) > 30 * 60000;
  if (c.kind === 'unassigned') return ['No one assigned', RED];
  if (c.kind === 'callback') return c.done ? ['Callback done', GREEN] : ['Callback', NAVY];
  if (!past) return ['Coming up', RED];
  if (c.talked) return ['Talked', GREEN];
  if (c.picked) return ['Marked picked up', BLUE];
  if (c.called) return ['Called, no answer', BLUE];
  return late ? ['No call logged', RED] : ['Due now', RED];
};
export const spanOf = (view, k) => {
  if (view === 'Day') return [k];
  const from = view === 'Week' ? monday(k) : monday(k.slice(0, 8) + '01'), out = [];
  if (view === 'Week') { for (let i = 0; i < 7; i++) out.push(add(from, i)); return out; }
  for (let d = from; d.slice(0, 7) <= k.slice(0, 7) || out.length % 7; d = add(d, 1)) out.push(d);
  return out;
};

const S = {};
export function bookedCalls(hub, calls, redraw) {
  const today = dayKey(new Date()), s = S[hub] ||= { view: 'Week', at: null }, at = s.at || today, days = spanOf(s.view, at), inMonth = d => s.view !== 'Month' || d.slice(0, 7) === at.slice(0, 7);
  const by = new Map(days.map(d => [d, []])); calls.forEach(c => { by.get(dayKey(new Date(c.at)))?.push(c); });
  const shown = days.filter(inMonth).flatMap(d => by.get(d)), booked = shown.filter(c => c.kind === 'booked'), of = t => booked.filter(c => statusOf(c)[0] === t).length;
  const who = new Map(), backs = shown.filter(c => c.kind === 'callback').length; booked.forEach(c => who.set(c.agent || 'No name', (who.get(c.agent || 'No name') || 0) + 1));
  const go = (view, k) => { s.view = view; s.at = k === today ? null : k; redraw(); };
  const button = (c, t, f) => { const b = H('button', c, t); b.type = 'button'; b.onclick = f; return b; };
  const step = n => { if (s.view !== 'Month') return add(at, n * (s.view === 'Week' ? 7 : 1)); const d = noon(at.slice(0, 8) + '01'); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 10); };
  const back = button('bc-a', '‹', () => go(s.view, step(-1))), on = button('bc-a', '›', () => go(s.view, step(1))); back.setAttribute('aria-label', 'Back'); on.setAttribute('aria-label', 'Forward');
  const md = { month: 'short', day: 'numeric' }, title = s.view === 'Day' ? say(at, { weekday: 'long', month: 'long', day: 'numeric' }) : s.view === 'Month' ? say(at, { month: 'long', year: 'numeric' }) : say(days[0], md) + ' – ' + say(days[6], md);
  const dot = c => { const [t, col] = statusOf(c), e = H('em', '', H('i'), t + (c.agent ? ' · ' + c.agent.split(' ')[0] : '')); e.firstChild.style.background = col; return e; };
  const tile = (n, t, red) => n ? H('span', red ? 'red' : '', H('b', '', n), t) : null;
  const cell = d => {
    const l = by.get(d), box = H('div', 'bc-d' + (d === today ? ' now' : '') + (inMonth(d) ? '' : ' out')), max = s.view === 'Month' ? 3 : 99;
    box.append(button('bc-h', H('span', '', say(d, { weekday: 'short' })), () => go('Day', d))); box.firstChild.append(H('b', '', +d.slice(8))); box.firstChild.setAttribute('aria-label', say(d, { weekday: 'long', month: 'long', day: 'numeric' }) + ', ' + l.length + ' calls');
    l.slice(0, max).forEach(c => box.append(s.view === 'Month' ? H('div', 'bc-m', clock(new Date(c.at)), ' ', H('b', '', c.name)) : H('div', 'bc-c', clock(new Date(c.at)), H('b', '', c.name || 'No name'), dot(c))));
    if (l.length > max) box.append(button('bc-more', '+' + (l.length - max) + ' more', () => go('Day', d)));
    return box;
  };
  const line = c => { const p = String(c.phone || '').replace(/\D/g, '').slice(-10), a = H('a', '', p.length === 10 ? '(' + p.slice(0, 3) + ') ' + p.slice(3, 6) + '-' + p.slice(6) : 'No phone'); if (p.length === 10) a.href = 'tel:+1' + p;
    return H('div', 'bc-l', H('div', '', clock(new Date(c.at))), H('strong', '', c.name || 'No name'), H('div', '', a), H('div', '', c.city || '—'), dot(c)); };
  const body = s.view === 'Day' ? H('div', 'bc-day', ...(by.get(at).length ? by.get(at).map(line) : [H('p', 'note', 'No calls this day.')])) : H('div', 'bc-g' + (s.view === 'Week' ? ' wk' : ''), ...days.map(cell));
  const people = [...who].sort((a, b) => b[1] - a[1]).map(q => q.join(' ')).join(', ');
  // The page wraps this in its own closed section, so the count and the names show before it is opened.
  return { count: booked.length, note: title + (people ? ' · ' + people : ''), body: H('div', 'bc', H('div', 'bc-top', H('div', 'bc-v', ...['Day', 'Week', 'Month'].map(v => button(v === s.view ? 'on' : '', v, () => go(v, at)))), H('div', 'bc-n', back, button('bc-a', 'Today', () => go(s.view, today)), on)),
    H('div', 'bc-s', tile(of('Coming up') + of('Due now'), 'coming up'), tile(of('Talked'), 'talked'), tile(of('Marked picked up'), 'marked picked up, no connected call logged'), tile(of('Called, no answer'), 'called, no answer'), tile(of('No call logged'), 'no call logged', 1), tile(backs, backs === 1 ? 'callback' : 'callbacks'), tile(shown.filter(c => c.kind === 'unassigned').length, 'no one assigned', 1)),
    H('div', 'bc-w', body)) };
}
