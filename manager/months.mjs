import { ROWS, engagedAt, nameOf, shift, tank } from './months-model.mjs';
const H = (t, c, ...k) => { const e = document.createElement(t); if (c) e.className = c; e.append(...k.flat().filter(x => x != null && x !== '')); return e; };
const B = (c, run, ...k) => { const b = H('button', c, ...k); b.type = 'button'; b.onclick = run; return b; };
const usd = n => n >= 1e6 ? '$' + (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? '$' + Math.round(n / 1e3) + 'K' : '$' + Math.round(n);
const day = d => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const people = (n, one = 'person', many = 'people') => n + ' ' + (n === 1 ? one : many);
// save(ids, to, row) keeps a move; back(ids) takes the last one off. open(x) opens that client's file.
export function months(root, { save, back, open = () => {}, moves = {}, now = () => new Date() }) {
  let P = [], year = +new Date(now()).getFullYear(), at = '', row = -1, last = null, note = '', seek = true, hide = false; try { hide = localStorage.getItem('mt-hide') === '1'; } catch { /* Shows everyone. */ } const shown = new Set(['ready']);
  const place = (ids, to, r) => ids.forEach(i => { (moves[i] ||= []).push({ to, row: r }); });
  const go = async list => { const was = list.map(p => [p.x.ids || [p.x.id], shift(p.at, 1), p.row]); try { for (const [ids, to, r] of was) { await save(ids, to, r); place(ids, to, r); } last = was; note = was.length === 1 ? `${list[0].x.n} moved to ${nameOf(was[0][1], 1)}.` : `${was.length} people moved to ${nameOf(was[0][1], 1)}.`; } catch (e) { note = e.message || 'That didn’t save. Try again.'; } draw(); };
  const undo = async () => { try { for (const [ids] of last) { await back(ids); ids.forEach(i => { moves[i].pop(); if (!moves[i].length) delete moves[i]; }); } note = 'Put back.'; last = null; } catch (e) { note = e.message || 'That didn’t save. Try again.'; } draw(); };
  const line = (p, m) => { const x = p.x, did = engagedAt(x).sort((a, b) => b - a)[0]; return H('div', 'mt-p',
    B('mt-n', () => open(x), H('strong', '', x.n), H('em', '', x.city || 'No city')), H('span', '', H('b', '', p.carried ? nameOf(p.came) + ' ' + day(x.t).split(' ')[1] : day(x.t)), 'came in'), H('span', '', H('b', '', ROWS[p.row]), 'where they are'), H('span', '', H('b', '', (x.sc ?? 0) + '%'), 'ready'), H('span', '', H('b', '', x.hp ? usd(x.hp) : 'Not set'), 'home price'), H('span', '', H('b', '', did ? day(did) : 'Nothing yet'), 'last thing they did'),
    p.state === 'moved' ? H('span', 'mt-to', '→ ' + nameOf(p.to, 1)) : p.state === 'closed' ? H('span', 'mt-to', 'Closed here') : B('mt-go' + (p.hot ? '' : ' o'), () => go([p]), 'Move to ' + nameOf(shift(m, 1)) + ' →')); };
  const group = (k, title, sub, list, m, all) => { if (!list.length) return null; const on = shown.has(k), head = B('mt-gh', () => { on ? shown.delete(k) : shown.add(k); draw(); }, H('i', '', on ? '−' : '+'), H('strong', '', title), H('b', '', list.length), H('em', '', sub)); head.setAttribute('aria-expanded', on);
    return H('section', 'mt-g', H('div', 'mt-gt', head, all), on ? H('div', 'mt-l', ...list.map(p => line(p, m))) : null); };
  function draw() {
    const t = tank(P, moves, new Date(now())); at ||= t.today;
    const ms = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`), S = Object.fromEntries(ms.map(m => [m, t.sum(m)])), s = S[at] || t.sum(at), keep = root.querySelector('.mt-grid')?.scrollLeft;
    // Hiding also closes up months and steps with nobody left in them.
    const live = m => S[m].lit.some(Boolean) || S[m].gone.some(Boolean), cols = hide ? ms.filter(m => live(m) || m === at || m === t.today) : ms, steps = ROWS.map((l, r) => [l, r]).filter(([, r]) => !hide || ms.some(m => S[m].lit[r] || S[m].gone[r]));
    const turn = n => { year += n; at = year === +t.today.slice(0, 4) ? t.today : `${year}-${n < 0 ? '12' : '01'}`; row = -1; seek = true; draw(); };
    const pick = (m, r) => { at = m; row = r; draw(); };
    const grid = H('div', 'mt-grid', H('span', 'mt-c', ''), ...cols.map(m => B('mt-m' + (m === at ? ' on' : '') + (m === t.today ? ' now' : ''), () => pick(m, -1), H('strong', '', nameOf(m)), H('em', '', m === t.today ? 'This month' : S[m].came + S[m].carried ? people(S[m].came + S[m].carried) : ' '))),
      ...steps.flatMap(([l, r]) => [H('span', 'mt-r', l), ...cols.map(m => { const n = (hide ? S[m].lit : S[m].rows)[r], g = S[m].gone[r], c = B('mt-x' + (m === at ? ' on' : '') + (m === at && row === r ? ' pick' : '') + (r === 4 && n ? ' won' : ''), () => pick(m, row === r && m === at ? -1 : r), n ? H('b', '', n) : g ? '' : H('u'), g ? H('em', '', g + ' moved →') : null); c.setAttribute('aria-label', `${nameOf(m, 1)}, ${l}: ${n} here, ${g} moved on`); return c; })]));
    grid.style.setProperty('--n', cols.length);
    const inRow = p => row < 0 || p.row === row, past = at < t.today, next = nameOf(shift(at, 1), 1), by = k => s.all.filter(p => p.state === k && inRow(p)).sort((a, b) => b.row - a.row || b.x.t - a.x.t), ready = by('engaged');
    const off = s.all.filter(p => ['quiet', 'stayed'].includes(p.state)).length, flip = B('mt-go' + (hide ? ' o' : ''), () => { hide = !hide; try { localStorage.setItem('mt-hide', hide ? '1' : '0'); } catch { /* This visit only. */ } draw(); }, hide ? 'Show everyone' : 'Hide not engaged'); flip.setAttribute('aria-pressed', hide);
    const tile = (v, l) => H('div', 'mt-t', H('b', '', v), H('span', '', l));
    root.replaceChildren(...[H('div', 'mt-top', B('mt-y', () => turn(-1), '‹ ' + (year - 1)), H('strong', '', year), B('mt-y', () => turn(1), (year + 1) + ' ›'), flip), hide ? H('p', 'mt-off', people(off) + ' in ' + nameOf(at, 1) + ' hidden. Nothing is deleted, and the numbers below still count them.') : null, grid,
      H('div', 'mt-h', H('h3', '', nameOf(at, 1) + ' ' + at.slice(0, 4) + (row >= 0 ? ': ' + ROWS[row] : '')), row >= 0 ? B('mt-u', () => pick(at, -1), 'All steps') : null, note ? H('p', '', note, last ? B('mt-u', undo, 'Undo') : null) : null),
      H('div', 'mt-ts', tile(s.came, 'Came in'), tile(s.carried, 'Carried in'), tile(s.engaged, 'Engaged'), tile(s.moved, 'Moved on'), tile(s.closed, 'Closed'), tile(s.stayed, past ? 'Stayed (archive)' : 'Quiet so far'), tile(usd(s.volume), 'Closed volume'), tile(usd(s.volume * .025), 'Revenue'))].filter(Boolean),
      ...[group('ready', past ? 'Engaged, ready for ' + next : 'Engaged', past ? 'They did something themselves. Move them on.' : 'They can move to ' + next + ' any time.', ready, at, past && ready.length > 1 ? B('mt-go', () => go(ready), 'Move all ' + ready.length + ' to ' + next + ' →') : null),
        hide ? null : group('quiet', past ? 'Stayed in ' + nameOf(at, 1) : 'Quiet so far', past ? 'Archived with their month, for archive nurturing later.' : 'They stay in the tank all month.', by(past ? 'stayed' : 'quiet'), at), group('moved', 'Moved on', 'Still counted here, so the month stays true.', by('moved'), at), group('closed', 'Closed', 'They stay in this month for good.', by('closed'), at)].filter(Boolean),
      ...(s.all.filter(inRow).length ? [] : [H('p', 'mt-none', row >= 0 ? 'Nobody here this month.' : at > t.today ? 'Empty until you move people into ' + nameOf(at, 1) + '.' : 'No leads came in this month.')]));
    const g = root.querySelector('.mt-grid'), on = g.querySelector('.mt-m.on'); g.scrollLeft = keep || 0; if (on && g.clientWidth) { if (seek || on.offsetLeft < g.scrollLeft + 130 || on.offsetLeft + on.offsetWidth > g.scrollLeft + g.clientWidth) g.scrollLeft = on.offsetLeft - g.clientWidth / 2; seek = false; }
  }
  return { set: (list, mv) => { P = list; if (mv) moves = mv; draw(); } };
}
