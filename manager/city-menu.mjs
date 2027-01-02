// Florida, with a plus that opens the cities people are really from: how many came in and how many responded. Biggest first, so the cities that grow rise to the top.
const H = (t, c, ...k) => { const e = document.createElement(t); if (c) e.className = c; e.append(...k.filter(q => q != null)); return e; };
const key = s => String(s || '').toLowerCase().replace(/^debart$/, 'debary').replace(/\bsaint\b/g, 'st').replace(/[^a-z]/g, '');
let no = 0, open = false;
export const cityOpen = () => open;
export function tally(people, did) {
  const by = new Map(); people.forEach(x => { const k = key(x.city), q = by.get(k) || by.set(k, { v: 'c:' + (x.city || ''), n: x.city || 'No city yet', k, came: 0, did: 0 }).get(k); q.came++; if (did(x)) q.did++; });
  return [...by.values()].sort((a, b) => !a.k - !b.k || b.came - a.came || b.did - a.did || a.n.localeCompare(b.n));
}
// loc is 'All Florida' or 'c:City'. set(loc) picks one. did(x) says whether that person did something themselves.
export function cityMenu(people, { loc, set, did }) {
  const rows = tally(people, did), here = loc.startsWith('c:') ? rows.find(q => q.k === key(loc.slice(2))) || { v: loc, n: loc.slice(2) || 'No city yet', came: 0, did: 0 } : null, all = { v: 'All Florida', n: 'Florida', came: people.length, did: rows.reduce((n, q) => n + q.did, 0) };
  const box = H('div', 'city-l'), now = here || all, b = H('button', 'city-b', `${now.n} (${now.came})`, H('i', 'city-i')); b.type = 'button'; b.setAttribute('aria-label', 'City: ' + now.n); b.setAttribute('aria-expanded', 'false');
  const row = q => { const e = H('button', q.v === now.v ? 'on' : '', H('strong', '', q.n), H('b', '', q.came), H('span', '', q.came ? `${q.did} (${Math.round(q.did / q.came * 100)}%)` : '–')); e.type = 'button'; e.onclick = () => { box.hidePopover(); open = false; b.blur(); set(q.v); }; return e; };
  box.popover = 'auto'; box.id = 'city' + ++no; box.append(H('div', 'city-h', H('span', '', 'City'), H('span', '', 'Came in'), H('span', '', 'Responded')), row(all), ...rows.map(row)); if (!rows.length) box.append(H('p', 'note', 'Nobody came in on these days. Pick more days.'));
  box.addEventListener('toggle', e => { open = e.newState === 'open'; b.setAttribute('aria-expanded', open); }); b.popoverTargetElement = box;
  box.addEventListener('beforetoggle', e => { if (e.newState !== 'open') return; const r = b.getBoundingClientRect(), w = Math.min(430, innerWidth - 24); box.style.width = w + 'px'; box.style.left = Math.max(12, Math.min(r.left, innerWidth - w - 12)) + 'px'; box.style.top = r.bottom + 8 + 'px'; box.style.maxHeight = Math.max(260, innerHeight - r.bottom - 24) + 'px'; });
  return H('div', 'city', b, box);
}
