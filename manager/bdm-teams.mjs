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
  // Doug's page keeps itself current while it is on screen, like the BDM's own page does.
  setInterval(() => { if (!document.hidden && box.hidden && boards && box.closest('.view')?.classList.contains('active')) { asked = 0; load(); } }, 15000);
  let was = '';
  const load = async () => {
    if (busy || Date.now() - asked < 15000) return; busy = true; asked = Date.now();
    try {
      const one = await call('board', {}), teams = one.teams || [];
      boards = await Promise.all(teams.map(t => t.id === one.team?.id ? one : call('board', { team: t.id }))); error = '';
    } catch (e) { error = e.message; } finally { busy = false; }
    const is = JSON.stringify(boards) + error; if (is === was) return; was = is; redraw();
  };
  const close = () => { live?.stop(); live = null; box.replaceChildren(); box.hidden = true; box.previousElementSibling.hidden = false; asked = 0; was = ''; redraw(); };
  const open = async b => {
    if (!window.BdmBoard) await new Promise((ok, no) => { const q = document.createElement('script'); q.src = '/assets/bdm-board.js?v=11'; q.onload = ok; q.onerror = no; document.head.append(q); });
    live?.stop();
    const back = H('button', 'bt-back', '‹ All BDMs'), host = H('div'); back.type = 'button'; back.onclick = close;
    box.replaceChildren(back, host); box.hidden = false; box.previousElementSibling.hidden = true; window.scrollTo(0, 0);
    // Without a team the server answers with the first one, so the first request always names the BDM that was tapped.
    live = window.BdmBoard.mount(host, { call: (action, body) => call(action, { ...body, team: body?.team || b.team.id }) });
  };
  const active = b => (b.agents || []).filter(a => a.active).length, stat = (l, v) => H('div', '', H('b', '', v), H('small', '', l));
  const line = (t, n, of) => { const u = H('u'); u.dataset.w = of ? Math.round(n / of * 100) : 0; return H('div', 'cv-l', H('span', '', t), H('b', '', n), H('i', 'mt', u)); };
  const quit = b => (b.started || []).filter(c => inTime(new Date(c.in))).length; // gave their details on the link, never finished
  // One BDM, drawn with the same circle, label and panel every other page in the Manager uses.
  const spot = (b, i) => {
    if (!b) return H('div', 'cv-s bt-s free', H('b', 'cv-n', i + 1), H('strong', '', 'BDM ' + (i + 1)), H('em', '', 'Open spot'), H('div', 'cv-x', ...['Leads', 'Didn’t finish', ...STEPS.slice(1).map(q => q[0])].map(t => H('div', 'cv-l', H('span', '', t), H('b', '', '–'), H('i', 'mt', H('u'))))));
    const C = (b.clients || []).filter(c => inTime(new Date(c.in)));
    const e = H('button', 'cv-s bt-s', H('b', 'cv-n', ini(b.team.name)), H('strong', '', b.team.name), H('em', '', active(b) + ' of 5 agents active'), H('div', 'cv-x', ...STEPS.flatMap(([t, f], n) => [line(t, C.filter(f).length, C.length), n ? null : line('Didn’t finish', quit(b), C.length + quit(b))]), H('span', 'bt-go', 'Open ›')));
    e.type = 'button'; e.setAttribute('aria-label', 'Open ' + b.team.name); e.onclick = () => open(b).catch(() => { error = 'That page could not open. Please try again.'; redraw(); }); return e;
  };
  // Soft curves from Doug to each spot, with a light running to every BDM who is in place.
  const branches = () => {
    const el = H('div', 'bt-w'); el.setAttribute('aria-hidden', 'true');
    new ResizeObserver(() => {
      const W = el.clientWidth, h = el.clientHeight; if (!W) return;
      const d = Array.from({ length: SPOTS }, (_, i) => { const x = (W - 32) / 5 * (i + .5) + i * 8; return `M${W / 2} 0C${W / 2} ${h * .62} ${x} ${h * .38} ${x} ${h}`; });
      el.innerHTML = `<svg width="${W}" height="${h}" viewBox="0 0 ${W} ${h}" fill="none">${d.map(p => `<path d="${p}" stroke="#DFE6F2" stroke-width="4" stroke-linecap="round"/>`).join('')}${boards.slice(0, SPOTS).map((b, i) => `<circle class="bt-d" r="5.5" fill="#D22630"><animateMotion dur="3.6s" begin="${i * .7}s" repeatCount="indefinite" calcMode="spline" keyTimes="0;1" keySplines=".45 0 .55 1" path="${d[i]}"/></circle>`).join('')}</svg>`;
    }).observe(el);
    return el;
  };
  return {
    box, close, isOpen: () => !box.hidden,
    page() {
      load();
      if (!boards) return [H('div', 'card', H('p', 'note', error || 'Loading your BDMs…'))];
      const all = boards.flatMap(b => b.clients || []).filter(c => inTime(new Date(c.in))), n = Math.max(SPOTS, Math.ceil(boards.length / SPOTS) * SPOTS), left = boards.reduce((t, b) => t + quit(b), 0);
      return [H('div', 'card cv-hero bt', top(), error ? H('p', 'note bad', error) : null,
        H('div', 'cv-s bt-me' + (all.length ? '' : ' z'), H('b', 'cv-n', all.length), H('strong', '', OWNER), H('em', '', 'Leads from every BDM' + (left ? ' · ' + left + ' started, didn’t finish' : ''))), branches(),
        H('div', 'bt-r', ...Array.from({ length: n }, (_, i) => spot(boards[i], i))),
        H('div', 'cv-strip', stat('BDMs of ' + n, boards.length), stat('Active agents', boards.reduce((t, b) => t + active(b), 0)), ...STEPS.map(([t, f]) => stat(t, all.filter(f).length))))];
    },
  };
}
