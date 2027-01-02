import { ROWS, engagedAt, hiding, setHiding, nameOf, shift, tank } from './months-model.mjs?v=2';
import { mover } from './mover.mjs?v=1';
const H = (t, c, ...k) => { const e = document.createElement(t); if (c) e.className = c; e.append(...k.flat().filter(x => x != null && x !== '')); return e; };
const B = (c, run, ...k) => { const b = H('button', c, ...k); b.type = 'button'; b.onclick = run; return b; };
const STAGES = ['New Leads', 'New Leads', 'Under Contract', 'Clear to Close', 'Closed Date'];
const usd = n => n >= 1e6 ? '$' + (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? '$' + Math.round(n / 1e3) + 'K' : '$' + Math.round(n);
const day = d => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const people = (n, one = 'person', many = 'people') => n + ' ' + (n === 1 ? one : many);
// mark(id, month, act, row) keeps a move: 'go' sends them on from that month, 'stay' brings them back to it. open(x) opens that client's file.
export function months(root, { mark, open = () => {}, stage = async () => {}, more, marks = {}, now = () => new Date() }) {
  let P = [], year = +new Date(now()).getFullYear(), at = '', row = -1, note = '', seek = true, hide = hiding(); addEventListener('mb-hide', () => { hide = hiding(); draw(); }); const shown = new Set(['engaged']);
  const put = async (p, month, act, done) => { const id = p.x.id; try { await mark(id, month, act, p.row); const k = marks[id] ||= {}; Object.keys(k).forEach(m => { if (m > month) delete k[m]; }); k[month] = { act, row: p.row }; note = `${p.x.n} is ${done}.`; last.undo = null; } catch (e) { note = e.message || 'That didn’t save. Try again.'; } draw(); };
  const last = { undo: null };
  const where = id => { const t = tank(P, marks, new Date(now())); return t.find(id); };
  // Down is their step, across is their month. Ready and PREPHUB go by what they finished, so nobody is dropped into those by hand.
  const move = async (ids, m, r) => { const back = [], bad = []; let say = '', step2 = '';
    for (const id of ids) { const p = where(id); if (!p) continue; const x = p.x, was = structuredClone(marks[x.id] || null), stg = x.stg;
      try {
        if (r != null && r !== p.row) { if (r < 2 && p.row < 2) bad.push(x.n); else { await stage(x, STAGES[r]); x.stg = STAGES[r]; say = 'to ' + (r < 2 ? 'New Leads' : ROWS[r]); back.push(() => stage(x, stg || 'New Leads').then(() => { x.stg = stg; })); } }
        if (m && m !== p.at && m >= p.came) { const k = marks[x.id] ||= {}; if (m < p.at) { await mark(x.id, m, 'stay', p.row); Object.keys(k).forEach(q => { if (q > m) delete k[q]; }); k[m] = { act: 'stay', row: p.row }; } else for (let q = p.at; q < m; q = shift(q, 1)) { await mark(x.id, q, 'go', p.row); k[q] = { act: 'go', row: p.row }; } step2 = 'to ' + nameOf(m, 1); back.push(async () => { await mark(x.id, null, 'reset', was); was ? marks[x.id] = was : delete marks[x.id]; }); }
      } catch (e) { note = e.message || 'That didn’t save. Try again.'; last.undo = null; return draw(); } }
    const moved = ids.length - bad.length; note = back.length ? (moved === 1 ? where(ids.find(i => !bad.includes(where(i)?.x.n)))?.x.n + ' moved ' : moved + ' people moved ') + [say, step2].filter(Boolean).join(' and ') + '.' + (say ? ' It saves in 10 seconds.' : '') : bad.length ? 'They move to Ready to work by themselves when they finish what’s missing.' : 'They’re already there.'; last.undo = back.length ? back : null; draw(); };
  const undo = async () => { try { for (const f of last.undo.reverse()) await f(); note = 'Put back.'; } catch (e) { note = e.message || 'That didn’t save. Try again.'; } last.undo = null; draw(); };
  const M = mover({ more, name: id => where(id)?.x.n || 'this person', move, changed: () => draw(), places: ids => { const p = where(ids[0]), t = tank(P, marks, new Date(now())).today, m = p?.at || t; return [['Under Contract', '|2'], ['Clear to Close', '|3'], ['Closed', '|4'], ...(ids.some(i => where(i)?.row >= 2) ? [['New Leads', '|1']] : []), ...(p?.path.length > 1 ? [['← ' + nameOf(shift(m, -1), 1), shift(m, -1) + '|']] : []), [nameOf(shift(m, 1), 1) + ' →', shift(m, 1) + '|']]; } });
  const fwd = (p, m, o) => B('mt-go' + (o ? ' o' : ''), () => put(p, m, 'go', 'in ' + nameOf(shift(m, 1), 1) + ' now'), nameOf(shift(m, 1), 1) + ' →');
  const rev = (p, m) => B('mt-go o', () => put(p, m, 'stay', 'back in ' + nameOf(m, 1)), '← ' + nameOf(m, 1));
  const line = (p, m) => { const x = p.x, did = engagedAt(x).sort((a, b) => b - a)[0]; const pk = p.state === 'moved' ? [H('span')] : [M.grip(x.id)]; return H('div', 'mt-p', ...pk,
    B('mt-n', () => open(x), H('strong', '', x.n), H('em', '', x.city || 'No city')), H('span', '', H('b', '', p.carried ? nameOf(p.came) + ' ' + day(x.t).split(' ')[1] : day(x.t)), 'came in'), H('span', '', H('b', '', ROWS[p.row]), 'where they are'), H('span', '', H('b', '', (x.sc ?? 0) + '%'), 'ready'), H('span', '', H('b', '', x.hp ? usd(x.hp) : 'Not set'), 'home price'), H('span', '', H('b', '', did ? day(did) : 'Nothing yet'), 'last thing they did'),
    H('span', 'mt-do', p.state === 'moved' ? [H('b', '', 'Went to ' + nameOf(p.to, 1)), rev(p, m)] : p.state === 'closed' ? H('b', '', 'Closed here') : [p.carried ? rev(p, shift(m, -1)) : null, fwd(p, m, 1)])); };
  const group = (k, title, sub, list, m) => { if (!list.length) return null; const on = shown.has(k), head = B('mt-gh', () => { on ? shown.delete(k) : shown.add(k); draw(); }, H('i', '', on ? '−' : '+'), H('strong', '', title), H('b', '', list.length), H('em', '', sub)); head.setAttribute('aria-expanded', on);
    return H('section', 'mt-g', H('div', 'mt-gt', head), on ? H('div', 'mt-l', ...list.map(p => line(p, m))) : null); };
  // A white card that opens and closes, the same as New Leads and Under Contract. This month is open at first; the months are closed.
  const opened = new Set(['now']);
  const card = (k, title, count, body) => { const on = opened.has(k), flip = () => { opened.has(k) ? opened.delete(k) : opened.add(k); if (k === 'all') seek = true; draw(); }, b = B('mt-hb', flip, H('strong', '', title), count == null ? null : H('span', '', count)), sign = H('i', 'mt-i'), h = B('mt-go' + (hide ? ' o' : ''), () => setHiding(!hide), hide ? 'Show everyone' : 'Hide not engaged'), hd = H('div', 'mt-hd', b, h, sign);
    b.setAttribute('aria-expanded', on); h.setAttribute('aria-pressed', hide); hd.onclick = e => { if (!e.target.closest('button')) flip(); }; return H('section', 'mt-card', hd, on ? H('div', 'mt', ...body().flat().filter(Boolean)) : null); };
  // One month's numbers and people. k keeps each card's lists open on their own.
  const month = (t, m, r, k) => {
    const s = t.sum(m), past = m < t.today, next = nameOf(shift(m, 1), 1), prev = nameOf(shift(m, -1), 1), inRow = p => r < 0 || p.row === r, by = q => s.all.filter(p => p.state === q && inRow(p)).sort((a, b) => b.row - a.row || b.x.t - a.x.t), tile = (v, l) => H('div', 'mt-t', H('b', '', v), H('span', '', l)), off = s.all.filter(p => ['quiet', 'stayed'].includes(p.state)).length;
    return [hide && off ? H('p', 'mt-off', people(off) + ' in ' + nameOf(m, 1) + ' hidden. Nothing is deleted, and the numbers still count them.') : null, H('p', 'mt-auto', past ? 'Engaged people, Under Contract and Clear to Close went on to ' + next + ' by themselves.' : m === t.today ? 'On ' + next + ' 1, engaged people, Under Contract and Clear to Close go on by themselves.' : 'People land here by themselves when ' + prev + ' ends.'),
      H('div', 'mt-ts', tile(s.came, 'Came in'), tile(s.carried, 'Carried in'), tile(s.engaged, 'Engaged'), tile(s.moved, 'Moved on'), tile(s.closed, 'Closed'), tile(s.stayed, past ? 'Stayed (archive)' : 'Quiet so far'), tile(usd(s.volume), 'Closed volume'), tile(usd(s.volume * .05), 'Revenue')),
      past ? null : group(k + 'engaged', 'Engaged', 'They did something themselves, or they are Under Contract or further.', by('engaged'), m), group(k + 'carried', 'Came over from ' + prev, 'Engaged last month, nothing yet this month.', by('carried'), m),
      hide ? null : group(k + 'quiet', past ? 'Stayed in ' + nameOf(m, 1) : 'Quiet so far', past ? 'Archived with their month, for archive nurturing later.' : 'They stay in the tank all month.', by(past ? 'stayed' : 'quiet'), m), group(k + 'moved', 'Moved on', 'Still counted here, so the month stays true.', by('moved'), m), group(k + 'closed', 'Closed', 'They stay in this month for good.', by('closed'), m),
      s.all.some(inRow) ? null : H('p', 'mt-none', r >= 0 ? 'Nobody here this month.' : m > t.today ? 'Nobody here yet.' : 'No leads came in this month.')];
  };
  const all = t => {
    const ms = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`), S = Object.fromEntries(ms.map(m => [m, t.sum(m)]));
    // Hiding also closes up months and steps with nobody left in them.
    const live = m => S[m].lit.some(Boolean) || S[m].gone.some(Boolean), cols = hide ? ms.filter(m => live(m) || m === at || m === t.today) : ms, steps = ROWS.map((l, r) => [l, r]).filter(([, r]) => !hide || ms.some(m => S[m].lit[r] || S[m].gone[r]));
    const turn = n => { year += n; at = year === +t.today.slice(0, 4) ? t.today : `${year}-${n < 0 ? '12' : '01'}`; row = -1; seek = true; draw(); };
    const pick = (m, r) => { at = m; row = r; if (r >= 0) ['engaged', 'carried', 'quiet', 'moved', 'closed'].forEach(k => shown.add('all' + k)); draw(); };
    const grid = H('div', 'mt-grid', H('span', 'mt-c', ''), ...cols.map(m => B('mt-m' + (m === at ? ' on' : '') + (m === t.today ? ' now' : ''), () => pick(m, -1), H('strong', '', nameOf(m)), H('em', '', m === t.today ? 'This month' : S[m].came + S[m].carried ? people(S[m].came + S[m].carried) : ' '))),
      ...steps.flatMap(([l, r]) => [H('span', 'mt-r', l), ...cols.map(m => { const n = (hide ? S[m].lit : S[m].rows)[r], g = S[m].gone[r], c = B('mt-x' + (m === at ? ' on' : '') + (m === at && row === r ? ' pick' : '') + (r === 4 && n ? ' won' : ''), () => pick(m, row === r && m === at ? -1 : r), n ? H('b', '', n) : g ? '' : H('u'), n ? H('em', '', n === 1 ? 'person' : 'people') : null, g ? H('em', '', g + ' moved →') : null); c.dataset.drop = m + '|' + r; c.setAttribute('aria-label', `${nameOf(m, 1)}, ${l}: ${n} here, ${g} moved on`); return c; })]));
    grid.style.setProperty('--n', cols.length);
    // This month's people are in the card above, so they only show here when a step is picked.
    return [H('div', 'mt-top', B('mt-y', () => turn(-1), '‹ ' + (year - 1)), H('strong', '', year), B('mt-y', () => turn(1), (year + 1) + ' ›')), grid, ...(at === t.today && row < 0 ? [] : [H('div', 'mt-h', H('h3', '', nameOf(at, 1) + ' ' + at.slice(0, 4) + (row >= 0 ? ': ' + ROWS[row] : '')), row >= 0 ? B('mt-u', () => pick(at, -1), 'All steps') : null), ...month(t, at, row, 'all')])];
  };
  function draw() {
    const t = tank(P, marks, new Date(now())), now_ = t.sum(t.today), n = a => a.reduce((x, y) => x + y, 0), keep = root.querySelector('.mt-grid')?.scrollLeft; at ||= t.today;
    root.replaceChildren(...[note ? H('p', 'mt-say', note, last.undo ? B('mt-u', undo, 'Undo') : null) : null, card('now', nameOf(t.today, 1) + ' ' + t.today.slice(0, 4), n(hide ? now_.lit : now_.rows), () => month(t, t.today, -1, '')), card('all', 'Month by month', null, () => all(t))].filter(Boolean));
    const g = root.querySelector('.mt-grid'), on = g?.querySelector('.mt-m.on'); if (!g) return; g.scrollLeft = keep || 0; if (on && g.clientWidth) { if (seek || on.offsetLeft < g.scrollLeft + 130 || on.offsetLeft + on.offsetWidth > g.scrollLeft + g.clientWidth) g.scrollLeft = on.offsetLeft - g.clientWidth / 2; seek = false; }
  }
  return { move: M, set: (list, mk) => { P = list; if (mk) marks = mk; draw(); }, go: m => { opened.add('all'); at = m; year = +m.slice(0, 4); row = -1; seek = true; draw(); } };
}
