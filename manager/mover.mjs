// Pick people up and put them down: grab one by the handle and drop them on a step or a month, or check several and tap where they go. Works with a mouse and a finger.
const H = (t, c, ...k) => { const e = document.createElement(t); if (c) e.className = c; e.append(...k.flat().filter(x => x != null && x !== '')); return e; };
const B = (c, run, ...k) => { const b = H('button', c, ...k); b.type = 'button'; b.onclick = run; return b; };
// places() -> [[label, 'month|row'], ...]. Either half can be empty. move(ids, month, row) does the move. name(id) is the person's name.
export function mover({ places, move, name, more, changed = () => {} }) {
  const sel = new Set(), tray = H('div', 'mv-tray'); tray.hidden = true; document.body.append(tray);
  const put = (ids, to) => { const [m, r] = to.split('|'); sel.clear(); paint(); move(ids, m, r === '' ? null : +r); };
  const say = ids => ids.length === 1 ? name(ids[0]) : ids.length + ' people';
  const paint = held => {
    document.querySelectorAll('[data-grab]').forEach(g => g.closest('.crm-row,.mt-p')?.classList.toggle('picked', sel.has(g.dataset.grab)));
    const ids = held || [...sel]; tray.hidden = !ids.length; tray.classList.toggle('held', !!held); if (!ids.length) return;
    tray.replaceChildren(H('strong', '', held ? 'Drop ' + say(ids) + ' on' : say(ids) + ' to'), ...places(ids).map(([l, to]) => { const b = B('mv-to', () => put(ids, to), l); b.dataset.drop = to; return b; }), held || !more?.(ids) ? '' : B('mv-x', () => { const q = [...sel]; sel.clear(); paint(); more(q)(); }, 'More'), held ? '' : B('mv-x', () => { sel.clear(); paint(); changed(); }, 'Clear'));
  };
  const under = (x, y) => document.elementFromPoint(x, y)?.closest('[data-drop]');
  const grip = id => { const g = B('mv-grip', null, H('i')); g.title = 'Drag to move, tap to pick'; g.setAttribute('aria-label', 'Grab ' + name(id)); g.dataset.grab = id; return g; };
  // One listener for every handle on the page, so a redraw never loses it.
  document.addEventListener('pointerdown', e => {
    const g = e.target.closest?.('[data-grab]'); if (!g || e.button) return; e.preventDefault(); e.stopPropagation();
    const id = g.dataset.grab, ids = sel.has(id) ? [...sel] : [id], x0 = e.clientX, y0 = e.clientY, ghost = H('div', 'mv-ghost', say(ids)); let on = false, hit = null;
    const go = q => { if (!on && Math.hypot(q.clientX - x0, q.clientY - y0) < 5) return; if (!on) { on = true; document.body.append(ghost); document.body.classList.add('mv-on'); paint(ids); }
      ghost.style.transform = `translate(${q.clientX + 14}px,${q.clientY - 20}px)`; const t = under(q.clientX, q.clientY); if (t !== hit) { hit?.classList.remove('mv-over'); hit = t; hit?.classList.add('mv-over'); }
      if (q.clientY < 90) window.scrollBy(0, -14); else if (q.clientY > innerHeight - 30) window.scrollBy(0, 14); };
    const end = q => { removeEventListener('pointermove', go); removeEventListener('pointerup', end); removeEventListener('pointercancel', end); removeEventListener('keydown', esc); ghost.remove(); document.body.classList.remove('mv-on'); hit?.classList.remove('mv-over'); const to = on && q?.type === 'pointerup' && hit?.dataset.drop; if (to) put(ids, to); else paint(); };
    const esc = q => { if (q.key === 'Escape') end(); };
    addEventListener('pointermove', go); addEventListener('pointerup', end); addEventListener('pointercancel', end); addEventListener('keydown', esc);
  }, true);
  document.addEventListener('click', e => { const g = e.target.closest?.('[data-grab]'); if (!g) return; e.preventDefault(); e.stopPropagation(); const id = g.dataset.grab; sel.has(id) ? sel.delete(id) : sel.add(id); paint(); }, true); // a tap on the dots picks the person, a drag moves them
  return { grip, sel, put, paint: () => paint(), clear: () => { sel.clear(); paint(); } };
}
