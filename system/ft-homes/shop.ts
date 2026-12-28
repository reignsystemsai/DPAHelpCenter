// @ts-nocheck
// The shopping tools: search rules, home details, flood zones, the weekly mortgage rate, alerts, and shopping together.
export const PLUS = "kind,taxes,hoa,year_built,lot,garage,pool,listed_on,opens,cut,cut_at,tour_url,monthly";
const FULL = "tax_year,plans,schools,details,flood,flood_at,first_price";
const pos = (v, top = 1e8) => { const n = Number(v); return Number.isFinite(n) && n > 0 && n < top ? n : 0; };
const SORT = { cheapest: ["price", true], dearest: ["price", false], biggest: ["sqft", false], added: ["added_at", false], monthly: ["monthly", true], listed: ["listed_on", false], cut: ["cut_at", false], built: ["year_built", false] };
export const order = (s) => SORT[s] || ["modified_at", false];

// Where the map is, or the shape they drew. Numbers only.
export function shape(b) {
  const p = (Array.isArray(b.shape) ? b.shape : []).slice(0, 120).map((x) => [Number(x?.[0]), Number(x?.[1])]); if (p.length < 3 || p.some((x) => !(Math.abs(x[0]) <= 90) || !(Math.abs(x[1]) <= 180))) return null;
  return `(${p.map(([a, o]) => `(${o},${a})`).join(",")})`;
}
export function narrow(q, b) {
  const places = (Array.isArray(b.places) ? b.places : String(b.place || "").split(/\s+or\s+/i)).slice(0, 12).map((p) => String(p).slice(0, 80)), or = [];
  for (const p of places) { const name = p.split(",")[0].trim(); if (/^\d{5}$/.test(name)) or.push(`zip.eq.${name}`); else if (name) { const w = name.replace(/[%_\\,()."]/g, " ").trim(); if (w) or.push(`city.ilike."${w}%"`, `address.ilike."%${w}%"`); } }
  if (or.length) q = q.or(or.join(","));
  const st = places.length === 1 ? places[0].split(",")[1]?.trim().slice(0, 2).toUpperCase() : ""; if (/^[A-Z]{2}$/.test(st || "")) q = q.eq("state", st);
  const x = Array.isArray(b.box) && b.box.length === 4 ? b.box.map(Number) : null; if (x && x.every(Number.isFinite)) q = q.gte("lat", x[0]).gte("lng", x[1]).lte("lat", x[2]).lte("lng", x[3]);
  for (const [k, col] of [["max", "price"], ["hoa", "hoa"], ["pay", "monthly"]]) if (pos(b[k])) q = q.lte(col, Math.round(pos(b[k])));
  if (b.hoa === 0 || b.no_hoa === true) q = q.eq("hoa", 0);
  for (const [k, col] of [["min", "price"], ["beds", "beds"], ["baths", "baths"], ["sqft", "sqft"], ["built", "year_built"], ["garage", "garage"], ["lot", "lot"]]) if (pos(b[k])) q = q.gte(col, pos(b[k]));
  if (["House", "Townhome"].includes(b.kind)) q = q.eq("kind", b.kind);
  if (b.pool === true) q = q.eq("pool", true); if (b.open === true) q = q.gt("opens_until", new Date().toISOString()); if (b.cut === true) q = q.gt("cut", 0); if (b.tour === true) q = q.not("tour_url", "is", null);
  if (pos(b.days, 400)) q = q.gte("listed_on", new Date(Date.now() - pos(b.days) * 864e5).toISOString().slice(0, 10));
  for (const w of (Array.isArray(b.words) ? b.words : []).slice(0, 4)) { const say = String(w).toLowerCase(), is = /town ?(ho|villa)/.test(say) ? "Townhome" : /single.?family|^(detached )?houses?$/.test(say) ? "House" : ""; if (is) { q = q.eq("kind", is); continue; } const x = String(w).replace(/[%_\\,()."*]/g, " ").trim().slice(0, 40); if (x) q = q.ilike("about", `%${x}%`); }
  if (Date.parse(b.since) > 0) q = q.gt("added_at", new Date(b.since).toISOString());
  return q;
}
// Only the search settings we know, so nothing odd gets stored.
const KEEP = ["min", "max", "beds", "baths", "sqft", "hoa", "pay", "built", "garage", "lot", "days"];
export function tidy(w) {
  const o = {}; if (!w || typeof w !== "object") return o; for (const k of KEEP) if (pos(w[k])) o[k] = pos(w[k]); for (const k of ["pool", "open", "cut", "tour", "no_hoa"]) if (w[k] === true) o[k] = true;
  if (["House", "Townhome"].includes(w.kind)) o.kind = w.kind; for (const k of ["places", "words"]) if (Array.isArray(w[k])) o[k] = w[k].filter((x) => typeof x === "string" && x.trim()).map((x) => x.trim().slice(0, 80)).slice(0, k === "words" ? 4 : 12);
  if (Array.isArray(w.box) && w.box.length === 4 && w.box.every(Number.isFinite)) o.box = w.box; if (shape(w)) o.shape = w.shape.slice(0, 120); return o;
}
const ids = (x, n = 100) => [...new Set((Array.isArray(x) ? x : []).filter((y) => typeof y === "string" && y.length < 140))].slice(0, n);

export function shop({ db, take, sha, spot, HOME, LETTERS }) {
  const LIST = `${HOME},${PLUS}`;
  const from = (b, o) => { const p = shape(b); return p ? db.rpc("ft_inside", { p }, o?.count ? { count: o.count } : {}).select(LIST + ",status,opens_until,added_at,modified_at,mine") : db.from("ft_homes").select(LIST, o); }, ours = (q) => q.is("mine", null); // a home someone added for one client is never in a search
  // Only homes for sale, and only from feeds that are turned on. Handed back in a box, because a query runs the moment it's awaited.
  const live = async (q, sample) => { q = ours(q.eq("sample", sample).eq("status", "Active")); if (!sample) q = q.in("feed_id", take(await db.from("ft_feeds").select("id").eq("visible", true)).map((f) => f.id)); return { q }; };

  // FEMA's own flood map, asked once per home and kept for half a year. No answer means we say so, never a guess.
  async function flood(h) {
    if (h.flood_at && Date.now() - Date.parse(h.flood_at) < 180 * 864e5) return h.flood; if (h.lat === null || h.lng === null || h.sample) return h.flood;
    const at = `geometry=${h.lng},${h.lat}&geometryType=esriGeometryPoint&inSR=4326&spatialRel=esriSpatialRelIntersects&outFields=FLD_ZONE,ZONE_SUBTY&returnGeometry=false&f=json`;
    // FEMA first. If its server won't answer, the published copy of the same map does.
    let f = null; for (const u of ["https://hazards.fema.gov/arcgis/rest/services/public/NFHL/MapServer/28", "https://services.arcgis.com/P3ePLMYs2RVChkJx/arcgis/rest/services/USA_Flood_Hazard_Reduced_Set_gdb/FeatureServer/0"]) { f = (await fetch(`${u}/query?${at}`, { signal: AbortSignal.timeout(5000) }).then((x) => x.json()).catch(() => null))?.features; if (Array.isArray(f) && f.length) break; }
    if (!Array.isArray(f)) return h.flood; const a = f[0]?.attributes, z = a?.FLD_ZONE ? (a.FLD_ZONE === "X" && /0\.2/.test(a.ZONE_SUBTY || "") ? "X500" : String(a.FLD_ZONE).slice(0, 12)) : null;
    await db.from("ft_homes").update({ flood: z, flood_at: new Date().toISOString() }).eq("id", h.id); return z;
  }
  async function home(id, sample, rate) {
    const h = take(await db.from("ft_homes").select(`${LIST},${FULL},status`).eq("id", String(id || "").slice(0, 140)).eq("sample", sample).maybeSingle()); if (!h) return null; if (!sample && h.feed_id) { const f = take(await db.from("ft_feeds").select("visible").eq("id", h.feed_id).maybeSingle()); if (!f?.visible) return null; }
    const near = h.lat === null ? [] : take(await (await live(db.from("ft_homes").select(LIST), sample)).q.neq("id", h.id).gte("price", Math.round(h.price * 0.85)).lte("price", Math.round(h.price * 1.15)).gte("lat", h.lat - 0.12).lte("lat", h.lat + 0.12).gte("lng", h.lng - 0.12).lte("lng", h.lng + 0.12).limit(60));
    const far = (x) => (x.lat - h.lat) ** 2 + (x.lng - h.lng) ** 2, [history, z] = await Promise.all([db.from("ft_home_history").select("day,what,price").eq("home_id", h.id).order("day", { ascending: false }).order("id", { ascending: false }).limit(20).then(take), flood(h)]);
    const { status, flood_at, ...x } = h; return { home: { ...x, flood: z, gone: status !== "Active" }, history, near: near.sort((a, b) => far(a) - far(b)).slice(0, 6), rate };
  }
  // Freddie Mac publishes the national average every Thursday. A failed look keeps last week's number, with its date.
  async function rate(set) {
    if (set.rate_tried && Date.now() - Date.parse(set.rate_tried) < 6 * 36e5) return; await db.from("ft_settings").update({ rate_tried: new Date().toISOString() }).eq("id", true);
    const t = await fetch("https://www.freddiemac.com/pmms/docs/PMMS_history.csv", { signal: AbortSignal.timeout(15000) }).then((r) => (r.ok ? r.text() : "")).catch(() => ""), m = [...t.matchAll(/^(\d{1,2})\/(\d{1,2})\/(\d{4}),(\d+(?:\.\d+)?),/gm)].at(-1); if (!m) return;
    const n = Number(m[4]), on = `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`; if (n >= 2 && n <= 15 && (!set.rate_on || on >= set.rate_on)) await db.from("ft_settings").update({ rate: n, rate_on: on }).eq("id", true);
  }

  // ---- One phone. It has a long secret of its own; we only keep a fingerprint of it.
  const phone = async (b, sample, make = true) => {
    if (!/^[a-f0-9]{32,64}$/.test(String(b.device || ""))) return null; const id = await sha(`ft:${b.device}`); let d = take(await db.from("ft_devices").select("*").eq("id", id).eq("sample", sample).maybeSingle());
    if (!d && make) { take(await db.from("ft_devices").upsert({ id, sample }, { ignoreDuplicates: true })); d = take(await db.from("ft_devices").select("*").eq("id", id).eq("sample", sample).maybeSingle()); } return d;
  };
  // Every home someone adds while they share a list is written down, so the others and their agent can follow along.
  const save = async (d, p) => { const more = p.saved && d.group_id ? p.saved.filter((x) => !d.saved.includes(x)) : []; Object.assign(d, p); if (more.length) take(await db.from("ft_group_adds").upsert(more.map((home_id) => ({ group_id: d.group_id, device_id: d.id, name: d.name || "Someone", home_id })), { onConflict: "group_id,device_id,home_id", ignoreDuplicates: true })); take(await db.from("ft_devices").update({ ...p, seen_at: new Date().toISOString() }).eq("id", d.id)); };
  const KIND = { add: 0, new: 1, cut: 2, open: 3 };
  // What's new for them since a moment: homes that fit a saved search, and price drops or open houses on homes they saved.
  async function news(d, since) {
    const out = new Map(), put = (kind, h, why) => { if (!out.has(`${kind}:${h.id}`)) out.set(`${kind}:${h.id}`, { kind, home: h, why, at: kind === "cut" ? h.cut_at : h.listed_on }); };
    if (d.group_id) { const a = take(await db.from("ft_group_adds").select("name,home_id,at").eq("group_id", d.group_id).neq("device_id", d.id).gt("at", since).order("at", { ascending: false }).limit(30)), hs = a.length ? take(await (await live(db.from("ft_homes").select(LIST), d.sample)).q.in("id", a.map((x) => x.home_id))) : []; for (const x of a) { const h = hs.find((y) => y.id === x.home_id); if (h && !out.has(`add:${h.id}`)) out.set(`add:${h.id}`, { kind: "add", home: h, why: x.name, at: x.at }); } }
    for (const s of d.searches.slice(0, 8)) if (s.on !== false) for (const h of take(await narrow((await live(from(s.want), d.sample)).q, { ...s.want, since }).order("added_at", { ascending: false }).limit(20))) put("new", h, s.name);
    if (d.saved.length) for (const h of take(await (await live(db.from("ft_homes").select(LIST), d.sample)).q.in("id", d.saved))) { if (h.cut && h.cut_at > since) put("cut", h, ""); if (h.opens?.some((o) => Date.parse(o.to) > Date.now())) put("open", h, ""); }
    return [...out.values()].sort((a, b) => KIND[a.kind] - KIND[b.kind]);
  }
  async function kit(b, sample) {
    const d = await phone(b, sample); if (!d) return { error: "Close the app and open it again." }; const p = {};
    if (typeof b.name === "string" && b.name.trim()) p.name = b.name.trim().slice(0, 30); if (/^Expo(nent)?PushToken\[[\w-]+\]$/.test(b.push || "")) p.push = b.push; else if (b.push === false) p.push = null; if (Array.isArray(b.saved)) p.saved = ids(b.saved);
    if (Array.isArray(b.searches)) p.searches = b.searches.slice(0, 8).map((s) => ({ id: String(s?.id || "").slice(0, 20), name: String(s?.name || "My search").trim().slice(0, 90), want: tidy(s?.want), on: s?.on !== false }));
    if (b.push && !d.push) p.told_at = new Date().toISOString(); const was = d.looked_at; if (b.looked) p.looked_at = new Date().toISOString(); await save(d, p);
    const list = await news(d, new Date(Date.now() - 14 * 864e5).toISOString()), saved = d.saved.length ? take(await db.from("ft_homes").select(`${LIST},status`).in("id", d.saved).eq("sample", sample)).map(({ status, ...h }) => ({ ...h, gone: status !== "Active" })) : []; return { homes: saved, news: list.map((x) => ({ ...x, fresh: x.kind !== "open" && new Date(x.at || 0).toISOString() > was })), searches: d.searches, push: !!d.push };
  }
  const send = async (list) => { const r = await fetch("https://exp.host/--/api/v2/push/send", { method: "POST", signal: AbortSignal.timeout(10000), headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(list) }).then((x) => x.json()).catch(() => null); return r?.data || []; };
  const usd = (n) => `$${Number(n).toLocaleString("en-US")}`;
  function words(l) {
    const a = l.filter((x) => x.kind === "add"); if (a.length) return { title: a.length === 1 ? `${a[0].why} added a home` : `${a.length} homes added to your list`, body: a.length === 1 ? `${usd(a[0].home.price)}, ${a[0].home.address} in ${a[0].home.city}.` : "Tap to see them." };
    const c = l.filter((x) => x.kind === "cut"), n = l.filter((x) => x.kind === "new"); if (!c.length && !n.length) return null;
    if (c.length === 1 && !n.length) return { title: "Price drop", body: `${c[0].home.address} dropped ${usd(c[0].home.cut)}. Now ${usd(c[0].home.price)}.` };
    if (n.length === 1 && !c.length) return { title: "New home for you", body: `${usd(n[0].home.price)}, ${n[0].home.beds || ""} bed in ${n[0].home.city}.` };
    return { title: c.length ? "Price drops and new homes" : "New homes for you", body: [n.length && `${n.length} new ${n.length === 1 ? "home" : "homes"}`, c.length && `${c.length} price ${c.length === 1 ? "drop" : "drops"}`].filter(Boolean).join(" and ") + ". Tap to see." };
  }
  // Runs every minute: phones that haven't been checked in an hour. Nothing between 9 at night and 8 in the morning.
  async function alerts(hour) {
    if (hour < 8 || hour >= 21) return 0; let sent = 0; const old = new Date(Date.now() - 36e5).toISOString();
    for (const d of take(await db.from("ft_devices").select("*").eq("sample", false).not("push", "is", null).lt("told_at", old).order("told_at").limit(25))) {
      const now = new Date().toISOString(), got = take(await db.from("ft_devices").update({ told_at: now }).eq("id", d.id).eq("told_at", d.told_at).select("id")); if (!got.length) continue;
      const w = words((await news(d, d.told_at)).filter((x) => x.kind !== "open")); if (!w) continue; const [r] = await send([{ to: d.push, sound: "default", ...w, data: { go: "alerts" } }]); if (r?.details?.error === "DeviceNotRegistered") await db.from("ft_devices").update({ push: null }).eq("id", d.id); else sent++;
    } return sent;
  }
  // ---- Shopping together: a private code, one shared list of hearts, and a small chat.
  const ago = (t) => new Date(t).toLocaleDateString("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric" });
  // Only the agent a buyer has chosen to keep. Anyone else on the list sees who they are.
  const agentOn = async (g) => { if (!g.agent_client) return null; const c = take(await db.from("ft_clients").select("kept,ft_agents(first_name,last_name,photo_url)").eq("id", g.agent_client).maybeSingle()), a = c?.kept && c.ft_agents; return a ? { first: a.first_name, name: `${a.first_name} ${a.last_name}`, photo: a.photo_url } : null; };
  // What that agent sees: everyone's homes and who added each one. The buyers' own messages stay between them.
  async function watch(client) {
    const g = take(await db.from("ft_groups").select("id").eq("agent_client", client.id).order("made_at", { ascending: false }).limit(1))[0]; if (!g || !client.kept) return null;
    const [ds, adds] = await Promise.all([db.from("ft_devices").select("id,name,saved").eq("group_id", g.id).order("made_at").then(take), db.from("ft_group_adds").select("name,home_id,device_id,at").eq("group_id", g.id).order("at", { ascending: false }).limit(60).then(take)]), every = [...new Set([...adds.map((x) => x.home_id), ...ds.flatMap((x) => x.saved)])].filter((h) => ds.some((x) => x.saved.includes(h))).slice(0, 30), hs = every.length ? take(await db.from("ft_homes").select("id,address,city,price,status").in("id", every)) : [];
    return { people: ds.map((x) => x.name || "Someone"), homes: every.map((id) => { const h = hs.find((x) => x.id === id), a = adds.find((x) => x.home_id === id); return h && { id, address: h.address, city: h.city, price: h.price, gone: h.status !== "Active", by: ds.filter((x) => x.saved.includes(id)).map((x) => x.name || "Someone"), on: a ? ago(a.at) : null }; }).filter(Boolean) };
  }
  async function pair(b, sample, client) {
    const d = await phone(b, sample); if (!d) return { error: "Close the app and open it again." }; const name = String(b.name || "").trim().slice(0, 30); if (name) await save(d, { name }); if (Array.isArray(b.saved)) await save(d, { saved: ids(b.saved) });
    if (["start", "join"].includes(b.op) && !d.name) return { error: "Add your first name." };
    if (b.op === "start" && !d.group_id) { const r = crypto.getRandomValues(new Uint8Array(24)); let code = ""; for (const x of r) if (x < 248 && code.length < 8) code += LETTERS[x % 31]; const g = take(await db.from("ft_groups").insert({ code: code.padEnd(8, "7"), sample }).select("id").single()); await save(d, { group_id: g.id }); }
    if (b.op === "join") { const g = take(await db.from("ft_groups").select("id").eq("code", String(b.code || "").toUpperCase().replace(/[^A-Z0-9]/g, "")).eq("sample", sample).maybeSingle()); if (!g) return { error: "That code didn't match. Check it and try again." };
      const n = take(await db.from("ft_devices").select("id").eq("group_id", g.id)); if (d.group_id !== g.id && n.length >= 4) return { error: "This list already has four people." }; await save(d, { group_id: g.id }); }
    if (b.op === "agent" && d.group_id) { if (b.on === false) take(await db.from("ft_groups").update({ agent_client: null, agent_by: null }).eq("id", d.group_id).eq("agent_by", d.id)); else if (!client?.kept) return { error: "Keep your agent first, then add them here." }; else take(await db.from("ft_groups").update({ agent_client: client.id, agent_by: d.id }).eq("id", d.group_id)); }
    if (b.op === "leave" && d.group_id) take(await db.from("ft_groups").update({ agent_client: null, agent_by: null }).eq("id", d.group_id).eq("agent_by", d.id)); // their agent leaves with them
    if (b.op === "leave") await save(d, { group_id: null }); if (!d.group_id) return { group: null };
    if (b.op === "say") { const body = String(b.body || "").trim().slice(0, 500), n = take(await db.from("ft_group_notes").select("id").eq("device_id", d.id).gt("at", new Date(Date.now() - 6e4).toISOString())); if (n.length > 15) return { error: "Give it a minute, then try again." }; if (body) take(await db.from("ft_group_notes").insert({ group_id: d.group_id, device_id: d.id, name: d.name || "Me", body, home_id: ids([b.home])[0] || null })); }
    const [g, all, notes, adds] = await Promise.all([db.from("ft_groups").select("code,agent_client,agent_by").eq("id", d.group_id).single().then(take), db.from("ft_devices").select("id,name,saved").eq("group_id", d.group_id).order("made_at").then(take), db.from("ft_group_notes").select("id,device_id,name,body,home_id,at").eq("group_id", d.group_id).order("id", { ascending: false }).limit(60).then(take), db.from("ft_group_adds").select("device_id,name,home_id,at").eq("group_id", d.group_id).order("at", { ascending: false }).limit(60).then(take)]);
    const agent = await agentOn(g), every = [...new Set(all.flatMap((x) => x.saved))].slice(0, 200), homes = every.length ? take(await db.from("ft_homes").select(`${LIST},status`).in("id", every).eq("sample", sample)) : [];
    return { group: { code: g.code, agent: agent && { ...agent, mine: g.agent_by === d.id }, people: all.map((x) => ({ name: x.name || "Someone", me: x.id === d.id })), notes: notes.reverse().map((x) => ({ id: x.id, name: x.name, me: x.device_id === d.id, body: x.body, home: x.home_id, at: x.at })),
      homes: homes.map(({ status, ...h }) => ({ home: { ...h, gone: status !== "Active" }, by: all.filter((x) => x.saved.includes(h.id)).map((x) => (x.id === d.id ? "You" : x.name || "Someone")), on: (() => { const a = adds.find((x) => x.home_id === h.id); return a ? ago(a.at) : null; })(), at: adds.find((x) => x.home_id === h.id)?.at || "" })).sort((a, b2) => b2.by.length - a.by.length || (b2.at > a.at ? 1 : -1)) } };
  }
  const try_ = async (b, sample) => { const d = await phone(b, sample, false); if (!d?.push) return { error: "Turn on alerts first." }; const [r] = await send([{ to: d.push, sound: "default", title: "New home for you", body: "This is what an alert looks like.", data: { go: "alerts" } }]); return r?.status === "ok" ? { ok: true } : { error: "The test alert didn't go through." }; };
  const near = async (q) => { const p = await spot(String(q || "")); return p && !p.rough ? { lat: p.lat, lng: p.lng } : null; };
  return { from, home, rate, kit, pair, watch, alerts, near, test: try_, LIST };
}
