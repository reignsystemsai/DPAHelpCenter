// @ts-nocheck
// The smart route: the shortest order to see several homes, from where the buyer starts to where they need to end up.
const R = 3958.8, rad = (d) => (d * Math.PI) / 180, HOUR = 36e5;
// Straight-line miles, stretched for real streets. Good for ordering stops; the maps app gives the exact drive.
export const miles = (a, b) => { const x = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2; return 2 * R * Math.asin(Math.min(1, Math.sqrt(x))) * 1.3; };
export const minutes = (m) => (m < 0.05 ? 0 : Math.ceil((m / (m > 12 ? 40 : 24) * 60 + 3) / 5) * 5);
export const length = (o, S, E) => { let t = 0, p = S; for (const h of o) { if (p) t += miles(p, h); p = h; } return E && p ? t + miles(p, E) : t; };
export function best(homes, S, E) {
  let top = homes, low = length(homes, S, E); const go = (done, left, t, p) => { if (t >= low) return; if (!left.length) { const x = E ? t + miles(p, E) : t; if (x < low - 1e-9) { low = x; top = done; } return; } left.forEach((h, i) => go([...done, h], left.filter((_, k) => k !== i), p ? t + miles(p, h) : t, h)); };
  go([], homes, 0, S || null); return { order: top, miles: low };
}
// Showing times start on the hour. Each home gets half an hour, then the drive, then the next open hour.
export function clock(order, first) { const at = [first]; for (let i = 1; i < order.length; i++) at.push(Math.ceil((at[i - 1] + 18e5 + minutes(miles(order[i - 1], order[i])) * 6e4) / HOUR) * HOUR); return at; }
// First agent who is open for the whole trip, soonest finish first.
export function fit(order, people, ok, day = () => 0) {
  let win = null; people.forEach((open, i) => { const set = new Set(open); for (const t of open) { if (!ok(t)) continue; const at = clock(order, t); if (at.every((x) => set.has(x)) && ok(at[at.length - 1], true) && day(at[0]) === day(at[at.length - 1]) && (!win || at[at.length - 1] < win.at[win.at.length - 1])) win = { i, at }; } }); return win;
}
// A listing office approved a different time. Keep what's set, and fit the rest around it with the least driving and the fewest changes.
// Anything that can't fit that day comes back in left.
export function rework(stops, open, S, E) {
  const set = stops.filter((x) => x.fixed).sort((a, b) => a.fixed - b.fixed), flex = stops.filter((x) => !x.fixed), hours = [...open].sort((a, b) => a - b), need = (p, t, h) => (p ? t + 18e5 + minutes(miles(p, h)) * 6e4 : 0); let top = null;
  const go = (p, t, left, k, out, cost) => {
    if (top && cost >= top.cost) return;
    if (k === set.length) { const c = cost + left.length * 1000 + (E && p ? miles(p, E) : 0) + (t % 1e12) / 1e12; if (!top || c < top.cost) top = { cost: c, out, left }; }
    else { const f = set[k]; go(f, f.fixed, left, k + 1, [...out, { id: f.id, at: f.fixed, tight: need(p, t, f) > f.fixed }], cost + (p ? miles(p, f) : S ? miles(S, f) : 0)); }
    left.forEach((h, i) => { const at = hours.find((x) => x >= need(p, t, h) && !set.some((f) => f.fixed === x)); if (!at) return; const f = set[k]; if (f && (at >= f.fixed || need(h, at, f) > f.fixed)) return;
      go(h, at, left.filter((_, j) => j !== i), k, [...out, { id: h.id, at }], cost + (p ? miles(p, h) : S ? miles(S, h) : 0) + (at === h.at ? 0 : 0.5)); });
  };
  go(null, 0, flex, 0, [], 0); return { stops: top.out, left: top.left.map((x) => x.id) };
}
