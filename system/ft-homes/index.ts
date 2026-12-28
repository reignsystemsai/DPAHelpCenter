// @ts-nocheck
// FT Homebuyers: homes, pre-approval codes, realtor assignment, signing and showings.
// Everything here answers "closed" to the public until ft_settings.live is true. Until then the app and the private preview see made-up homes and people only.
import { createClient } from "npm:@supabase/supabase-js@2.112.3";
import { PROVIDERS, login as feedLogin, mapHome, page as feedPage, sync } from "./feed.ts";
import { CHECKS, CONSENT, lenders } from "./lenders.ts";
import { narrow, order, shop } from "./shop.ts";
import { pageOf, who } from "../ft-offer/who.ts";
import { best, clock, fit, length, miles, minutes, rework } from "./route.ts";

const env = (k: string) => (Deno.env.get(k) || "").trim();
const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
const TZ = "America/New_York", BUCKET = "ft-documents";
const SITES = ["https://fthomebuyers.com", "https://www.fthomebuyers.com", "https://ft-homebuyers.onrender.com", "https://www.dpahelpcenter.com", "https://dpahelpcenter.com", "https://leadleve.com", "https://www.leadleve.com"];
const take = (r: any) => { if (r.error) throw Error(r.error.message); return r.data; };
const sha = async (t: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)))].map((x) => x.toString(16).padStart(2, "0")).join("");
const same = (a: string, b: string) => { if (!a || a.length !== b?.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };
const ten = (p: unknown) => String(p || "").replace(/\D/g, "").slice(-10);
const hex = (n: number) => [...crypto.getRandomValues(new Uint8Array(n))].map((x) => x.toString(16).padStart(2, "0")).join("");
const member = who({ db, take, sha }), pageFor = pageOf(sha, env);
const LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no look-alikes
const newCode = () => { let c = ""; while (c.length < 8) { const [x] = crypto.getRandomValues(new Uint8Array(1)); if (x < 248) c += LETTERS[x % 31]; } return c; };
const codeHash = (phone: string, code: string) => sha(`${ten(phone)}:${String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "")}`);
const fmt = (at: number | string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { timeZone: TZ, ...o }).format(new Date(at));

const OUTSIDE = env("FT_OUTSIDE_LENDERS") === "1"; // parked: other lenders, verified by NMLS number. Off means documents only go to our own lender.
const DEEP = 500; // how far one search scrolls. MLS rules can cap this, so check each one before raising it.
const LENDER = lenders({ db, take, env, sha, same, hex, fmt, link: "https://www.fthomebuyers.com/lender/" });
const HOME = "id,sample,price,beds,baths,sqft,address,city,state,zip,lat,lng,photos,brokerage,about,feed_id,listing_id,kind,taxes,hoa,year_built,lot,garage,pool,listed_on,opens,cut,cut_at,tour_url";
const OPEN = ["pending", "accepted", "confirmed"], PROS = { credit: "Credit help", tax: "Tax help", insurance: "Home insurance", title: "Title company", inspector: "Home inspector" };
const DOCS = { pre_approval: "Pre-approval letter", buyer_agreement: "Buyer agreement", purchase_contract: "Purchase contract" };

// ---- Texts. Never for made-up people, never to anyone who replied STOP.
async function text(phone: string, body: string, brand?: string | null) {
  const to = ten(phone); if (!/^[2-9]\d{9}$/.test(to)) return "no phone";
  if (take(await db.rpc("ws_sms_stopped", { p_phone: "+1" + to }))) return "stopped";
  const { data: c } = await db.rpc("prephub_sms_config") as any, sid = c?.account || env("TWILIO_ACCOUNT_SID"), svc = env("TWILIO_MESSAGING_SERVICE_SID") || c?.service || "";
  const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, { method: "POST", signal: AbortSignal.timeout(10000), headers: { Authorization: "Basic " + btoa(`${sid}:${env("TWILIO_AUTH_TOKEN")}`), "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ To: "+1" + to, From: "+16892681400", ...(svc ? { MessagingServiceSid: svc } : {}), Body: `${brand || "First-Time Homebuyers"}\n\n${body}` }) }).catch(() => null);
  if (!r?.ok) console.error("ft text", r?.status || "unreachable"); return r?.ok ? "sent" : "failed";
}
const STOP = "\n\nReply STOP to opt out.", when = (at: any) => `${fmt(at, { weekday: "long", month: "short", day: "numeric" })} at ${fmt(at, { hour: "numeric", minute: "2-digit" })} ET`;
const optedIn = async (lead: string | null) => { const l = lead ? take(await db.from("prephub_leads").select("assessment").eq("id", lead).maybeSingle()) : null; return l?.assessment?.sms_consent?.opted_in === true; };
const tell = async (c: any, body: string) => { if (c.brand) body = body.replace(/Open the app(?: for your map| to [^.\n]*)?\./g, ""), body = `${body.trim()}\n\nSee it here:\n${await pageFor(c)}`; if (!c.sample && await optedIn(c.lead_id)) return await text(c.phone, body + STOP, c.brand); return c.sample ? "sample" : "no permission"; };
const tellPro = (a: any, body: string) => (a?.sample || !a?.phone ? "sample" : text(a.phone, body));

// ---- The buyer agreement comes from the office page. Until the attorney's version is there, only the preview can sign.
const agreement = async (sample: boolean) => { const s = take(await db.from("ft_settings").select("agreement_version,agreement_text,agreement_pay").single());
  return s.agreement_text && s.agreement_pay ? { version: s.agreement_version, text: s.agreement_text, pay: s.agreement_pay } : sample ? { version: "sample", text: "This is where your buyer agreement goes. Nothing you sign in this preview counts.", pay: "Shown here once it's set" } : null; };
const agentView = (a: any) => a && { first: a.first_name, name: `${a.first_name} ${a.last_name}`, photo: a.photo_url, cities: a.cities };
const agentOf = async (id: string | null) => id ? take(await db.from("ft_agents").select("*").eq("id", id).maybeSingle()) : null;

// Who can take this buyer's next showing: the agent they kept, or everyone nearby, longest wait first. Anyone they passed on stays out while others are open.
async function pool(c: any) {
  if (c.kept && c.agent_id) { const a = await agentOf(c.agent_id); if (a?.active || (a && c.own)) return [a]; }
  const near = (x: any) => !c.city || !x.cities.length || x.cities.some((y: string) => y.toLowerCase() === c.city.toLowerCase());
  const all = take(await db.from("ft_agents").select("*").or("role.eq.agent,and(role.eq.owner,shows.eq.true)").eq("active", true).eq("sample", c.sample).order("assigned_at", { nullsFirst: true }).limit(200)).filter(near), rest = all.filter((x: any) => !c.past_agents.includes(x.id)); return (rest.length ? rest : all).slice(0, 40);
}
// Open hours in Eastern time, on the hour, from tomorrow out one week, minus what is already booked.
async function times(agent: any, o: any = {}) { // o.skip: showings being moved. o.today: same day is fine. o.wide: any daytime hour, because the listing office picked it.
  const taken = new Set(take(await db.from("ft_showings").select("id,slot").eq("agent_id", agent.id).in("status", OPEN).gt("slot", new Date().toISOString())).filter((s: any) => !o.skip?.includes(s.id)).map((s: any) => Date.parse(s.slot)));
  const own = new Set(o.own || []); // their calendar already holds these hours for the showings being moved
  const busy: number[][] = agent.source_id ? take(await db.rpc("ft_busy", { p_agent: agent.id })) : []; // their RealtorLeve calendar
  const out: number[] = [], days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], today = fmt(Date.now(), { dateStyle: "short" });
  for (let t = Math.ceil(Date.now() / 36e5) * 36e5, end = t + 7 * 864e5; t < end; t += 36e5) {
    if (taken.has(t) || (!own.has(t) && busy.some(([a, z]) => t < z && t + 36e5 > a)) || (!o.today && fmt(t, { dateStyle: "short" }) === today)) continue;
    const h = fmt(t, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }), d = days.indexOf(fmt(t, { weekday: "short" }));
    if (o.wide ? h >= "08:00" && h <= "20:00" : (agent.hours || []).some((x: any) => x.weekday === d && h >= x.opens && h < x.closes)) out.push(t);
  }
  return out;
}
const slotView = (t: number) => ({ at: new Date(t).toISOString(), day: fmt(t, { weekday: "short", month: "short", day: "numeric" }), time: fmt(t, { hour: "numeric", minute: "2-digit" }) });
async function me(c: any) {
  const met = !c.kept && c.agent_id ? take(await (c.sample ? db.from("ft_showings").select("id").eq("client_id", c.id).eq("agent_id", c.agent_id).in("status", OPEN) : db.from("ft_showings").select("id").eq("client_id", c.id).eq("agent_id", c.agent_id).eq("status", "confirmed").lt("slot", new Date().toISOString())).limit(1)).length > 0 : false; // in the preview, booking is enough to try the buttons
  let q = db.from("ft_showings").select("id,slot,agent_id,ft_agents(first_name,photo_url),ft_homes(address)").eq("client_id", c.id).order("slot", { ascending: false }).limit(12); q = c.sample ? q.in("status", OPEN) : q.eq("status", "confirmed").lt("slot", new Date().toISOString()).gt("slot", new Date(Date.now() - 30 * 864e5).toISOString());
  const seen = take(await q), rated = seen.length ? take(await db.from("ft_ratings").select("showing_id").in("showing_id", seen.map((s: any) => s.id))).map((r: any) => r.showing_id) : [], visit = (s: any) => s.agent_id + slotView(Date.parse(s.slot)).day, done = seen.filter((s: any) => rated.includes(s.id)).map(visit), owe = seen.find((s: any) => !done.includes(visit(s))); // one rating per day out, even for four homes
  const shows = take(await db.from("ft_showings").select(`id,slot,status,home_id,tour_id,ft_homes(${HOME})`).eq("client_id", c.id).in("status", OPEN).gt("slot", new Date().toISOString()).order("slot"));
  const a = await agreement(c.sample);
  const l = c.lead_id && !c.signed_at ? take(await db.from("prephub_leads").select("last_name").eq("id", c.lead_id).maybeSingle()) : null;
  const pic = c.photo_path ? await db.storage.from(BUCKET).createSignedUrl(c.photo_path, 86400) : null; return { first: c.first_name, photo: pic?.data?.signedUrl || null, full: c.sample ? `${c.first_name} Sample` : [c.first_name, l?.last_name].filter(Boolean).join(" "), agent: agentView(await agentOf(c.agent_id)), kept: c.kept, met, rate: owe ? { id: owe.id, first: owe.ft_agents.first_name, photo: owe.ft_agents.photo_url, address: seen.filter((s: any) => visit(s) === visit(owe)).length > 1 ? "Your showings on " + slotView(Date.parse(owe.slot)).day : owe.ft_homes.address } : null, signed: !!c.signed_at, agreement: a && { text: a.text, pay: c.own_pay || a.pay }, shared: c.shared,
    showings: await Promise.all(shows.map(async (s: any) => ({ id: s.id, ...slotView(Date.parse(s.slot)), status: s.status, home: s.home_id, h: s.ft_homes, tour: s.tour_id, cal: s.status === "confirmed" || c.sample ? await calLink(s.id) : null, address: `${s.ft_homes.address}, ${s.ft_homes.city}` }))) };
}

// A calendar file for one showing. The link is signed, so only the people it was given to can open it.
const seal = async (t: string) => (await sha(`${t}:${env("SUPABASE_SERVICE_ROLE_KEY")}`)).slice(0, 32);
const calLink = async (id: string) => `${env("SUPABASE_URL")}/functions/v1/ft-homes?cal=${id}&s=${await seal("cal:" + id)}`;
async function calendar(u: URLSearchParams) {
  const id = u.get("cal") || ""; if (!same(await seal("cal:" + id), u.get("s") || "")) return new Response("Not found", { status: 404 });
  const s = take(await db.from("ft_showings").select("slot,status,ft_homes(address,city,state,zip),ft_agents(first_name,last_name)").eq("id", id).maybeSingle()); if (!s || !OPEN.includes(s.status)) return new Response("This showing isn't on anymore.", { status: 410 });
  const t = (x: number) => new Date(x).toISOString().replace(/[-:]|\.\d{3}/g, ""), at = Date.parse(s.slot), h = s.ft_homes, esc = (x: string) => x.replace(/[\\;,]/g, (y) => "\\" + y).replace(/\n/g, "\\n"), where = `${h.address}, ${h.city}, ${h.state} ${h.zip || ""}`.trim();
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//First-Time Homebuyers//Showings//EN", "METHOD:PUBLISH", "BEGIN:VEVENT", `UID:${id}@fthomebuyers.com`, `DTSTAMP:${t(Date.now())}`, `DTSTART:${t(at)}`, `DTEND:${t(at + 18e5)}`, `SUMMARY:${esc(`Home showing at ${h.address}`)}`, `LOCATION:${esc(where)}`, `DESCRIPTION:${esc(`${s.ft_agents.first_name} ${s.ft_agents.last_name} from First-Time Homebuyers will meet you there.`)}`, "BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:Home showing", "TRIGGER:-PT1H", "END:VALARM", "END:VEVENT", "END:VCALENDAR"];
  return new Response(lines.join("\r\n") + "\r\n", { headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'attachment; filename="showing.ics"', "Cache-Control": "private, no-store" } });
}
// Where a trip starts or ends: a street address from the Census map, or the middle of a city or ZIP we have homes in.
async function spot(q: string) {
  const t = q.trim().slice(0, 160); let rough = false; if (!t) return null;
  if (/\d+\s+\S/.test(t)) { const r = await fetch(`https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?benchmark=Public_AR_Current&format=json&address=${encodeURIComponent(t)}`, { signal: AbortSignal.timeout(8000) }).then((x) => x.json()).catch(() => null), m = r?.result?.addressMatches?.[0]; if (m) return { lat: m.coordinates.y, lng: m.coordinates.x, name: t }; rough = true; }
  const zip = t.match(/\b(\d{5})(?:-\d{4})?$/)?.[1], city = t.replace(/,?\s*(FL|Florida)?\s*\d*$/i, "").split(",").pop()!.replace(/[%_\\,()."]/g, " ").trim(); let q2 = db.from("ft_homes").select("lat,lng").not("lat", "is", null).limit(60); q2 = zip ? q2.eq("zip", zip) : city.length > 2 ? q2.ilike("city", city + "%") : q2.eq("id", "-");
  const h = take(await q2); if (!h.length) return null; const mid = (k: string) => h.reduce((x: number, y: any) => x + Number(y[k]), 0) / h.length; return { lat: mid("lat"), lng: mid("lng"), name: t, rough };
}
// Their home address stays on the server. The app only ever hears "home", and shows "Starting point".
// The one on the loan application is used only if they agreed to the privacy notice after it said so (NOTICE is when that went live), or they tapped "build my route" with the app saying where it starts.
const NOTICE = Date.parse("2026-12-26T15:30:00Z"), told = async (c: any) => { if (c.address_ok_at) return true; const a = c.lead_id ? take(await db.from("prephub_leads").select("assessment").eq("id", c.lead_id).maybeSingle())?.assessment : null; return [a?.application_terms, a?.latest_booking?.application_terms].some((x: any) => x?.version && Date.parse(x.accepted_at) >= NOTICE && Date.parse(x.accepted_at) <= Date.now()); };
const onFile = async (c: any) => !!c.lead_id && !!take(await db.from("prephub_applications").select("lead_id").eq("lead_id", c.lead_id).not("encrypted_payload", "is", null).limit(1)).length;
async function homeOf(c: any) {
  if (c.home_address) return c.home_address; if (c.sample) return "100 S Andrews Ave, Fort Lauderdale, FL 33301"; if (!c.lead_id || !(await told(c))) return null;
  const r = await fetch(`${env("SUPABASE_URL")}/functions/v1/ft-address`, { method: "POST", signal: AbortSignal.timeout(8000), headers: { "Content-Type": "application/json", "x-worker-secret": take(await db.rpc("prephub_autopilot_secret")) }, body: JSON.stringify({ lead: c.lead_id }) }).then((x) => x.json()).catch(() => null); return r?.address || null;
}
const dropOf = (b: any): string[] => (Array.isArray(b.drop) ? b.drop : []).filter((x: any) => typeof x === "string").slice(0, 6);
async function plan(c: any, b: any) {
  const ids = [...new Set((Array.isArray(b.homes) ? b.homes : []).filter((x: any) => typeof x === "string"))].slice(0, 6), found = take(await db.from("ft_homes").select(HOME).in("id", ids).in("sample", c.sample ? [true, false] : [false]).eq("status", "Active"));
  const homes = ids.map((x) => found.find((h: any) => h.id === x)).filter((h: any) => h && h.lat && h.lng).map((h: any) => ({ ...h, lat: Number(h.lat), lng: Number(h.lng) })); if (!homes.length) return { error: "Pick homes that are still for sale." };
  const place = async (v: any) => { if (v !== "home") return v ? spot(String(v)) : null; const h = await homeOf(c), z = h ? await spot(h) : null; return z && { ...z, name: "home" }; }, S = await place(b.start), E = b.end && b.end === b.start ? S : await place(b.end); if (b.start === "home" && !S) return { error: "Enter your home address and we'll start from there." }; if (b.start && !S) return { error: "We couldn't find where you're starting. Try a street address with the city." }; if (b.end && !E) return { error: "We couldn't find where you're ending. Try a street address with the city." };
  // Showings they already asked for can still move, so they're worked into the route. Confirmed ones stay put, and the route is built around them.
  const mine = take(await db.from("ft_showings").select(`id,slot,status,agent_id,home_id,ft_homes(${HOME})`).eq("client_id", c.id).in("status", OPEN).gt("slot", new Date().toISOString())).map((x: any) => ({ ...x, at: Date.parse(x.slot) })), soft = mine.filter((x: any) => x.status !== "confirmed" && (ids.includes(x.home_id) || dropOf(b).includes(x.home_id))), firm = mine.filter((x: any) => x.status === "confirmed"), rest = homes.filter((h: any) => !firm.some((x: any) => x.home_id === h.id));
  const free = async (x: any) => { const gone = soft.filter((y: any) => y.agent_id === x.id); return (await times(x, { skip: gone.map((y: any) => y.id), own: gone.map((y: any) => y.at) })).filter((t) => !mine.some((y: any) => y.at === t && !soft.includes(y))); };
  const day = (t: number) => slotView(t).day, hour = (t: number) => Number(fmt(t, { hour: "2-digit", hourCycle: "h23" })), num = (v: any) => (Number.isFinite(v) ? Number(v) : null), after = num(b.after), before = num(b.before), part = (t: number) => (b.part === "morning" ? hour(t) < 12 : b.part === "afternoon" ? hour(t) >= 12 : true), can = (t: number, last = false) => (last || (part(t) && (after === null || hour(t) >= after))) && (before === null || hour(t) < before), pin = (x: any) => x?.name === "home" ? "home" : x && { lat: x.lat, lng: x.lng, name: x.name }, pt = (h: any) => ({ id: h.id, lat: Number(h.lat) || 0, lng: Number(h.lng) || 0 });
  const show = (list: any[]) => { const o = list.map((x) => x.h), total = length(o.map(pt), S, E); return { stops: list.map((x, k) => { const first = !k || day(x.at) !== day(list[k - 1].at); return { h: x.h, ...slotView(x.at), set: !!x.set, drive: !first ? minutes(miles(pt(o[k - 1]), pt(x.h))) : S ? minutes(miles(S, pt(x.h))) : null }; }), home: E ? minutes(miles(pt(o[o.length - 1]), E)) : null, miles: Math.round(total), saves: Math.max(0, Math.round(length(homes, S, E) - total)), rough: S?.name !== "home" && !!(S as any)?.rough, from: S?.name || null, to: E?.name || null, trip: { s: pin(S), e: pin(E) } }; };
  if (firm.length && rest.length) { const a = await agentOf(firm[0].agent_id), hours = a?.active || (a && c.own) ? await free(a) : []; for (const d of [...new Set(firm.filter((x: any) => x.agent_id === a?.id).map((x: any) => day(x.at)))]) { if (b.day && d !== b.day) continue; const held = firm.filter((x: any) => day(x.at) === d), w = rework([...held.map((x: any) => ({ ...pt(x.ft_homes), fixed: x.at })), ...rest.map(pt)], hours.filter((t) => day(t) === d && can(t)), S, E); if (!w.left.length) return show(w.stops.map((x: any) => ({ h: rest.find((h: any) => h.id === x.id) || held.find((y: any) => y.home_id === x.id).ft_homes, at: x.at, set: held.some((y: any) => y.home_id === x.id) }))); } }
  if (!rest.length) return { error: "Those are already confirmed. Your route is on your showings map." };
  const F = rest.find((h: any) => h.id === b.first), Z = rest.find((h: any) => h.id === b.last && h !== F), order = [...(F ? [F] : []), ...best(rest.filter((h: any) => h !== F && h !== Z), F || S, Z || E).order, ...(Z ? [Z] : [])], open = await Promise.all((await pool(c)).map(free)), n = order.length; let at: number[] | null = null;
  // All in one day if someone can. If not, the same agent takes the rest the next day they can.
  const one = fit(order, open, (t: number, last = false) => (!b.day || day(t) === b.day) && can(t, last), day); if (one) at = one.at;
  for (let k = n - 1; k >= 1 && !at; k--) for (const o of open) { const a = fit(order.slice(0, k), [o], (t: number, last = false) => (!b.day || day(t) === b.day) && can(t, last), day); if (!a) continue; const from = a.at[k - 1], z = fit(order.slice(k), [o], (t: number, last = false) => t > from && day(t) !== day(from) && can(t, last), day); if (z && (!at || z.at[z.at.length - 1] < at[n - 1])) at = [...a.at, ...z.at]; }
  if (!at) return { error: `No agent is open for ${n === 1 ? "that" : `all ${n}`} ${b.day ? "that day" : "this week"}${after !== null || before !== null || ["morning", "afternoon"].includes(b.part) ? " at those times" : ""}. Try another day or time, or pick fewer homes.` };
  return show(order.map((h: any, k: number) => ({ h, at: at![k] })));
}
// A listing office gave a different time: what the rest of that buyer's trip should look like now.
async function change(a: any, b: any) {
  const all = take(await db.from("ft_showings").select(`id,slot,status,client_id,tour_id,trip,ft_homes(${HOME})`).eq("agent_id", a.id).in("status", OPEN).gt("slot", new Date().toISOString()).order("slot")).map((x: any) => ({ ...x, at: Date.parse(x.slot), day: slotView(Date.parse(x.slot)).day })), it = all.find((x: any) => x.id === b.id); if (!it) return { error: "That showing changed. Pull up the list again." };
  if (!b.at) { const mine = all.filter((x: any) => x.client_id === it.client_id && x.status !== "confirmed"); return { open: (await times(a, { skip: mine.map((x: any) => x.id), own: mine.map((x: any) => x.at), today: true, wide: true })).map(slotView), day: it.day }; }
  const at = Date.parse(b.at), to = slotView(at || 0).day, group = all.filter((x: any) => x.client_id === it.client_id && (x.id === it.id || x.day === it.day || x.day === to)), loose = group.filter((x: any) => x.id !== it.id && x.status !== "confirmed"), skip = [it.id, ...loose.map((x: any) => x.id)], own = [it.at, ...loose.map((x: any) => x.at)];
  if (!(await times(a, { skip, own, today: true, wide: true })).includes(at) || group.some((x: any) => x.id !== it.id && x.status === "confirmed" && x.at === at)) return { error: "You're busy then. Pick another time they offered." };
  const hours = await times(a, { skip, own, today: true }), pt = (x: any) => ({ id: x.id, lat: Number(x.ft_homes.lat) || 0, lng: Number(x.ft_homes.lng) || 0, at: x.at }), trip = it.trip || {}, out: any[] = [], days = [...new Set([to, it.day])], floor = (d: string) => Math.min(...group.filter((x: any) => x.day === d).map((x: any) => x.at), d === to ? at : Infinity); let left: any[] = [];
  for (const d of days) { const here = group.filter((x: any) => (x.id === it.id ? to : x.day) === d); if (!here.length) continue; const w = rework(here.map((x: any) => ({ ...pt(x), fixed: x.id === it.id ? at : x.status === "confirmed" ? x.at : 0 })), hours.filter((t) => slotView(t).day === d && t >= floor(d)), trip.s, trip.e); out.push(...w.stops); left.push(...w.left); }
  if (left.length) { const used = out.map((x) => x.at), rest = best(left.map((id: string) => pt(group.find((x: any) => x.id === id))), trip.s, trip.e).order, late = Math.max(at, it.at), w = fit(rest, [hours.filter((t) => !used.includes(t))], (t: number) => t > late && !days.includes(slotView(t).day), (t: number) => slotView(t).day); if (!w) return { error: "There's no room for every home this week. Message your buyer to pick what matters most." }; rest.forEach((x: any, i: number) => out.push({ id: x.id, at: w.at[i] })); }
  out.sort((x, y) => x.at - y.at);
  return { it, stops: out.map((x, i) => { const g = group.find((y: any) => y.id === x.id), p = i && slotView(out[i - 1].at).day === slotView(x.at).day ? group.find((y: any) => y.id === out[i - 1].id) : null; return { id: x.id, h: g.ft_homes, ...slotView(x.at), was: g.at === x.at ? null : `${g.day === slotView(x.at).day ? "" : g.day + ", "}${slotView(g.at).time}`, set: x.id === it.id || g.status === "confirmed", tight: !!x.tight, drive: p ? minutes(miles(pt(p), pt(g))) : null }; }) };
}

// On a trip, the buyer hears once: when every home has an answer, the route is final.
async function settled(tour: string | null) {
  if (!tour) return false; const all = take(await db.from("ft_showings").select("slot,status,ft_homes(address),ft_clients(id,sample,lead_id,first_name,phone,brand,deal),ft_agents(first_name)").eq("tour_id", tour).in("status", OPEN).order("slot")); if (all.some((x: any) => x.status !== "confirmed") || !all.length) return true;
  await tell(all[0].ft_clients, `Your route is final.\n\n${all.map((x: any) => `${slotView(Date.parse(x.slot)).day}, ${slotView(Date.parse(x.slot)).time}: ${x.ft_homes.address}`).join("\n")}\n\n${all[0].ft_agents.first_name} will meet you at each home. Open the app for your map.`); return true;
}
// ---- Showings
// The realtor said no, or didn't answer in three hours: ask the next realtor who is open then. If nobody is, the buyer picks again.
async function passOn(s: any) {
  const c = take(await db.from("ft_clients").select("*").eq("id", s.client_id).single()), asked = [...(s.asked || []), s.agent_id];
  const near = (x: any) => !c.city || !x.cities.length || x.cities.some((y: string) => y.toLowerCase() === c.city.toLowerCase());
  const others = c.sample || c.kept ? [] : take(await db.from("ft_agents").select("*").or("role.eq.agent,and(role.eq.owner,shows.eq.true)").eq("active", true).eq("sample", false).order("assigned_at", { nullsFirst: true })).filter((x: any) => !asked.includes(x.id) && near(x));
  for (const x of others) {
    if (!(await times(x)).includes(Date.parse(s.slot))) continue;
    const r = await db.from("ft_showings").update({ agent_id: x.id, asked, asked_at: new Date().toISOString(), status: "pending" }).eq("id", s.id).eq("agent_id", s.agent_id).in("status", ["pending", "declined"]).select("id"); if (r.error || !r.data.length) continue;
    take(await db.from("ft_agents").update({ assigned_at: new Date().toISOString() }).eq("id", x.id)); if (!s.tour_id) take(await db.from("ft_clients").update({ agent_id: x.id, past_agents: [...new Set([...c.past_agents, s.agent_id])] }).eq("id", c.id)); // on a trip, one covered home doesn't change who has the rest
    await ask(s.id); return;
  }
  take(await db.from("ft_showings").update({ status: "declined", asked, answered_at: new Date().toISOString() }).eq("id", s.id)); await tell(c, c.kept ? `Your agent can't make that time. Open the app to pick another one.` : `That showing time is no longer open. Open the app to pick another time.`);
}
const showing = async (id: string) => take(await db.from("ft_showings").select("*,ft_homes(address,city,state,price,list_agent,list_phone,brokerage),ft_clients(id,sample,lead_id,first_name,phone,brand,deal),ft_agents(id,first_name,phone,sample)").eq("id", id).maybeSingle());
async function ask(id: string) { const s = await showing(id); await tellPro(s.ft_agents, `New showing for you.\n\n${s.ft_clients.first_name}\n${s.ft_homes.address}, ${s.ft_homes.city}\n${when(s.slot)}\n\nOpen the app to answer YES or NO.`); }

// ---- Documents: one set for the buyer, the lender and the realtor. IDs and money documents stay with the lender and only show here as a count.
async function docs(c: any) {
  const f = take(await db.from("ft_documents").select("id,kind,label,filename,saved_at,lender_at").eq("client_id", c.id).not("saved_at", "is", null).order("saved_at", { ascending: false })), lender: any = { identity: 0, pay: 0, bank: 0, tax: 0 };
  if (c.lead_id) for (const d of take(await db.from("prephub_documents").select("category").eq("lead_id", c.lead_id).eq("state", "saved"))) { const k = d.category === "w2" ? "pay" : d.category; if (k in lender) lender[k]++; }
  const theirs = OUTSIDE ? await LENDER.of(c) : null, went = await LENDER.sent(c, theirs, f.map((x: any) => x.id));
  const other = f.filter((x: any) => x.kind === "other").map((x: any) => ({ kind: "other:" + x.id, name: x.label, shared: c.shared.includes("other:" + x.id), lender: !!x.lender_at, theirs: went.includes(x.id), file: x.filename, on: fmt(x.saved_at, { month: "short", day: "numeric" }) })).sort((x: any, y: any) => x.name.localeCompare(y.name));
  return { files: [...Object.entries(DOCS).map(([kind, name]) => { const x = kind === "buyer_agreement" ? c.signed_at && { filename: "Signed", saved_at: c.signed_at } : f.find((y: any) => y.kind === kind); return { kind, name, shared: c.shared.includes(kind), lender: !!(x as any)?.lender_at, theirs: went.includes((x as any)?.id), file: x ? x.filename : null, on: x ? fmt(x.saved_at, { month: "short", day: "numeric" }) : null }; }), ...other], lender, theirs, outside: OUTSIDE, consent: CONSENT };
}
// "other:<id>" is one document the buyer named. It has to be theirs.
const otherId = (k: unknown) => /^other:([0-9a-f-]{36})$/.exec(String(k))?.[1] || null;
const isDoc = async (c: any, k: string) => k in DOCS || (!!otherId(k) && !!take(await db.from("ft_documents").select("id").eq("client_id", c.id).eq("id", otherId(k)).not("saved_at", "is", null).maybeSingle()));
async function docView(c: any, kind: string) {
  if (kind === "buyer_agreement") return c.signed_at ? { text: `${c.signed_text}\n\nWhat your realtor is paid: ${c.signed_pay}\n\nSigned by ${c.signed_name}\n${when(c.signed_at)}` } : null;
  const q = db.from("ft_documents").select("path").eq("client_id", c.id), f = take(await (otherId(kind) ? q.eq("id", otherId(kind)) : q.eq("kind", kind)).not("saved_at", "is", null).order("saved_at", { ascending: false }).limit(1))[0];
  return f ? { url: take(await db.storage.from(BUCKET).createSignedUrl(f.path, 120)).signedUrl } : null;
}
async function docReserve(c: any, b: any, by: string) {
  const mime = String(b.type || ""), size = Number(b.size), ext = ({ "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png" } as any)[mime];
  const label = b.kind === "other" ? String(b.label || "").trim().replace(/\s+/g, " ").slice(0, 60) : null; if (label === "") return { error: "Name this document first." };
  if (!["pre_approval", "purchase_contract", "other"].includes(b.kind) || !ext || !(size > 0 && size <= 26214400)) return { error: "Choose a PDF, JPG or PNG up to 25 MB." };
  if (take(await db.from("ft_documents").select("id").eq("client_id", c.id)).length >= 40) return { error: "That's a lot of files. Ask us for help adding more." };
  const id = crypto.randomUUID(), path = `${c.id}/${id}.${ext}`; take(await db.from("ft_documents").insert({ id, client_id: c.id, kind: b.kind, label, filename: String(b.name || "Document").slice(0, 120), path, mime, size, added_by: by }));
  return { id, url: take(await db.storage.from(BUCKET).createSignedUploadUrl(path)).signedUrl };
}
async function docDone(c: any, id: string) {
  const f = take(await db.from("ft_documents").select("*").eq("client_id", c.id).eq("id", id).maybeSingle()); if (!f) return false; if (f.saved_at) return true;
  const u = await db.storage.from(BUCKET).createSignedUrl(f.path, 60); if (u.error) return false;
  const r = await fetch(u.data.signedUrl, { headers: { Range: "bytes=0-7" } }), h = new Uint8Array((await r.arrayBuffer()).slice(0, 8)), is = h[0] === 37 && h[1] === 80 && h[2] === 68 ? "application/pdf" : h[0] === 137 && h[1] === 80 ? "image/png" : h[0] === 255 && h[1] === 216 ? "image/jpeg" : "";
  if (is !== f.mime) { await db.storage.from(BUCKET).remove([f.path]); await db.from("ft_documents").delete().eq("id", f.id); return false; }
  const was = f.kind === "purchase_contract" ? take(await db.from("ft_documents").select("id,lender_at").eq("client_id", c.id).eq("kind", f.kind).not("saved_at", "is", null).order("saved_at", { ascending: false }).limit(1))[0] : null, now = new Date().toISOString(); // a new contract goes where the last one went
  take(await db.from("ft_documents").update({ saved_at: now, ...(was?.lender_at ? { lender_at: now } : {}) }).eq("id", f.id)); const l = was && OUTSIDE && await LENDER.of(c); if (l?.state === "verified" && (await LENDER.sent(c, l, [was.id])).length) await LENDER.send(c, f.id, true); if (was) { take(await db.from("ft_documents").update({ lender_at: null }).eq("id", was.id)); take(await db.from("ft_lender_docs").delete().eq("document_id", was.id)); } return true; // only the newest contract is ever out there
}

// ---- The buyer's whole team, in plain roles. The engines behind loans and credit are never named.
async function team(c: any) {
  const e = c.lead_id ? take(await db.rpc("ft_engines", { p_lead: c.lead_id })) || {} : { approved: true, loan: true }, picks = take(await db.from("ft_team").select("role,status,ft_agents(id,first_name,last_name,company,phone,website,listed,areas,online_url)").eq("client_id", c.id));
  const all = take(await db.from("ft_agents").select("id,role,first_name,last_name,company,website,cities,listed,areas,online_url").or(`sample.eq.${!!c.sample},listed.eq.true`).eq("active", true).in("role", Object.keys(PROS)).order("listed").order("created_at")), booked = take(await db.from("ft_calls").select("kind,result").eq("client_id", c.id).eq("status", "done").order("created_at", { ascending: false }).limit(20));
  const who = (x: any) => ({ id: x.id, name: x.company || `${x.first_name} ${x.last_name}`, person: x.listed ? x.company : `${x.first_name} ${x.last_name}`, phone: x.phone, website: x.website, listed: !!x.listed, areas: x.areas, online: x.online_url });
  const got = (role: string) => { const r = booked.find((x: any) => x.kind === role && x.result?.when)?.result; return r ? `Booked for ${r.when}` : null; };
  const a = await agentOf(c.agent_id), rows: any[] = [{ role: "loan", name: "Loan officer", state: e.approved ? "You're pre-approved" : e.loan_working ? "Working on your loan" : "Ready when you are", done: !!e.approved }, { role: "realtor", name: "Realtor", state: c.kept && a ? `${a.first_name} ${a.last_name}` : "Next available agent", done: c.kept && !!a }];
  for (const [role, name] of Object.entries(PROS)) {
    const p: any = picks.find((x: any) => x.role === role), need = role === "credit" ? e.credit_fix : role === "tax" ? e.tax_fix : true;
    if (!need && !p) { rows.push({ role, name, state: "Nothing needed", done: true }); continue; }
    if (role === "credit" && e.credit_team && !p) { rows.push({ role, name, state: "Our credit team is with you", done: false }); continue; }
    rows.push({ role, name, pro: p && who(p.ft_agents), state: p?.ft_agents?.listed ? got(role) || "Your pick" : p ? ({ new: "Will call you", working: "Working with you", done: "Done" } as any)[p.status] : "Pick one", done: p?.status === "done",
      choices: all.filter((x: any) => x.role === role && (!c.city || !x.cities.length || x.cities.some((y: string) => y.toLowerCase() === c.city.toLowerCase()))).slice(0, 12).map(who) });
  }
  return { team: rows };
}
// ---- From getting ready to getting the keys, one step at a time. The site and the app read the same list.
const STEPS: [string, string, string, string[]][] = [
  ["ready", "Get DPA ready", "Check your credit, income, work history and taxes. We help with whatever is missing. Many programs also ask you to take a homebuyer class.", ["credit", "tax"]],
  ["approved", "Get pre-approved", "Send your application and documents. Your loan officer reviews them and texts you a code that unlocks showings.", ["loan"]],
  ["shop", "See homes", "Pick a home and a time. Your realtor meets you there.", ["realtor"]],
  ["contract", "Make an offer", "Your realtor writes it with you. When the seller signs, you're under contract.", ["realtor"]],
  ["deposit", "Send your escrow deposit", "This money holds the home for you. Your contract says how much and when it's due, and who picks the title company. Before you send money, call the company at a number you already trust. Never use wiring steps from an email or text alone.", ["title"]],
  ["inspection", "Get a home inspection", "Pick an inspector right away, because your contract gives you a set number of days. If something big comes up, your realtor can ask the seller to fix it or change the price, or go over your right to cancel.", ["inspector"]],
  ["insurance", "Get a home insurance quote", "Inspection went well? Now get your quote. Your lender needs proof of insurance before closing.", ["insurance"]],
  ["loan", "Finish your loan", "Your lender orders the appraisal and lines up your DPA. Send documents fast. Don't open new credit, make big purchases or change jobs.", ["loan"]],
  ["walk", "Walk through the home", "Visit one last time before closing to make sure everything is as agreed.", ["realtor"]],
  ["keys", "Close and get your keys", "Sign your documents and pay what's left of your down payment / closing costs. Then you get your keys.", ["title"]],
];
const plain = () => STEPS.map(([id, title, about, pros]) => ({ id, title, about, pros, done: false }));
async function journey(c: any) {
  const seen = take(await db.from("ft_showings").select("id").eq("client_id", c.id).eq("status", "confirmed").lt("slot", new Date().toISOString()).limit(1)).length, t = await team(c), auto: any = { ready: true, approved: true, shop: !!seen || !!c.steps.contract?.done };
  for (const [step, role] of [["inspection", "inspector"], ["insurance", "insurance"]]) if (t.team.find((x: any) => x.role === role)?.pro && t.team.find((x: any) => x.role === role).done) auto[step] = true;
  return { ...t, steps: plain().map((s) => ({ ...s, done: !!auto[s.id] || !!c.steps[s.id]?.done, due: c.steps[s.id]?.due ? fmt(c.steps[s.id].due + "T16:00:00Z", { weekday: "short", month: "short", day: "numeric" }) : null })) };
}
async function mark(c: any, b: any) {
  if (!STEPS.slice(2).some((s) => s[0] === b.step)) return; const x = { ...(c.steps[b.step] || {}) };
  if ("done" in b) x.done = b.done ? new Date().toISOString() : null; if (/^20\d\d-\d\d-\d\d$/.test(b.due || "")) x.due = b.due; else if (b.due === "") x.due = null;
  c.steps = { ...c.steps, [b.step]: x }; take(await db.from("ft_clients").update({ steps: c.steps }).eq("id", c.id));
}
const talk = async (client: string, pro: string) => take(await db.from("ft_messages").select("sender,body,created_at").eq("client_id", client).eq("agent_id", pro).order("id", { ascending: false }).limit(100)).reverse().map((m: any) => ({ me: m.sender, body: m.body, at: `${fmt(m.created_at, { month: "short", day: "numeric" })}, ${fmt(m.created_at, { hour: "numeric", minute: "2-digit" })}` }));
async function say(client: any, pro: any, sender: string, raw: unknown) {
  const body = String(raw || "").trim().slice(0, 1000); if (!body) return;
  const last = take(await db.from("ft_messages").select("created_at").eq("client_id", client.id).eq("agent_id", pro.id).eq("sender", sender).order("id", { ascending: false }).limit(1))[0];
  take(await db.from("ft_messages").insert({ client_id: client.id, agent_id: pro.id, sender, body }));
  if (last && Date.now() - Date.parse(last.created_at) < 18e5) return; // one text per half hour of chatting
  sender === "client" ? await tellPro(pro, `${client.first_name} sent you a message. Open the app to read it.`) : await tell(client, `${pro.first_name} sent you a message. Open the app to read it.`);
}

// ---- Favorite homes. Newest first; a home that sold stays in the list, marked, so nobody wonders where it went.
async function favorites(c: any) {
  if (!c.saved.length) return []; const h = take(await db.from("ft_homes").select(HOME + ",status").in("id", c.saved));
  return c.saved.map((id: string) => h.find((x: any) => x.id === id)).filter(Boolean).map(({ status, ...x }: any) => ({ ...x, gone: status !== "Active" }));
}
// ---- Codes
async function issue(lead: string, until: number, again = false) { // again: they asked for it, so a phone that is already unlocked stays unlocked
  const l = take(await db.from("prephub_leads").select("id,first_name,phone,city").eq("id", lead).maybeSingle()); if (!l || ten(l.phone).length !== 10 || !(until > Date.now())) return null;
  const code = newCode(), had = take(await db.from("ft_clients").select("id").eq("lead_id", l.id).limit(1));
  const row: any = { lead_id: l.id, first_name: l.first_name, phone: ten(l.phone), city: l.city || null, code_hash: await codeHash(l.phone, code), code_expires_at: new Date(until).toISOString(), tries: 0, token_hash: null };
  if (again && had.length) { delete row.token_hash; delete row.tries; }
  const msg = again ? `${l.first_name}, here is your new pre-approval code: ${code}\n\nIt replaces your last one. Go to fthomebuyers.com or open the app, tap Show and enter it.` : "";
  if (again) { const sent = await text(l.phone, msg + STOP); if (sent !== "sent") return { code: "", sent }; } // the old code keeps working unless the new one went out
  take(had.length ? await db.from("ft_clients").update(row).eq("id", had[0].id) : await db.from("ft_clients").insert(row));
  if (again) return { code, sent: "sent" };
  const sent = await tell({ ...row, sample: false }, `Congratulations, ${l.first_name}! You're pre-approved.\n\nYour code: ${code}\n\nGo to fthomebuyers.com or open the First-Time Homebuyers app, tap Show and enter it to see homes in person.`);
  return { code, sent };
}

// "Forgot your code?" Found by name and email. The code only ever goes to the phone already on file, never back to the screen.
async function mail(to: string, subject: string, body: string) {
  const r = await fetch("https://api.resend.com/emails", { method: "POST", signal: AbortSignal.timeout(8000), headers: { Authorization: "Bearer " + env("RESEND_API_KEY"), "Content-Type": "application/json" }, body: JSON.stringify({ from: "First-Time Homebuyers <ready@mail.dpahelpcenter.com>", to: [to], subject, text: body }) }).catch(() => null);
  if (!r?.ok) console.error("ft mail", r?.status || "unreachable"); return !!r?.ok;
}
async function resend(b: any, ip: string) {
  if (b.token) { // signed in: we already know who they are
    const c = /^[a-f0-9]{48}$/.test(b.token) ? take(await db.from("ft_clients").select("lead_id").eq("token_hash", await sha(b.token)).eq("sample", false).maybeSingle()) : null, l = c?.lead_id && take(await db.from("prephub_leads").select("first_name,last_name,email").eq("id", c.lead_id).maybeSingle());
    if (!l?.email || !l.last_name) return { error: "We couldn't look that up. Call us and we'll help." }; b = { first: l.first_name, last: l.last_name, email: l.email };
  }
  const [first, last, email] = [b.first, b.last, b.email].map((x) => String(x || "").trim().slice(0, 120)); if (!first || !last || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: "Enter your first name, last name and email." };
  const who = await sha(email.toLowerCase()), from = await sha("ft:" + ip), hour = new Date(Date.now() - 36e5).toISOString(), n = async (k: string, v: string) => take(await db.from("ft_code_asks").select("id").eq(k, v).gt("at", hour).limit(9)).length;
  if (await n("who", who) >= 5 || await n("ip", from) >= 8) return { error: "Too many tries. Wait an hour, then try again." };
  const p = take(await db.rpc("ft_code_lookup", { p_first: first, p_last: last, p_email: email })), log = async (outcome: string, alerted = false) => take(await db.from("ft_code_asks").insert({ lead_id: p?.lead || null, who, ip: from, outcome, alerted }));
  if (!p) { await log("none"); return { outcome: "none" }; }
  const day = take(await db.from("ft_code_asks").select("outcome,alerted,at").eq("lead_id", p.lead).gt("at", new Date(Date.now() - 864e5).toISOString()));
  let why = p.ended ? "Their pre-approval has ended." : "Their pre-approval isn't finished.";
  if (p.approved) {
    const past = day.filter((x: any) => x.outcome === "sent"); if (past.some((x: any) => Date.now() - Date.parse(x.at) < 6e5) || past.length >= 3) { await log("repeat"); return { outcome: "sent" }; }
    const until = Date.parse(p.until || "") > Date.now() ? Date.parse(p.until) : Date.now() + 90 * 864e5, s = await issue(p.lead, until, true);
    if (s?.sent === "sent") { await log("sent"); return { outcome: "sent" }; } why = "They are approved, but we couldn't text the code to the phone on file.";
  }
  let told = day.some((x: any) => x.alerted); // one email a day per buyer, however often they try
  const fresh = !told && p.officer?.email; if (fresh) told = await mail(p.officer.email, `${p.first} ${p.last} asked for a pre-approval code`, `${p.first} ${p.last} just tried to get their pre-approval code in the First-Time Homebuyers app.\n\n${why}\n\nPhone: ${p.phone || "none on file"}\nEmail: ${p.email}\n\nPlease follow up with them. They were told to contact you.`);
  await log(p.approved ? "failed" : "waiting", !!fresh && told); return { outcome: p.approved ? "failed" : "waiting", told };
}

// ---- Profile photos. The file goes straight to storage, then we look inside it before anyone sees it.
// A buyer's own photo: private, replaced or deleted by them alone.
async function selfie(c: any, b: any) {
  const save = async (path: string | null) => { const old = c.photo_path; take(await db.from("ft_clients").update({ photo_path: path }).eq("id", c.id)); c.photo_path = path; if (old && old !== path) take(await db.storage.from(BUCKET).remove([old])); };
  if (b.remove) { await save(null); return { ok: true }; }
  if (!b.id) { const ext = ({ "image/jpeg": "jpg", "image/png": "png" } as any)[String(b.type)]; if (!ext || !(Number(b.size) > 0 && Number(b.size) <= 8388608)) return { error: "Choose a JPG or PNG photo up to 8 MB." }; const id = `${crypto.randomUUID()}.${ext}`; return { id, url: take(await db.storage.from(BUCKET).createSignedUploadUrl(`${c.id}/photo-${id}`)).signedUrl }; }
  const no = { error: "That photo didn't come through. Try it again." }; if (!/^[0-9a-f-]{36}\.(jpg|png)$/.test(b.id)) return no;
  const path = `${c.id}/photo-${b.id}`, u = await db.storage.from(BUCKET).createSignedUrl(path, 60); if (u.error) return no;
  const h = new Uint8Array((await (await fetch(u.data.signedUrl, { headers: { Range: "bytes=0-7" } })).arrayBuffer()).slice(0, 8)); if (!(b.id.endsWith("png") ? h[0] === 137 && h[1] === 80 : h[0] === 255 && h[1] === 216)) { await db.storage.from(BUCKET).remove([path]); return no; }
  await save(path); return { ok: true };
}
const PHOTOS = "ft-photos";
async function photo(a: any, b: any) {
  if (!b.id) { const ext = ({ "image/jpeg": "jpg", "image/png": "png" } as any)[String(b.type)]; if (!ext || !(Number(b.size) > 0 && Number(b.size) <= 8388608)) return { error: "Choose a JPG or PNG photo up to 8 MB." }; const id = `${crypto.randomUUID()}.${ext}`; return { id, url: take(await db.storage.from(PHOTOS).createSignedUploadUrl(`${a.id}/${id}`)).signedUrl }; }
  if (!/^[a-f0-9-]{36}\.(jpg|png)$/.test(b.id)) return { error: "Choose a photo first." }; const path = `${a.id}/${b.id}`, no = { error: "That photo didn't come through. Try it again." };
  const u = await db.storage.from(PHOTOS).createSignedUrl(path, 60); if (u.error) return no;
  const r = await fetch(u.data.signedUrl, { headers: { Range: "bytes=0-7" } }), h = new Uint8Array((await r.arrayBuffer()).slice(0, 8)); if (!(b.id.endsWith("png") ? h[0] === 137 && h[1] === 80 : h[0] === 255 && h[1] === 216)) { await db.storage.from(PHOTOS).remove([path]); return no; }
  const old = String(a.photo_url || "").split(`/${PHOTOS}/`)[1]; a.photo_url = db.storage.from(PHOTOS).getPublicUrl(path).data.publicUrl; take(await db.from("ft_agents").update({ photo_url: a.photo_url }).eq("id", a.id)); if (old && old !== path) await db.storage.from(PHOTOS).remove([old]); return { ok: true };
}

// RealtorLeve and this app share one photo. Whoever is signed in there can only reach their own.
async function memberOf(b: any): Promise<any> {
  let source = ""; const key = String(b.session || ""), link = String(b.realtor || "");
  if (key.length > 20) {
    const s = take(await db.from("ws_sessions").select("workspace_id,email").eq("token_hash", await sha(key)).gt("expires_at", new Date().toISOString()).maybeSingle()); if (!s) return { error: "Log in again." };
    const mine = take(await db.from("ws_agents").select("id,email").eq("workspace_id", s.workspace_id).eq("active", true)).find((x: any) => String(x.email || "").toLowerCase() === String(s.email || "").toLowerCase()); source = mine ? mine.id : s.workspace_id; // someone on a team gets their own photo, never the owner's
  } else if (link.length > 20) source = take(await db.from("ws_realtors").select("member_workspace_id").eq("setup_token", link).eq("active", true).maybeSingle())?.member_workspace_id || "";
  const a = source ? take(await db.from("ft_agents").select("*").eq("source_id", source).in("role", ["agent", "owner"]).maybeSingle()) : null; return a || { member: false };
}
async function memberPhoto(b: any) {
  const a = await memberOf(b); if (!a.id) return a;
  if (b.step === "start" || b.step === "done") { const r: any = await photo(a, b.step === "start" ? { type: b.type, size: b.size } : { id: String(b.id || "-") }); if (!r.ok) return r; }
  return { member: true, first: a.first_name, photo: a.photo_url };
}

// The same showings and route, for the realtor inside RealtorLeve. It never says where the buyer starts from.
async function memberRoutes(b: any) {
  const a = await memberOf(b); if (!a.id) return a;
  const l = take(await db.from("ft_showings").select("slot,status,ft_homes(address,city,state,zip,lat,lng),ft_clients(first_name)").eq("agent_id", a.id).in("status", OPEN).gt("slot", new Date(Date.now() - 6 * 36e5).toISOString()).order("slot").limit(60)), days: any[] = [];
  for (const x of l) { const v = slotView(Date.parse(x.slot)), h = x.ft_homes, d = days.at(-1)?.day === v.day ? days.at(-1) : days[days.push({ day: v.day, stops: [] }) - 1], p = d.stops.at(-1), at = h.lat && h.lng ? { lat: Number(h.lat), lng: Number(h.lng) } : null; d.stops.push({ time: v.time, status: x.status, buyer: x.ft_clients.first_name, address: h.address, city: h.city, state: h.state, zip: h.zip, drive: p?.pt && at ? minutes(miles(p.pt, at)) : null, pt: at }); }
  days.forEach((d) => d.stops.forEach((x: any) => delete x.pt)); return { member: true, days };
}

// ---- Made-up people for the preview: each visitor gets their own set, gone in a day.
async function samplePro() {
  const day = new Date(Date.now() - 864e5).toISOString(); await db.from("ft_agents").delete().eq("sample", true).eq("active", false).lt("created_at", day);
  const token = hex(24), a = take(await db.from("ft_agents").insert({ sample: true, active: false, first_name: "Andre", last_name: "Sample", token_hash: await sha(token), token_expires: new Date(Date.now() + 864e5).toISOString(), hours: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, opens: "10:00", closes: "18:00" })) }).select("*").single());
  const slots = await times(a), kids = take(await db.from("ft_clients").insert(["Maya", "Luis", "Tessa"].map((first_name, i) => ({ sample: true, first_name, saved: [["S1", "S3"], ["S2"], []][i], phone: "305555010" + i, code_hash: "x", code_expires_at: new Date(Date.now() + 864e5).toISOString(), agent_id: a.id }))).select("id,first_name"));
  const id = (n: string) => kids.find((k: any) => k.first_name === n).id;
  take(await db.from("ft_showings").insert([["Maya", "S1", "pending", 1], ["Luis", "S2", "confirmed", 3], ["Tessa", "S3", "confirmed", 9]].map(([n, home_id, status, i]: any) => ({ client_id: id(n), home_id, agent_id: a.id, status, slot: new Date(slots[i]).toISOString() }))));
  take(await db.from("ft_messages").insert({ client_id: id("Maya"), agent_id: a.id, sender: "client", body: "Hi Andre, is there parking at the home?" }));
  await db.from("ft_groups").delete().like("code", "DEMO%").lt("made_at", day); await db.from("ft_devices").delete().like("id", "demo:%").lt("made_at", day); take(await db.from("ft_clients").update({ kept: true }).eq("id", id("Maya")));
  const g = take(await db.from("ft_groups").insert({ code: "DEMO" + hex(6), sample: true, agent_client: id("Maya") }).select("id").single()), two = [["Maya", ["S1", "S3"]], ["Joe", ["S1", "S6"]]].map(([name, saved]: any) => ({ id: "demo:" + hex(12), sample: true, name, saved, group_id: g.id })); take(await db.from("ft_devices").insert(two)); take(await db.from("ft_group_adds").insert(two.flatMap((t: any) => t.saved.map((home_id: string) => ({ group_id: g.id, device_id: t.id, name: t.name, home_id }))))); take(await db.from("ft_ratings").insert([[5, true], [5, true], [4, false]].map(([stars, on_time]) => ({ agent_id: a.id, buyer: "Sample", stars, on_time, helpful: true, again: true })))); return token;
}

// ---- Realtors, partners and the owner. They sign in with a texted code.
const eastern = () => { const p: any = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "numeric", hourCycle: "h23" }).formatToParts(new Date()).map((x) => [x.type, x.value])); return { day: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday), hour: +p.hour }; };
const CODE = () => String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, "0");
async function pros(b: any, reply: any, preview: boolean, review: boolean) {
  if (b.action === "pro_code") {
    const phone = ten(b.phone), a = phone.length === 10 ? take(await db.from("ft_agents").select("*").eq("phone", phone).eq("sample", false).eq("listed", false).eq("active", true).maybeSingle()) : null; if (phone.length !== 10) return reply({ error: "Enter your 10-digit mobile number." }, 400);
    if (a && !(a.login_sent && Date.now() - Date.parse(a.login_sent) < 6e4)) {
      const code = CODE(); take(await db.from("ft_agents").update({ login_hash: await codeHash(phone, code), login_expires: new Date(Date.now() + 6e5).toISOString(), login_sent: new Date().toISOString(), login_tries: 0 }).eq("id", a.id)); await tellPro(a, `Your sign-in code is ${code}. It works for 10 minutes. We'll never ask you for it.`);
    }
    return reply({ ok: true, sample: preview }); // the same answer for every number
  }
  if (b.action === "pro_login") {
    if (review || (preview && String(b.code).trim().toUpperCase() === "SAMPLE")) { if (take(await db.from("ft_agents").select("id").eq("sample", true).gt("created_at", new Date(Date.now() - 36e5).toISOString())).length > 100) return reply({ error: "The preview is busy. Try again in an hour." }, 429); const token = await samplePro(); return reply({ token }); }
    const phone = ten(b.phone), a = take(await db.from("ft_agents").select("*").eq("phone", phone).eq("sample", false).eq("listed", false).eq("active", true).maybeSingle()), no = () => reply({ error: "That code didn't work. Check it or ask for a new one." }, 401);
    if (!a?.login_hash || !take(await db.rpc("ft_login_try", { p_id: a.id })) || !same(await codeHash(phone, b.code), a.login_hash)) return no();
    const token = hex(24); take(await db.from("ft_agents").update({ token_hash: await sha(token), token_expires: new Date(Date.now() + 60 * 864e5).toISOString(), login_hash: null }).eq("id", a.id)); return reply({ token });
  }
  if (!String(b.action).startsWith("pro_")) return null;
  const a = b.desk === true ? await member(b) : /^[a-f0-9]{48}$/.test(b.pro_token || "") ? take(await db.from("ft_agents").select("*").eq("token_hash", await sha(b.pro_token)).gt("token_expires", new Date().toISOString()).maybeSingle()) : null;
  if (!a || (!a.active && !a.sample)) return reply({ error: "Sign in again.", signin: true }, 401);
  const realtor = ["agent", "owner"].includes(a.role);
  const board = async () => {
    const soon = new Date(Date.now() - 6 * 36e5).toISOString(), shows = realtor ? take(await db.from("ft_showings").select(`id,slot,status,client_id,ft_homes(${HOME},list_agent,list_phone),ft_clients(first_name,phone)`).eq("agent_id", a.id).in("status", OPEN).gt("slot", soon).order("slot")) : [];
    const mine = realtor ? take(await db.from("ft_clients").select("*").eq("agent_id", a.id).or(`code_expires_at.gt.${new Date().toISOString()},brand.not.is.null`)) : take(await db.from("ft_team").select("status,ft_clients(*)").eq("pro_id", a.id).order("chosen_at", { ascending: false })).map((x: any) => ({ ...x.ft_clients, status: x.status }));
    const last = take(await db.from("ft_messages").select("client_id,sender,body").eq("agent_id", a.id).order("id", { ascending: false }).limit(300));
    return { name: `${a.first_name} ${a.last_name}`, photo: a.photo_url, role: a.role, hours: a.hours, open: realtor ? (await times(a)).slice(0, 60).map(slotView) : [],
      showings: shows.map((s: any) => ({ id: s.id, ...slotView(Date.parse(s.slot)), h: s.ft_homes, status: s.status, client: s.ft_clients.first_name, phone: s.status === "pending" ? null : s.ft_clients.phone, address: s.ft_homes.address, city: `${s.ft_homes.city}, ${s.ft_homes.state}`, price: s.ft_homes.price, listing: { office: s.ft_homes.brokerage, agent: s.ft_homes.list_agent, phone: s.ft_homes.list_phone } })),
      clients: await Promise.all(mine.map(async (c: any) => ({ id: c.id, first: c.first_name, phone: c.phone, status: c.status, last: last.find((m: any) => m.client_id === c.id) || null, together: realtor ? await SHOP.watch(c) : null, saved: realtor ? (await favorites(c)).slice(0, 20).map((h: any) => ({ id: h.id, address: h.address, city: h.city, price: h.price, gone: h.gone })) : [], steps: realtor ? (await journey(c)).steps.map((s: any) => ({ id: s.id, title: s.title, done: s.done, due: s.due })) : [], files: realtor ? (await docs(c)).files.filter((f: any) => f.shared || f.kind in DOCS).map((f: any) => (f.shared ? f : { kind: f.kind, name: f.name, shared: false })) : [] }))) };
  };
  const theirs = async (id: unknown) => { const c = take(await db.from("ft_clients").select("*").eq("id", String(id)).maybeSingle()); if (!c) return null; if (realtor) return c.agent_id === a.id ? c : null; return take(await db.from("ft_team").select("client_id").eq("client_id", c.id).eq("pro_id", a.id).maybeSingle()) ? c : null; };
  const lost = () => reply({ error: "That client isn't with you anymore." }, 404);
  if (b.action === "pro_board") return reply(await board());
  if (b.action === "pro_out") { take(await db.from("ft_agents").update({ token_hash: null }).eq("id", a.id)); return reply({ ok: true }); }
  if (b.action === "pro_photo") { // your own, or anyone's from the office
    const to = b.person && a.role === "owner" ? await agentOf(String(b.person)) : a; if (!to) return reply({ error: "That person isn't on your team." }, 404);
    const r: any = await photo(to, b); return reply(r.ok && !b.person ? await board() : r, r.error ? 400 : 200);
  }
  if (b.action === "pro_answer") {
    const s = take(await db.from("ft_showings").select("*").eq("id", String(b.id)).eq("agent_id", a.id).in("status", OPEN).maybeSingle()); if (!s) return reply({ error: "That showing changed. Pull up the list again.", stale: true }, 409);
    const to = { yes: ["pending", "accepted"], set: ["accepted", "confirmed"], no: ["pending", "declined"], unavailable: ["accepted", "declined"], cancel: ["confirmed", "declined"] }[b.answer as string]; if (!to || s.status !== to[0]) return reply({ error: "That was already answered." }, 409);
    const done = take(await db.from("ft_showings").update({ status: to[1], answered_at: new Date().toISOString() }).eq("id", s.id).eq("status", to[0]).select("id")); if (!done.length) return reply({ error: "That was already answered." }, 409);
    const x = await showing(s.id);
    if (b.answer === "set" && !(await settled(s.tour_id))) await tell(x.ft_clients, `Your showing is confirmed.\n\n${x.ft_homes.address}, ${x.ft_homes.city}\n${when(x.slot)}\n\n${a.first_name} will meet you there.`);
    if (b.answer === "no") await passOn(s); if (b.answer === "unavailable" || b.answer === "cancel") await tell(x.ft_clients, `${x.ft_homes.address} can't be shown on ${when(x.slot)}. Open the app to pick another time.`); if (b.answer === "unavailable" && s.tour_id && take(await db.from("ft_showings").select("id").eq("tour_id", s.tour_id).in("status", ["confirmed"]).limit(1)).length) await settled(s.tour_id);
    return reply(await board());
  }
  if (b.action === "pro_move") {
    const w: any = realtor ? await change(a, b) : { error: "Only the agent can do that." }; if (w.error) return reply(w, 409); if (!b.sure || w.open) return reply({ open: w.open, day: w.day, stops: w.stops });
    if (JSON.stringify(w.stops.map((x: any) => [x.id, x.at])) !== JSON.stringify(b.sure)) return reply({ stops: w.stops, fresh: true }); // something changed since they looked, so show it again
    if (!take(await db.rpc("ft_move", { p_agent: a.id, p_ids: w.stops.map((x: any) => x.id), p_slots: w.stops.map((x: any) => x.at), p_set: w.it.id }))) return reply({ error: "Your calendar just changed. Try that again." }, 409);
    const c = take(await db.from("ft_clients").select("*").eq("id", w.it.client_id).single()); await tell(c, `${a.first_name} updated your showings so the route still makes sense.\n\n${w.stops.map((x: any) => `${x.day}, ${x.time}: ${x.h.address}`).join("\n")}\n\nIf a time doesn't work, open the app to change it.`); return reply(await board());
  }
  if (b.action === "pro_hours") {
    const h = (Array.isArray(b.hours) ? b.hours : []).slice(0, 14).filter((x: any) => Number.isInteger(x.weekday) && x.weekday >= 0 && x.weekday < 7 && /^\d\d:00$/.test(x.opens) && /^\d\d:00$/.test(x.closes) && x.opens < x.closes).map((x: any) => ({ weekday: x.weekday, opens: x.opens, closes: x.closes }));
    take(await db.from("ft_agents").update({ hours: h }).eq("id", a.id)); a.hours = h; return reply(await board());
  }
  if (b.action === "pro_doc") { const c = realtor && await theirs(b.client); if (!c || !c.shared.includes(b.kind)) return lost(); const v = await docView(c, b.kind); return v ? reply(v) : reply({ error: "Nothing is there yet." }, 404); }
  if (b.action === "pro_step") { const c = realtor && await theirs(b.client); if (!c) return lost(); await mark(c, b); return reply(await board()); }
  if (b.action === "pro_talk" || b.action === "pro_say") { const c = await theirs(b.client); if (!c) return lost(); if (b.action === "pro_say") await say(c, a, "agent", b.body); return reply({ talk: await talk(c.id, a.id) }); }
  if (b.action === "pro_status") { if (!["new", "working", "done"].includes(b.status)) return lost(); take(await db.from("ft_team").update({ status: b.status }).eq("client_id", String(b.client)).eq("pro_id", a.id)); return reply(await board()); }

  // Owner only from here.
  if (a.role !== "owner") return reply({ error: "Only the owner can do that." }, 403);
  const desk = async () => { const s = take(await db.from("ft_settings").select("*").single()), feeds = take(await db.from("ft_feeds").select("id,name,state,provider,dataset,active,visible,disclaimer,loading_since,loaded_at,synced_at,error").order("name"));
    for (const f of feeds) f.homes = (await db.from("ft_homes").select("id", { count: "exact", head: true }).eq("feed_id", f.id).eq("status", "Active")).count;
    const people = take(await db.from("ft_agents").select("id,role,first_name,last_name,company,phone,license,website,cities,active,shows,source,photo_url").eq("sample", false).eq("listed", false).order("created_at")), buyers = take(await db.from("ft_clients").select("id,first_name,phone,city,code_expires_at,signed_at,own_pay,asked_terms,ft_agents(first_name)").eq("sample", false).order("created_at", { ascending: false }).limit(200)), sent = buyers.length ? take(await db.from("ft_documents").select("id,client_id,kind,label,saved_at").in("client_id", buyers.map((x: any) => x.id)).not("lender_at", "is", null).not("saved_at", "is", null).order("saved_at", { ascending: false })) : []; buyers.forEach((x: any) => { const l = sent.filter((y: any) => y.client_id === x.id); x.papers = l.filter((y: any, i: number) => y.kind === "other" || l.findIndex((z: any) => z.kind === y.kind) === i).map((y: any) => ({ id: y.id, name: y.label || "Purchase contract" })); });
    const todo = [[feeds.some((f: any) => f.visible), "Home feed on"], [people.some((p: any) => p.active && (p.role === "agent" || p.shows)), "At least one realtor"], [!!(s.agreement_text && s.agreement_pay), "Buyer agreement added"]].map(([ok, t]) => ({ ok, t }));
    const scores = take(await db.rpc("ft_scores")), reviews = take(await db.from("ft_ratings").select("agent_id,buyer,stars,on_time,helpful,again,comment,created_at,ft_agents!inner(sample)").eq("ft_agents.sample", false).order("created_at", { ascending: false }).limit(300));
    const companies = take(await db.from("ft_agents").select("id,role,company,phone,areas,online_url,active").eq("listed", true).order("role").order("created_at")), calls = take(await db.from("ft_calls").select("id,kind,buyer,ask,status,result,created_at,ft_agents(company)").is("practice", null).order("created_at", { ascending: false }).limit(30));
    return { live: s.live, companies, calls, ...(OUTSIDE ? { lenders: await LENDER.list(), lender_checks: CHECKS } : {}), scores, reviews, todo, wires: take(await db.rpc("ft_wires")), agreement: { text: s.agreement_text, pay: s.agreement_pay }, feeds, people, buyers }; };
  if (b.action === "pro_desk") return reply(await desk());
  if (b.action === "pro_live") { const d = await desk(); if (b.on && d.todo.some((t: any) => !t.ok)) return reply({ error: "Finish the list first." }, 409); take(await db.from("ft_settings").update({ live: !!b.on }).eq("id", true)); return reply(await desk()); }
  if (b.action === "pro_terms") { // one buyer's own rate, before they sign. Blank goes back to the default.
    const pay = String(b.pay || "").trim().slice(0, 200), c = take(await db.from("ft_clients").update({ own_pay: pay || null, asked_terms: null }).eq("id", String(b.client)).eq("sample", false).is("signed_at", null).select("*").maybeSingle()); if (!c) return reply({ error: "They already signed, so these terms can't change here." }, 409);
    await tell(c, "Your buyer agreement was updated. Open the app to review it."); return reply(await desk());
  }
  if (b.action === "pro_agreement") { const t = String(b.text || "").trim().slice(0, 40000), pay = String(b.pay || "").trim().slice(0, 200); if (!t || !pay) return reply({ error: "Add the agreement and what your realtor is paid." }, 400); take(await db.from("ft_settings").update({ agreement_text: t, agreement_pay: pay, agreement_version: new Date().toISOString() }).eq("id", true)); return reply(await desk()); }
  if (b.action === "pro_person") {
    const p = b.person || {}, v = (k: string, n = 80) => String(p[k] || "").trim().slice(0, n) || null, row: any = { role: v("role"), first_name: v("first_name"), last_name: v("last_name"), company: v("company"), phone: ten(p.phone), license: v("license"), website: /^https:\/\//.test(p.website || "") ? v("website", 200) : null, cities: String(p.cities || "").split(",").map((x) => x.trim()).filter(Boolean).slice(0, 40), active: p.active !== false, shows: p.role === "owner" && p.shows === true };
    if (!["agent", "owner", ...Object.keys(PROS)].includes(row.role) || !row.first_name || !row.last_name || row.phone.length !== 10) return reply({ error: "Add a role, first name, last name and mobile number." }, 400); if (["agent", "insurance", "title", "inspector"].includes(row.role) && !row.license) return reply({ error: "Add their license number." }, 400);
    if (p.id === a.id && (row.role !== "owner" || !row.active)) return reply({ error: "You can't remove yourself as the owner." }, 409);
    if (!p.id && row.role === "agent") row.hours = [1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, opens: "10:00", closes: "18:00" }));
    const r = p.id ? await db.from("ft_agents").update(row).eq("id", p.id).eq("sample", false) : await db.from("ft_agents").insert(row); if (r.error) return reply({ error: r.error.code === "23505" ? "Someone already uses that mobile number." : "That didn't save. Try again." }, 409); return reply(await desk());
  }
  if (b.action === "pro_company") { take(await db.from("ft_agents").update({ active: !!b.on }).eq("id", String(b.id)).eq("listed", true)); return reply(await desk()); }
  if (b.action === "pro_daisy") { // Daisy calls one company for one buyer
    const v = (k: string, n = 160) => String(b[k] || "").trim().slice(0, n), p = take(await db.from("ft_agents").select("*").eq("id", v("company")).eq("listed", true).eq("active", true).maybeSingle()), c = v("client") ? take(await db.from("ft_clients").select("id").eq("id", v("client")).eq("sample", false).maybeSingle()) : null, h = eastern();
    if (!p || v("buyer").length < 3 || v("address").length < 8) return reply({ error: "Add the company, the buyer's full name and the home's address." }, 400); if (b.ok !== "on" && b.ok !== true) return reply({ error: "The buyer has to say yes before Daisy shares their details." }, 400);
    if (p.role === "inspector" && !v("days")) return reply({ error: "Add the days that work for the buyer." }, 400); if (h.day === 0 || h.hour < 9 || h.hour >= 18) return reply({ error: "Daisy calls companies Monday to Saturday, 9 AM to 6 PM Eastern." }, 409);
    if (take(await db.from("ft_calls").select("id").eq("pro_id", p.id).eq("status", "dialing").gt("created_at", new Date(Date.now() - 8 * 6e4).toISOString())).length) return reply({ error: "Daisy is already on the phone with them." }, 409);
    const k = take(await db.from("ft_calls").insert({ client_id: c?.id || null, pro_id: p.id, kind: p.role, buyer: v("buyer", 80), ask: { address: v("address"), days: v("days"), facts: v("facts", 300) } }).select("id").single());
    const r = await fetch(env("SUPABASE_URL") + "/functions/v1/ft-call", { method: "POST", headers: { "Content-Type": "application/json", "x-worker-secret": String(take(await db.rpc("prephub_autopilot_secret")) || "") }, body: JSON.stringify({ action: "dial", id: k.id }), signal: AbortSignal.timeout(30000) }).then((x) => x.json()).catch(() => null);
    return r?.ok ? reply(await desk()) : reply({ error: "The call didn't go out. Try again in a minute." }, 502);
  }
  if (b.action === "pro_find") { const q = String(b.q || "").trim().replace(/[%_\\,()."]/g, " ").trim(), d = q.replace(/\D/g, ""); if (q.length < 3) return reply({ leads: [] }); return reply({ leads: take(await db.from("prephub_leads").select("id,first_name,last_name,phone,city").or(d.length >= 7 ? `phone.ilike."%${d.slice(-7, -4)}%${d.slice(-4)}%"` : `first_name.ilike."${q}%",last_name.ilike."${q}%",email.ilike."${q}%"`).order("created_at", { ascending: false }).limit(12)) }); }
  if (b.action === "pro_issue") { const r = await issue(String(b.lead || ""), Date.parse(b.expires || "")); return r ? reply({ ...r, desk: await desk() }) : reply({ error: "Needs a buyer with a phone number and the day the pre-approval ends." }, 400); }
  if (b.action === "pro_lender" && !OUTSIDE) return reply({ error: "This is turned off." }, 403);
  if (b.action === "pro_lender") { const e = await LENDER.decide(a, b); return e ? reply({ error: e }, 400) : reply(await desk()); }
  if (b.action === "pro_paper") { const f = take(await db.from("ft_documents").select("path").eq("id", String(b.id)).not("lender_at", "is", null).maybeSingle()); return f ? reply({ url: take(await db.storage.from(BUCKET).createSignedUrl(f.path, 120)).signedUrl }) : reply({ error: "The buyer took that one back." }, 404); }
  if (b.action === "pro_letter" || b.action === "pro_letter_done") { const c = take(await db.from("ft_clients").select("*").eq("id", String(b.client)).maybeSingle()); if (!c) return lost(); if (b.action === "pro_letter") { const r: any = await docReserve(c, { ...b, kind: "pre_approval" }, "lender"); return reply(r, r.error ? 400 : 200); } return (await docDone(c, String(b.id || ""))) ? reply({ ok: true }) : reply({ error: "That file didn't come through. Try it again." }, 400); }
  if (b.action === "pro_feed") {
    const f = b.feed || {}, id = String(f.id || f.name || "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 30), key = String(f.key || "").trim(), old = take(await db.from("ft_feeds").select("*").eq("id", id).maybeSingle());
    if (id.length < 2 || !(f.provider in PROVIDERS) || !/^[A-Z]{2}$/.test(f.state || "") || (f.provider !== "trestle" && !f.dataset) || (!key && !old)) return reply({ error: "Add the MLS name, state, connection, dataset code and key." }, 400);
    const row: any = { id, name: String(f.name).slice(0, 80), state: f.state, provider: f.provider, dataset: String(f.dataset || "").slice(0, 60), disclaimer: String(f.disclaimer || "").trim().slice(0, 3000) || null }, use = key || take(await db.rpc("ft_feed_key", { p_id: id }));
    try { const probe = { ...row, skip: 0, loading_since: new Date().toISOString() }, j = await feedPage(probe, await feedLogin(probe, use), 50), n = j.value.map((x: any) => mapHome(x, row)).filter((x: any) => x && (!x.gone || x.type)).length; if (!j.value.length) return reply({ error: "The key works, but the MLS sent no homes. Check the dataset code." }, 400); if (!n) return reply({ error: "The key works, but none of the first homes could be shown. Ask the MLS if this key has listing photos and office names." }, 400); if (!j.value.some((x: any) => x.PropertySubType)) return reply({ error: "The key works, but this MLS isn't sending the home type, so we can't leave out condos. Ask them to turn on PropertySubType." }, 400); } catch (e: any) { return reply({ error: e.message }, 400); }
    take(await db.from("ft_feeds").upsert({ ...row, active: true, ...(old && old.provider === row.provider && old.dataset === row.dataset ? {} : { loaded_at: null, loading_since: null, cursor: null, skip: 0, next_url: null }) })); if (key) take(await db.rpc("ft_feed_key_set", { p_id: id, p_key: key })); return reply(await desk());
  }
  if (b.action === "pro_feed_show") { const f = take(await db.from("ft_feeds").select("*").eq("id", String(b.id)).maybeSingle()); if (!f || (b.on && !f.loaded_at)) return reply({ error: "It's still loading homes. Try again when it's done." }, 409); if (b.on && !f.disclaimer) return reply({ error: "Add the notice the MLS requires first." }, 409); take(await db.from("ft_feeds").update({ visible: !!b.on, active: !!b.on || !!b.keep }).eq("id", f.id)); return reply(await desk()); }
  return reply({ error: "Unknown request" }, 400);
}

const SHOP = shop({ db, take, sha, spot, HOME: HOME.split(",kind,")[0], LETTERS });
// ---- Every minute, only when there is work.
async function tick(live: boolean) {
  const out: any = { feeds: {}, passed: 0, codes: 0 };
  for (const s of take(await db.from("ft_showings").select("*").eq("status", "pending").lt("asked_at", new Date(Date.now() - 3 * 36e5).toISOString()).limit(20))) { await passOn(s); out.passed++; }
  if (live) for (const id of take(await db.rpc("ft_approved"))) { if (await issue(typeof id === "string" ? id : id.ft_approved, Date.now() + 90 * 864e5)) out.codes++; }
  const now = Date.now(), f = take(await db.from("ft_feeds").select("*").eq("active", true).order("synced_at", { nullsFirst: true })).find((x: any) => x.loading_since || !x.synced_at || now - Date.parse(x.synced_at) > 6e5);
  if (f) {
    // Claim it, so two ticks never load the same MLS at once.
    const at = new Date().toISOString(), claim = db.from("ft_feeds").update({ synced_at: at }).eq("id", f.id), got = take(await (f.synced_at ? claim.eq("synced_at", f.synced_at) : claim.is("synced_at", null)).select("id"));
    if (got.length && !(f.synced_at && now - Date.parse(f.synced_at) < 5e4)) out.feeds[f.id] = await sync(f, { key: async () => take(await db.rpc("ft_feed_key", { p_id: f.id })), save: async (x: any) => take(await db.from("ft_feeds").update({ cursor: x.cursor, skip: x.skip, next_url: x.next_url, loading_since: x.loading_since, loaded_at: x.loaded_at, synced_at: new Date().toISOString(), error: x.error }).eq("id", x.id)),
      put: async (r: any[]) => take(await db.from("ft_homes").upsert(r)), drop: async (ids: string[]) => take(await db.from("ft_homes").update({ status: "Removed" }).in("id", ids)), sweep: async (before: string) => take(await db.from("ft_homes").update({ status: "Removed" }).eq("feed_id", f.id).eq("status", "Active").lt("seen_at", before)) });
  }
  return out;
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin") || "";
  const headers: Record<string, string> = { "Content-Type": "application/json", "Cache-Control": "no-store", Vary: "Origin",
    ...(SITES.includes(origin) ? { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "content-type,authorization", "Access-Control-Allow-Methods": "POST,OPTIONS" } : {}) };
  const reply = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method === "GET" && new URL(req.url).searchParams.has("cal")) try { return await calendar(new URL(req.url).searchParams); } catch (e) { console.error("ft-homes cal", e instanceof Error ? e.message : e); return new Response("Try again.", { status: 500 }); }
  if (req.method !== "POST") return reply({ error: "POST only" }, 405);
  try {
    const raw = await req.text(); if (raw.length > 60000) return reply({ error: "Too large" }, 413);
    const b = JSON.parse(raw);
    const set = take(await db.from("ft_settings").select("live,preview_hash,review_hash,rate,rate_on,rate_tried").single());
    const keyed = !!b.preview && same(await sha(String(b.preview)), set.preview_hash || ""), preview = keyed || (b.app === true && !set.live); // before launch the app shows made-up homes
    if (b.action === "state") return reply({ live: set.live, preview });
    if (b.action === "member_routes") { const r: any = await memberRoutes(b); return reply(r, r.error ? 400 : 200); }
    if (b.action === "member_photo") { const r: any = await memberPhoto(b); return reply(r, r.error ? 400 : 200); }
    if (b.action === "steps") return reply({ steps: plain() });
    if (b.action === "tick") { if (!same(req.headers.get("x-worker-secret") || "", take(await db.rpc("prephub_autopilot_secret")))) return reply({ error: "No." }, 403); const out = await tick(set.live); await SHOP.rate(set); if (set.live) (out as any).alerts = await SHOP.alerts(Number(fmt(Date.now(), { hour: "numeric", hourCycle: "h23" }))); return reply(out); }
    const review = !!b.code && same(await sha(String(b.code).trim().toUpperCase()), set.review_hash || ""); // the app store reviewer sees made-up people, even after launch
    if (["lender_code", "lender_in", "lender_home", "lender_agree", "lender_open"].includes(b.action)) return OUTSIDE ? await LENDER.door(b, reply) : reply({ error: "This is turned off." }, 403);
    const office = await pros(b, reply, preview, review); if (office) return office;

    // The same documents, for a buyer signed in on the loan side.
    // What buyers sent their lender, for the loan team in their own workspace.
    if (b.action === "loan_papers") {
      const l = take(await db.rpc("ft_loan_papers", { p_token: String(b.session || "") })); if (!l) return reply({ error: "Log in again." }, 401); if (!b.id) return reply({ papers: l });
      const p = l.find((x: any) => x.id === b.id), prep = p?.src === "prep", f = p && take(await db.from(prep ? "prephub_documents" : "ft_documents").select(prep ? "path:storage_path,mime:mime_type" : "path,mime").eq("id", p.id).single()); return f ? reply({ type: f.mime, url: take(await db.storage.from(prep ? "prephub-documents" : BUCKET).createSignedUrl(f.path, 120)).signedUrl }) : reply({ error: "The buyer took that one back." }, 404);
    }
    if (["loan_docs", "loan_share", "loan_view"].includes(b.action)) {
      const { data: u } = await db.auth.getUser((req.headers.get("authorization") || "").replace(/^Bearer /, "")); if (!u?.user) return reply({ error: "Sign in first." }, 401);
      const ids = take(await db.from("prephub_leads").select("id").eq("user_id", u.user.id)).map((x: any) => x.id), k = ids.length ? take(await db.from("ft_clients").select("*").in("lead_id", ids).order("created_at", { ascending: false }).limit(1))[0] : null;
      if (!k) return reply({ files: [], none: true }); if (b.action === "loan_view") { const v = await docView(k, b.kind); return v ? reply(v) : reply({ error: "Nothing is there yet." }, 404); }
      if (b.action === "loan_share" && await isDoc(k, b.kind)) { k.shared = b.on ? [...new Set([...k.shared, b.kind])] : k.shared.filter((x: string) => x !== b.kind); take(await db.from("ft_clients").update({ shared: k.shared }).eq("id", k.id)); }
      return reply({ files: (await docs(k)).files });
    }
    // A realtor testing the tools with their own client: they act for that client, and only for that client.
    const mine_ = b.desk === true ? await member(b) : null, deskC = mine_ && /^[0-9a-f-]{36}$/.test(String(b.client)) ? take(await db.from("ft_clients").select("*").eq("id", b.client).eq("agent_id", mine_.id).maybeSingle()) : null;
    if (b.desk === true && !deskC) return reply({ error: "Sign in again.", signin: true }, 401);
    if (!set.live && !preview && !deskC) return reply({ error: "Home search isn't open yet.", closed: true }, 403);
    const sample = deskC ? deskC.sample : preview; // the preview never touches real homes, clients or realtors

    const RATE = { rate: Number(set.rate), on: set.rate_on };
    if (b.action === "device") return reply({ device: hex(20) }); // a phone's own secret, made here because it has to be truly random
    if (b.action === "home") { const r = await SHOP.home(b.id, sample, RATE); return r ? reply(r) : reply({ error: "That home is no longer listed." }, 404); }
    if (b.action === "near") { const r = await SHOP.near(b.q); return r ? reply(r) : reply({ error: "We couldn't find that address. Add the street, city and state." }, 404); }
    if (b.action === "kit" || b.action === "pair" || (b.action === "alert_test" && sample)) { const who = b.action === "pair" && b.op === "agent" && b.on !== false && /^[a-f0-9]{48}$/.test(b.token || "") ? take(await db.from("ft_clients").select("*").eq("token_hash", await sha(b.token)).eq("sample", sample).gt("code_expires_at", new Date().toISOString()).maybeSingle()) : null;
      const r: any = await (b.action === "kit" ? SHOP.kit(b, sample) : b.action === "pair" ? SHOP.pair(b, sample, who) : SHOP.test(b, sample)); return reply(r, r.error ? 400 : 200); }
    if (b.action === "search") {
      const by = order(b.sort);
      // The app asks for a page at a time and keeps going as they scroll. Everyone else gets the first 100.
      const size = Math.min(Math.max(Math.round(Number(b.size)) || 100, 1), 100), skip = Math.min(Math.max(Math.round(Number(b.skip)) || 0, 0), DEEP - size);
      let q = narrow(SHOP.from(b, { count: "exact" }).is("mine", null).eq("sample", sample).eq("status", "Active"), b).order(by[0], { ascending: by[1], nullsFirst: false }).order("id").range(skip, skip + size - 1);
      const feeds = sample ? [] : take(await db.from("ft_feeds").select("id,name,disclaimer,logo_url,synced_at").eq("visible", true)); if (!sample) q = q.in("feed_id", feeds.map((f: any) => f.id));
      const got: any = await q; if (got.error?.code === "PGRST103") return reply({ homes: [], total: skip, feeds: [] }); const rows = take(got), total = got.count ?? rows.length;
      return reply({ homes: rows, total, rate: RATE, next: skip + rows.length < Math.min(total, DEEP) ? skip + rows.length : null, feeds: feeds.map((f: any) => ({ id: f.id, name: f.name, note: f.disclaimer, logo: f.logo_url, on: f.synced_at && when(f.synced_at) })) });
    }
    if (b.action === "resend") { // the preview shows both answers and never looks anyone up
      if (sample || review) return reply({ outcome: /wait/i.test(String(b.email)) ? "waiting" : "sent", told: true });
      const r: any = await resend(b, (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "none"); return reply(r, r.error ? 400 : 200);
    }
    if (b.action === "unlock") {
      const phone = ten(b.phone), no = () => reply({ error: "That code and mobile number don't match. Check your text and try again." }, 401);
      if (review || (preview && String(b.code).trim().toUpperCase() === "SAMPLE")) {
        if (take(await db.from("ft_clients").select("id").eq("sample", true).gt("created_at", new Date(Date.now() - 36e5).toISOString())).length > 300) return reply({ error: "The preview is busy. Try again in an hour." }, 429);
        const token = hex(24), c = take(await db.from("ft_clients").insert({ sample: true, first_name: "Maya", phone: "3055550100", code_hash: await sha(hex(8)), code_expires_at: new Date(Date.now() + 864e5).toISOString(), token_hash: await sha(token) }).select("*").single());
        // Preview clients last a day.
        await db.from("ft_clients").delete().eq("sample", true).lt("code_expires_at", new Date().toISOString());
        c.agent_id = take(await db.rpc("ft_assign", { p_client: c.id })); return reply({ token, ...(await me(c)) });
      }
      if (sample || phone.length !== 10) return no();
      const want = await codeHash(phone, b.code);
      for (const c of take(await db.from("ft_clients").select("*").eq("phone", phone).eq("sample", false).order("created_at", { ascending: false }).limit(3))) {
        if (!take(await db.rpc("ft_try", { p_id: c.id }))) return reply({ error: "Too many tries. Wait an hour, then try again." }, 429);
        if (!same(want, c.code_hash)) continue;
        if (Date.parse(c.code_expires_at) < Date.now()) return reply({ error: "Your pre-approval has ended. Book a call to renew it." }, 410);
        const token = hex(24); take(await db.from("ft_clients").update({ token_hash: await sha(token), tries: 0 }).eq("id", c.id));
        c.agent_id = take(await db.rpc("ft_assign", { p_client: c.id })); return reply({ token, ...(await me(c)) });
      }
      return no();
    }

    // From here on the person has unlocked showings.
    if (!deskC && !/^[a-f0-9]{48}$/.test(b.token || "")) return reply({ error: "Enter your pre-approval code first.", locked: true }, 401);
    if (deskC) deskC.kept = deskC.own = true; // inside the tools the realtor shows their own client, nobody else is picked
    const c = deskC || take(await db.from("ft_clients").select("*").eq("token_hash", await sha(b.token)).maybeSingle());
    if (!c || (!deskC && Date.parse(c.code_expires_at) < Date.now())) return reply({ error: "Enter your pre-approval code again.", locked: true }, 401);
    if (b.action === "me") return reply(await me(c));
    if (b.action === "photo") { const r: any = await selfie(c, b); return r.ok ? reply(await me(c)) : reply(r, r.error ? 400 : 200); }
    if (b.action === "different") {
      const before = c.agent_id; c.agent_id = take(await db.rpc("ft_assign", { p_client: c.id, p_switch: true })); const changed = before !== c.agent_id;
      if (changed) { take(await db.from("ft_clients").update({ kept: false }).eq("id", c.id)); c.kept = false; c.past_agents = [...c.past_agents, before]; }
      return reply({ ...(await me(c)), changed });
    }
    if (b.action === "rate") { // one rating per showing, only by the person who was there
      const stars = Number(b.stars), yn = (x: any) => (typeof x === "boolean" ? x : null); if (!Number.isInteger(stars) || stars < 1 || stars > 5) return reply({ error: "Tap a star first." }, 400);
      const w = await me(c); if (!w.rate || w.rate.id !== b.showing) return reply(w); const s = take(await db.from("ft_showings").select("id,agent_id").eq("id", w.rate.id).single());
      const r = await db.from("ft_ratings").insert({ showing_id: s.id, agent_id: s.agent_id, buyer: c.first_name, stars, on_time: yn(b.on_time), helpful: yn(b.helpful), again: yn(b.again), comment: String(b.comment || "").trim().slice(0, 1000) || null }); if (r.error && r.error.code !== "23505") throw Error(r.error.message); return reply(await me(c));
    }
    if (b.action === "keep") { // "Set my agent": they stay together from here on
      if (!c.agent_id) return reply({ error: "Book a showing first." }, 409); if (!c.kept) { take(await db.from("ft_clients").update({ kept: true }).eq("id", c.id)); c.kept = true; await tellPro(await agentOf(c.agent_id), `${c.first_name} set you as their agent. You'll work together the rest of the way.`); } return reply(await me(c));
    }
    if (b.action === "sign") {
      const name = String(b.name || "").trim().replace(/\s+/g, " ").slice(0, 120); if (!/\S+\s+\S+/.test(name)) return reply({ error: "Type your first and last name." }, 400);
      const a = await agreement(c.sample); if (!a) return reply({ error: "Signing isn't open yet." }, 403); // a draft is never signed for real
      const row = { signed_name: name, signed_at: new Date().toISOString(), signed_version: a.version, signed_text: a.text, signed_pay: c.own_pay || a.pay, asked_terms: null }; Object.assign(c, row); // the exact words they agreed to are kept
      take(await db.from("ft_clients").update(row).eq("id", c.id)); return reply(await me(c));
    }
    if (b.action === "saves") { // add: homes to keep, drop: homes to remove
      const ids = (x: unknown) => (Array.isArray(x) ? x : []).filter((y) => typeof y === "string" && y.length < 140).slice(0, 100), drop = ids(b.drop); let add = ids(b.add).filter((x) => !drop.includes(x));
      if (add.length) add = take(await db.from("ft_homes").select("id").in("id", add).in("sample", c.sample ? [true, false] : [false])).map((x: any) => x.id).sort((x: string, y: string) => add.indexOf(x) - add.indexOf(y));
      if (add.length || drop.length) { c.saved = [...new Set([...add, ...c.saved])].filter((x) => !drop.includes(x as string)).slice(0, 100); take(await db.from("ft_clients").update({ saved: c.saved }).eq("id", c.id)); }
      return reply({ homes: await favorites(c) });
    }
    if (b.action === "docs") return reply(await docs(c));
    if (b.action === "share") {
      if (!(await isDoc(c, b.kind))) return reply({ error: "Unknown document" }, 400); c.shared = b.on ? [...new Set([...c.shared, b.kind])] : c.shared.filter((x: string) => x !== b.kind);
      take(await db.from("ft_clients").update({ shared: c.shared }).eq("id", c.id)); return reply(await docs(c));
    }
    if (b.action === "doc_view") { const v = await docView(c, b.kind); return v ? reply(v) : reply({ error: "Nothing is there yet." }, 404); }
    if (b.action === "lend") { // to the lender, one document at a time
      const q = db.from("ft_documents").select("id").eq("client_id", c.id).not("saved_at", "is", null), f = b.kind === "purchase_contract" || otherId(b.kind) ? take(await (otherId(b.kind) ? q.eq("id", otherId(b.kind)).eq("kind", "other") : q.eq("kind", b.kind)).order("saved_at", { ascending: false }).limit(1))[0] : null;
      if (!f) return reply({ error: "Add that document first." }, 400); if (b.to === "theirs" && !OUTSIDE) return reply({ error: "Documents only go to your DPA Help Center lender right now." }, 403); if (b.to === "theirs") { const e = await LENDER.send(c, f.id, !!b.on); return e ? reply({ error: e }, 409) : reply(await docs(c)); } take(await db.from("ft_documents").update({ lender_at: b.on ? new Date().toISOString() : null }).eq("id", f.id)); return reply(await docs(c));
    }
    if (["lender_ask", "lender_drop"].includes(b.action) && !OUTSIDE) return reply({ error: "Documents only go to your DPA Help Center lender right now." }, 403);
    if (b.action === "lender_ask") { const e = await LENDER.ask(c, b); return e ? reply({ error: e }, 400) : reply(await docs(c)); }
    if (b.action === "lender_drop") { await LENDER.drop(c); return reply(await docs(c)); }
    if (b.action === "doc_remove") { // only the documents they named themselves
      const id = otherId(b.kind), f = id && take(await db.from("ft_documents").select("id,path").eq("client_id", c.id).eq("id", id).eq("kind", "other").maybeSingle()); if (!f) return reply(await docs(c));
      const r = await db.storage.from(BUCKET).remove([f.path]); if (r.error) throw Error(r.error.message); take(await db.from("ft_documents").delete().eq("id", f.id));
      c.shared = c.shared.filter((x: string) => x !== b.kind); take(await db.from("ft_clients").update({ shared: c.shared }).eq("id", c.id)); return reply(await docs(c));
    }
    if (b.action === "doc_add") { const r: any = await docReserve(c, b, deskC ? "realtor" : "client"); return reply(r, r.error ? 400 : 200); }
    if (b.action === "doc_done") return (await docDone(c, String(b.id || ""))) ? reply(await docs(c)) : reply({ error: "That file didn't come through. Try it again." }, 400);
    if (b.action === "journey") return reply(await journey(c));
    if (b.action === "step") { await mark(c, b); return reply(await journey(c)); }
    if (b.action === "choose") {
      const p = b.pro ? take(await db.from("ft_agents").select("*").eq("id", String(b.pro)).eq("role", String(b.role)).or(`sample.eq.${!!c.sample},listed.eq.true`).eq("active", true).maybeSingle()) : null; if (!(b.role in PROS) || !p) return reply({ error: "Pick someone from the list." }, 400);
      const had = take(await db.from("ft_team").select("pro_id").eq("client_id", c.id).eq("role", b.role).maybeSingle());
      if (had?.pro_id !== p.id) { take(await db.from("ft_team").upsert({ client_id: c.id, role: b.role, pro_id: p.id, status: "new", chosen_at: new Date().toISOString() })); if (!p.listed) await tellPro(p, `${c.first_name} picked you for ${PROS[b.role as keyof typeof PROS].toLowerCase()}. Open the app to see their number.`); }
      return reply(await journey(c));
    }
    if (b.action === "talk" || b.action === "say") {
      const to = b.with || c.agent_id, mine = to === c.agent_id || take(await db.from("ft_team").select("pro_id").eq("client_id", c.id).eq("pro_id", String(to)).maybeSingle()), p = mine && await agentOf(to); if (!p) return reply({ error: "Pick them for your team first." }, 403);
      if (b.action === "say") { await say(c, p, "client", b.body); if (b.about === "agreement" && !c.signed_at) take(await db.from("ft_clients").update({ asked_terms: new Date().toISOString() }).eq("id", c.id)); } return reply({ talk: await talk(c.id, p.id) });
    }
    if (b.action === "cancel") {
      const gone = take(await db.from("ft_showings").update({ status: "canceled" }).eq("client_id", c.id).eq("slot", String(b.slot)).in("status", OPEN).select("agent_id")); for (const x of gone) await tellPro(await agentOf(x.agent_id), `${c.first_name} canceled the showing on ${when(b.slot)}.`); return reply(await me(c));
    }
    const agent = await agentOf(c.agent_id); if (!agent) return reply({ error: "We're matching you with a realtor. Check back soon." }, 409);
    if (b.action === "times") { const open = new Set<number>(); for (const x of await Promise.all((await pool(c)).map(times))) x.forEach((t) => open.add(t)); return reply({ slots: [...open].sort((x, y) => x - y).map(slotView) }); }
    if (b.action === "where") {
      if (b.ok === true && !c.address_ok_at && !deskC) { c.address_ok_at = new Date().toISOString(); take(await db.from("ft_clients").update({ address_ok_at: c.address_ok_at }).eq("id", c.id)); }
      if (b.peek) return reply({ home: !!c.home_address || c.sample, ask: !c.home_address && !c.sample && await onFile(c) }); // before the button: say where it starts, look nothing up
      return reply({ home: !!(await homeOf(c)) });
    }
    if (b.action === "plan") {
      if (b.save && String(b.start || "").trim() && await spot(String(b.start))) { c.home_address = String(b.start).trim().slice(0, 200); take(await db.from("ft_clients").update({ home_address: c.home_address }).eq("id", c.id)); } const r: any = await plan(c, b); return reply(r, r.error ? 409 : 200); }
    if (b.action === "book_trip") { // all or nothing, with one agent the whole way
      if (!c.signed_at && !(deskC && c.deal?.agreement)) return reply({ error: deskC ? "Your client signs a buyer agreement first. It's under Offers and contracts." : "Agree to your buyer agreement first.", sign: true }, 403);
      const stops = (Array.isArray(b.stops) ? b.stops : []).slice(0, 6).map((x: any) => ({ home: String(x.home), at: Date.parse(x.at) })), homes = take(await db.from("ft_homes").select("id,address").in("id", stops.map((x: any) => x.home)).in("sample", c.sample ? [true, false] : [false]).eq("status", "Active"));
      if (!stops.length || homes.length !== stops.length || stops.some((x: any) => !x.at)) return reply({ error: "One of those homes just changed. Plan your route again." }, 409);
      const days = stops.map((x: any) => slotView(x.at).day), had = take(await db.from("ft_showings").select("id,slot,status,home_id,agent_id").eq("client_id", c.id).in("status", OPEN).gt("slot", new Date().toISOString())), old = had.filter((x: any) => x.status !== "confirmed" && (stops.some((y: any) => y.home === x.home_id) || dropOf(b).includes(x.home_id))), keep = had.filter((x: any) => !old.includes(x)), held = keep.filter((x: any) => x.status === "confirmed" && days.includes(slotView(Date.parse(x.slot)).day));
      if (keep.some((x: any) => stops.some((y: any) => y.at === Date.parse(x.slot) || y.home === x.home_id))) return reply({ error: "Something on your schedule just changed. Plan your route again." }, 409);
      const mine_ = b.trip?.s === "home" || b.trip?.e === "home" ? await homeOf(c).then((h: any) => h ? spot(h) : null) : null, spotOf = (z: any) => z === "home" ? mine_ && { lat: mine_.lat, lng: mine_.lng } : (Number.isFinite(z?.lat) && Number.isFinite(z?.lng) ? { lat: z.lat, lng: z.lng } : null), trip = { s: spotOf(b.trip?.s), e: spotOf(b.trip?.e) }, back = () => Promise.all(old.map((x: any) => db.from("ft_showings").update({ status: x.status }).eq("id", x.id)));
      const people = (await pool(c)).filter((x: any) => !held.length || x.id === held[0].agent_id), fits: any[] = []; if (held.length && !people.length) { const a = await agentOf(held[0].agent_id); if (a?.active) people.push(a); }
      for (const x of people) { const mine = old.filter((y: any) => y.agent_id === x.id), open = await times(x, { skip: mine.map((y: any) => y.id), own: mine.map((y: any) => Date.parse(y.slot)) }); if (stops.every((y: any) => open.includes(y.at))) fits.push(x); }
      if (fits.length && old.length) take(await db.from("ft_showings").update({ status: "canceled" }).in("id", old.map((x: any) => x.id))); // the new route replaces what was only asked for
      for (const x of fits) {
        const tour_id = crypto.randomUUID(), r = await db.from("ft_showings").insert(stops.map((y: any) => ({ client_id: c.id, home_id: y.home, agent_id: x.id, slot: new Date(y.at).toISOString(), tour_id, trip, ...(deskC ? { status: "accepted" } : {}) }))).select("id"); if (r.error) { if (r.error.code === "23505") continue; await back(); throw Error(r.error.message); }
        if (held.length) take(await db.from("ft_showings").update({ tour_id, trip }).in("id", held.map((y: any) => y.id)));
        for (const id of [...new Set(old.map((y: any) => y.agent_id))].filter((id) => id !== x.id)) await tellPro(await agentOf(id as string), `${c.first_name} changed plans, so you don't need to show those homes.`);
        take(await db.from("ft_agents").update({ assigned_at: new Date().toISOString() }).eq("id", x.id)); if (c.agent_id !== x.id) { take(await db.from("ft_clients").update({ agent_id: x.id }).eq("id", c.id)); c.agent_id = x.id; }
        if (deskC) return reply(await me(c)); // they booked it themselves
        await tellPro(x, `New trip for you: ${stops.length} ${stops.length === 1 ? "home" : "homes"} with ${c.first_name}, already in the best driving order.\n\n${stops.map((y: any) => `${slotView(y.at).day}, ${slotView(y.at).time}: ${homes.find((h: any) => h.id === y.home).address}`).join("\n")}\n\nOpen the app to answer YES or NO.`); return reply(await me(c));
      }
      if (fits.length && old.length) await back(); return reply({ error: "Those times were just taken. Plan your route again." }, 409);
    }
    if (b.action === "book") {
      if (!c.signed_at) return reply({ error: "Sign once before your first showing.", sign: true }, 403);
      const at = Date.parse(b.slot), gone = () => reply({ error: "That time was just taken. Pick another one." }, 409);
      const h = take(await db.from("ft_homes").select("id").eq("id", String(b.home || "")).in("sample", c.sample ? [true, false] : [false]).eq("status", "Active").maybeSingle());
      const again = take(await db.from("ft_showings").select("id").eq("client_id", c.id).eq("slot", new Date(at || 0).toISOString()).in("status", OPEN)); if (again.length) return reply({ error: "You already have a showing then. Pick another time." }, 409);
      if (!h) return reply({ error: "That home is no longer for sale." }, 410);
      for (const x of await pool(c)) { // the next available agent takes it
        if (!(await times(x)).includes(at)) continue;
        const r = await db.from("ft_showings").insert({ client_id: c.id, home_id: h.id, agent_id: x.id, slot: new Date(at).toISOString() }).select("id").single();
        if (r.error) { if (r.error.code === "23505") continue; throw Error(r.error.message); }
        take(await db.from("ft_agents").update({ assigned_at: new Date().toISOString() }).eq("id", x.id)); if (c.agent_id !== x.id) { take(await db.from("ft_clients").update({ agent_id: x.id }).eq("id", c.id)); c.agent_id = x.id; }
        await ask(r.data.id); return reply(await me(c));
      }
      return gone();
    }
    return reply({ error: "Unknown request" }, 400);
  } catch (e) { console.error("ft-homes", e instanceof Error ? e.message : e); return reply({ error: "Something went wrong. Please try again." }, 500); }
});
