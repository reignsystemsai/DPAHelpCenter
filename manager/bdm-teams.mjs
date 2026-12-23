// BDM Teams, top level: Doug, then his five BDM spots. Tapping a BDM opens the same live page that BDM sees in RealtorLeve.
const H = (t, c, ...k) => { const e = document.createElement(t); if (c) e.className = c; k.forEach(x => x != null && e.append(x)); return e; };
const SPOTS = 5, OWNER = 'Douglas Robinson Thompson';
const STEPS = [['Leads', () => true], ['DPA ready', c => c.ready || c.app || c.appr || c.contract || c.closed], ['Pre-approved', c => c.appr || c.contract || c.closed], ['Closed', c => c.closed]];
const ini = n => n.split(/\s+/).filter(Boolean).map(q => q[0]).filter((q, i, a) => !i || i === a.length - 1).join('').toUpperCase();

export function bdmTeams({ client, top, inTime, redraw }) {
  const call = async (action, body) => {
    const { data } = await client.auth.getSession();
    const r = await fetch('https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/bdm', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (data.session?.access_token || '') }, body: JSON.stringify({ ...body, action }) });
    const j = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(Error(j.error || 'Something went wrong.'), { status: r.status }); return j;
  };
  let boards = null, error = '', asked = 0, busy = false, live = null;
  const box = H('div', 'bt-one'); box.hidden = true;
  const load = async () => {
    if (busy || Date.now() - asked < 15000) return; busy = true; asked = Date.now();
    try {
      const one = await call('board', {}), teams = one.teams || [];
      boards = await Promise.all(teams.map(t => t.id === one.team?.id ? one : call('board', { team: t.id }))); error = '';
    } catch (e) { error = e.message; } finally { busy = false; }
    redraw();
  };
  const close = () => { live?.stop(); live = null; box.replaceChildren(); box.hidden = true; box.previousElementSibling.hidden = false; asked = 0; redraw(); };
  const open = async b => {
    if (!window.BdmBoard) await new Promise((ok, no) => { const q = document.createElement('script'); q.src = '/assets/bdm-board.js?v=10'; q.onload = ok; q.onerror = no; document.head.append(q); });
    live?.stop();
    const back = H('button', 'bt-back', '‹ All BDMs'), host = H('div'); back.type = 'button'; back.onclick = close;
    box.replaceChildren(back, host); box.hidden = false; box.previousElementSibling.hidden = true; window.scrollTo(0, 0);
    // Without a team the server answers with the first one, so the first request always names the BDM that was tapped.
    live = window.BdmBoard.mount(host, { call: (action, body) => call(action, { ...body, team: body?.team || b.team.id }) });
  };
  const num = (n, t) => H('div', n ? '' : 'z', H('b', '', n), H('small', '', t));
  const card = (b, i) => {
    if (!b) return H('div', 'bt-c open', H('strong', '', 'BDM ' + (i + 1)), H('span', '', 'Open spot'));
    const C = (b.clients || []).filter(c => inTime(new Date(c.in))), last = (b.clients || []).at(-1), on = (b.agents || []).filter(a => a.active).length;
    const c = H('button', 'bt-c', H('div', 'bt-w', H('i', '', ini(b.team.name)), H('div', '', H('strong', '', b.team.name), H('span', '', 'BDM ' + (i + 1)))), H('p', '', on + ' of 5 agents active'),
      H('div', 'bt-n', ...STEPS.map(([t, f]) => num(C.filter(f).length, t))), H('span', '', last ? 'Last lead ' + new Date(last.in).toLocaleDateString([], { month: 'short', day: 'numeric' }) : 'No leads yet'), H('em', '', 'Open ›'));
    c.type = 'button'; c.onclick = () => open(b).catch(() => { error = 'That page could not open. Please try again.'; redraw(); }); return c;
  };
  return {
    box, close, isOpen: () => !box.hidden,
    page() {
      load();
      if (!boards) return [H('div', 'card', H('p', 'note', error || 'Loading your BDMs…'))];
      const all = boards.flatMap(b => b.clients || []).filter(c => inTime(new Date(c.in))), n = Math.max(SPOTS, boards.length), lines = H('div', 'bt-l');
      boards.forEach((b, i) => { const d = H('i'); d.style.setProperty('--x', (i + .5) / n * 100 + '%'); d.style.animationDelay = i * .6 + 's'; lines.append(d); });
      lines.style.setProperty('--e', 50 / n + '%');
      const row = H('div', 'bt-r', ...Array.from({ length: n }, (_, i) => card(boards[i], i))); row.style.setProperty('--n', n);
      return [H('div', 'card cv-hero bt', top(), error ? H('p', 'note bad', error) : null,
        H('div', 'bt-top', H('div', 'bt-h' + (all.length ? '' : ' z'), H('b', '', all.length)), H('div', '', H('strong', '', OWNER), H('span', '', boards.length + ' of ' + SPOTS + ' BDMs · ' + all.length + (all.length === 1 ? ' lead' : ' leads') + ' from every team'))),
        lines, row)];
    },
  };
}
