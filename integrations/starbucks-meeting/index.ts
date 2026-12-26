// Meet your realtor at a Starbucks near you. Its own function on purpose: nothing here is shared with PREPHUB or live booking.
// LIVE since Dec 26 2026. Texts still need the person's permission, and STOP always wins.
import { createClient } from "npm:@supabase/supabase-js@2.112.3";
import { applicationKey, decryptApplication } from "./crypto.mjs";
import { invite } from "./invite.ts";
import { late, miles, pick, reachable } from "./geo.mjs";

const env = (k: string) => (Deno.env.get(k) || "").trim();
const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
const SITE = "https://www.dpahelpcenter.com", PAGE = "dpahelpcenter.com/meet/#", TZ = "America/New_York";
const FRESH = 24 * 3600e3; // a phone that hasn't checked in for a day doesn't count
const UA = { "User-Agent": "DPAHelpCenter/1.0 (info@dpahelpcenter.com)" };
const take = (r: any) => { if (r.error) throw Error(r.error.message); return r.data; };
const same = (a: string, b: string) => { if (!a || !b) return false; let d = a.length ^ b.length; for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0); return d === 0; };
const sha = async (t: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)))].map((x) => x.toString(16).padStart(2, "0")).join("");
const REVIEW = "2bedc9e8630f39297c814e583809e9cc7709d4e8e8675831b1e891dcaadc81bd";
const e164 = (p: string) => { const d = String(p || "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, ""); return /^[2-9]\d{9}$/.test(d) ? "+1" + d : ""; };
const fmt = (at: string | number, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { timeZone: TZ, ...o }).format(new Date(at));
const when = (at: string) => `${fmt(at, { weekday: "long", month: "short", day: "numeric" })} at ${fmt(at, { hour: "numeric", minute: "2-digit" })} ET`;
const get = async (url: string) => { const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(15000) }); if (!r.ok) throw Error("Lookup " + r.status); return await r.json(); };

// ---- Texts
async function text(p: { id: string; phone: string; can_text: boolean; stopped_at?: string | null }, step: string, body: string) {
  const to = e164(p.phone);
  const why = p.stopped_at ? "stopped" : !p.can_text ? "no permission" : !to ? "no phone" : take(await db.rpc("ws_sms_stopped", { p_phone: to })) ? "stopped" : "";
  let status = why, id;
  if (!why) {
    const { data: c } = await db.rpc("prephub_sms_config") as any;
    const sid = c?.account || env("TWILIO_ACCOUNT_SID"), svc = env("TWILIO_MESSAGING_SERVICE_SID") || c?.service || "";
    const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, { method: "POST", signal: AbortSignal.timeout(10000),
      headers: { Authorization: "Basic " + btoa(`${sid}:${env("TWILIO_AUTH_TOKEN")}`), "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ To: to, From: "+16892681400", ...(svc ? { MessagingServiceSid: svc } : {}), Body: body }) }).catch(() => null);
    const j: any = await r?.json().catch(() => ({})); status = r?.ok ? "sent" : `failed ${j?.code || r?.status || "unreachable"}`; id = j?.sid;
  }
  await db.from("dpa_ready_log").insert({ person_id: p.id, channel: "text", step, body, status, provider_id: id });
}
const place = (b: any) => `Starbucks\n${b.store.address || b.store.name}\n${when(b.slot)}`;
const STOP = "\n\nReply STOP to opt out.";
const asRealtor = (p: any, r: any) => ({ id: p.id, phone: r.phone, can_text: true });
const say = {
  invite: (p: any) => text(p, "meet_invite", `DPA Help Center\n\nCongratulations, ${p.first_name}! You're pre-approved.\n\nMeet your realtor at a Starbucks near you. Tap to pick a time:\n${PAGE}${p.token}${STOP}`),
  ask: (p: any, r: any, b: any) => text(asRealtor(p, r), "meet_ask", `DPA Help Center\n\n${p.first_name} wants to meet you.\n\n${place(b)}\n\nTap to answer YES or NO:\n${PAGE}r${b.respond_token}`),
  yes: (p: any, b: any) => text(p, "meet_confirmed", `DPA Help Center\n\nYour meeting has been confirmed.\n\n${place(b)}\n\nLook out for a phone call from your preferred realtor.${STOP}`),
  no: (p: any) => text(p, "meet_declined", `DPA Help Center\n\nThat time is no longer open. Tap to pick another time:\n${PAGE}${p.token}${STOP}`),
  alert: (p: any, r: any, b: any) => text(asRealtor(p, r), "meet_alert", `DPA Help Center\n\nYou need to reschedule with ${p.first_name}.\n\n${place(b)}\n\nTap to reschedule:\n${PAGE}r${b.respond_token}`),
  moved: (p: any, b: any) => text(p, "meet_rescheduled", `DPA Help Center\n\nYour realtor needs to reschedule.\n\n${place(b)}\n\nTap to pick a new time:\n${PAGE}${p.token}${STOP}`),
};

// ---- Where the customer lives, and the Starbucks around it. Looked up once, then kept.
async function home(p: any) {
  let line = "", zip = "";
  if (p.lead_id) {
    const app = take(await db.from("prephub_applications").select("user_id,encrypted_payload").eq("lead_id", p.lead_id).maybeSingle());
    if (app?.encrypted_payload) try {
      const raw = env("PREPHUB_APPLICATION_ENCRYPTION_KEY") || take(await db.rpc("prephub_application_encryption_key"));
      const a = (await decryptApplication(await applicationKey(raw), p.lead_id + ":" + app.user_id, app.encrypted_payload))?.draft?.borrowers?.[0]?.addresses?.[0];
      if (a?.street) line = [a.street, a.city, a.state, a.postal].filter(Boolean).join(" "); zip = String(a?.postal || "").slice(0, 5);
    } catch { console.error("meet: application address unavailable"); }
    if (!/^\d{5}$/.test(zip)) zip = String(take(await db.from("prephub_leads").select("zip").eq("id", p.lead_id).maybeSingle())?.zip || "").slice(0, 5);
  }
  const from = (how: string) => console.log("meet: location from " + how); // never the address itself
  if (line) try { // the street only, never a name
    const c = (await get("https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?benchmark=Public_AR_Current&format=json&address=" + encodeURIComponent(line)))?.result?.addressMatches?.[0]?.coordinates;
    if (c) { from("application address"); return { lat: c.y, lng: c.x }; }
    from("zip, the application street was not found on the map");
  } catch { from("zip, address lookup was down"); }
  else from("zip, no street on the application");
  if (!/^\d{5}$/.test(zip)) return null;
  const z = (await get("https://api.zippopotam.us/us/" + zip))?.places?.[0];
  return z ? { lat: +z.latitude, lng: +z.longitude } : null;
}
async function around(p: any) {
  const had = take(await db.from("meet_places").select("*").eq("person_id", p.id).maybeSingle());
  if (had?.stores?.length && Date.now() - Date.parse(had.at) < 30 * 864e5) return had;
  const at = had ? { lat: had.lat, lng: had.lng } : await home(p); if (!at) return null;
  // Our own copy of every Florida Starbucks, so the page never waits on anyone else.
  const seen = new Set<string>(), box = 0.5;
  const list = take(await db.from("meet_stores").select("id,name,address,lat,lng").gte("lat", at.lat - box).lte("lat", at.lat + box).gte("lng", at.lng - box).lte("lng", at.lng + box));
  const stores = list.map((s: any) => ({ ...s, mi: +miles(at, s).toFixed(1) })).sort((a: any, b: any) => a.mi - b.mi)
    .filter((s: any) => !seen.has(s.name) && seen.add(s.name)).slice(0, 5);
  const row = { person_id: p.id, ...at, stores, at: new Date().toISOString() };
  take(await db.from("meet_places").upsert(row).select("person_id")); return row;
}

// ---- Times. The phone and the calendar decide; nobody sets anything.
const realtorOf = async () => take(await db.from("ws_realtors").select("id,first_name,phone").eq("kind", "doug").eq("active", true).limit(1).single());
async function phoneOf(realtor: string) {
  const l = take(await db.from("meet_locations").select("*").eq("realtor_id", realtor).maybeSingle());
  return l && Date.now() - Date.parse(l.at) < FRESH ? { lat: l.lat, lng: l.lng } : null;
}
async function times(realtor: string, to: any) {
  const phone = await phoneOf(realtor); if (!phone) return [];
  const slots = take(await db.rpc("meet_slots")).map((x: any) => Date.parse(typeof x === "string" ? x : Object.values(x)[0] as string));
  const others = take(await db.from("meet_bookings").select("slot,store").eq("realtor_id", realtor).in("status", ["pending", "confirmed"])).map((o: any) => ({ at: Date.parse(o.slot), lat: o.store.lat, lng: o.store.lng }));
  return slots.filter((s: number) => reachable(s, to, phone, others, Date.now()));
}
const active = async (id: string) => take(await db.from("meet_bookings").select("*").eq("person_id", id).in("status", ["pending", "confirmed"]).gt("slot", new Date(Date.now() - 36e5).toISOString()).maybeSingle());
const view = (b: any) => ({ status: b.status, when: when(b.slot), store: { name: b.store.name, address: b.store.address } });
async function reschedule(p: any, b: any) { if (await take(await db.rpc("meet_set", { p_id: b.id, p_from: "confirmed", p_to: "rescheduled" }))) await say.moved(p, b); }

// ---- Every five minutes: can each realtor still make it?
async function tick() {
  const rows = take(await db.from("meet_bookings").select("*").eq("status", "confirmed").gt("slot", new Date().toISOString())), did: string[] = [];
  for (const b of rows) try {
    const phone = await phoneOf(b.realtor_id); if (!phone) continue;
    const no = late(Date.parse(b.slot), b.store, phone, Date.now());
    if (!no) { if (b.alerted_at) await db.from("meet_bookings").update({ alerted_at: null }).eq("id", b.id); continue; }
    const p = take(await db.from("dpa_ready_people").select("*").eq("id", b.person_id).single());
    if (!b.alerted_at) {
      const won = take(await db.from("meet_bookings").update({ alerted_at: new Date().toISOString() }).eq("id", b.id).is("alerted_at", null).select("id"));
      if (won.length) { await say.alert(p, take(await db.from("ws_realtors").select("*").eq("id", b.realtor_id).single()), b); did.push("alert"); }
    } else if (Date.now() - Date.parse(b.alerted_at) >= 10 * 60000) { await reschedule(p, b); did.push("moved"); }
  } catch (e) { console.error("meet tick", e instanceof Error ? e.message : e); }
  return { checked: rows.length, did, invited: await invite({ db, take, e164, say, open: async (p: any) => { const near = await around(p); return !!near?.stores.length && (await times((await realtorOf()).id, near)).length > 0; } }) };
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin") || "", ok = [SITE, "https://dpahelpcenter.com"].includes(origin);
  const headers: Record<string, string> = { "Content-Type": "application/json", "Cache-Control": "no-store", Vary: "Origin", ...(ok ? { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "content-type,authorization", "Access-Control-Allow-Methods": "POST,OPTIONS" } : {}) };
  const reply = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "POST") return reply({ error: "POST only" }, 405);
  try {
    const b = await req.json();
    if (b.action === "tick") return same(req.headers.get("x-worker-secret") || "", take(await db.rpc("prephub_autopilot_secret")) || "") ? reply(await tick()) : reply({ error: "No." }, 401);
    // ---- The app. The owner's Manager login earns this phone its own key; the key can only report a position.
    if (b.action === "device") {
      const { data: u } = await db.auth.getUser((req.headers.get("authorization") || "").replace(/^Bearer /, ""));
      const email = u?.user?.email?.toLowerCase(); if (!email) return reply({ error: "Not signed in." }, 401);
      const m = take(await db.from("manager_members").select("role").eq("user_id", u.user!.id).eq("active", true).maybeSingle());
      if (m?.role !== "owner") return reply({ error: "No." }, 403);
      return reply({ device: take(await db.rpc("meet_device_new", { p_realtor: (await realtorOf()).id })) });
    }
    // Apple's reviewer. A correct sign-in only tells the app to open its made-up customers. It opens nothing here.
    if (b.action === "review") return same(await sha(`${String(b.email || "").trim().toLowerCase()}:${String(b.password || "").trim()}`), REVIEW) ? reply({ demo: true }) : reply({ error: "That email and password don't match." }, 401);
    if (b.action === "meetings") { // this phone's realtor only; each meeting is answered with its own token, the same one the text carries
      if (!/^[a-f0-9]{48}$/.test(b.device || "")) return reply({ error: "No." }, 401);
      const d = take(await db.from("meet_devices").select("realtor_id").eq("key_hash", await sha(b.device)).maybeSingle()); if (!d) return reply({ error: "No." }, 401);
      const rows = take(await db.from("meet_bookings").select("*,dpa_ready_people(first_name)").eq("realtor_id", d.realtor_id).in("status", ["pending", "confirmed"]).gt("slot", new Date(Date.now() - 36e5).toISOString()).order("slot"));
      return reply({ meetings: rows.map((k: any) => ({ ...view(k), id: k.respond_token, client: k.dpa_ready_people?.first_name || "", alert: !!k.alerted_at })) });
    }
    if (b.action === "location" || b.action === "location_off") {
      const off = b.action === "location_off", lat = Number(b.lat), lng = Number(b.lng);
      if (!/^[a-f0-9]{48}$/.test(b.device || "") || (!off && !(Math.abs(lat) <= 90 && Math.abs(lng) <= 180))) return reply({ error: "No." }, 400);
      return take(await db.rpc("meet_ping", { p_key: b.device, p_lat: off ? null : lat, p_lng: off ? null : lng })) ? reply({ ok: true }) : reply({ error: "No." }, 401);
    }
    const bad = () => reply({ error: "This link isn't working. Reply to our text and we'll send a new one." }, 404);
    if (b.realtor) { // the realtor's link from the text
      if (!/^[a-f0-9]{32}$/.test(b.realtor)) return bad();
      let k = take(await db.from("meet_bookings").select("*").eq("respond_token", b.realtor).maybeSingle()); if (!k) return bad();
      const p = take(await db.from("dpa_ready_people").select("*").eq("id", k.person_id).single());
      if (["yes", "no"].includes(b.action) && k.status === "pending") {
        const to = b.action === "yes" ? "confirmed" : "declined";
        if (take(await db.rpc("meet_set", { p_id: k.id, p_from: "pending", p_to: to }))) await (to === "confirmed" ? say.yes(p, k) : say.no(p));
      } else if (b.action === "reschedule" && k.status === "confirmed" && Date.parse(k.slot) > Date.now()) await reschedule(p, k);
      k = take(await db.from("meet_bookings").select("*").eq("id", k.id).single());
      return reply({ ...view(k), client: p.first_name, alert: !!k.alerted_at });
    }
    if (!/^[a-f0-9]{14}$/.test(b.token || "")) return bad(); // the customer's private link
    const p = take(await db.from("dpa_ready_people").select("*").eq("token", b.token).maybeSingle()); if (!p) return bad();
    const now = await active(p.id); if (now) return reply({ booking: view(now) });
    const r = await realtorOf(), near = await around(p);
    if (b.action === "book") {
      const store = near?.stores.find((s: any) => s.id === b.store), at = Date.parse(b.slot);
      const gone = () => reply({ error: "That time was just taken. Pick another one." }, 409);
      if (!store || !(await times(r.id, store)).includes(at)) return gone();
      const slot = new Date(at).toISOString(), t = take(await db.rpc("meet_book", { p_person: p.id, p_realtor: r.id, p_slot: slot, p_store: store, p_name: p.first_name, p_phone: p.phone }));
      if (!t) return gone();
      await say.ask(p, r, { slot, store, respond_token: t });
      return reply({ booking: view({ status: "pending", slot, store }) });
    }
    const slots = near?.stores.length ? pick(await times(r.id, near), (s: number) => fmt(s, { dateStyle: "short" })) : [];
    return reply({ slots: slots.map((s: number) => ({ at: new Date(s).toISOString(), day: fmt(s, { weekday: "long", month: "short", day: "numeric" }), time: fmt(s, { hour: "numeric", minute: "2-digit" }) })),
      stores: (near?.stores || []).map((s: any) => ({ id: s.id, name: s.name, mi: s.mi })) });
  } catch (e) { console.error("starbucks-meeting", e instanceof Error ? e.message : e); return reply({ error: "Something went wrong. Please try again." }, 500); }
});
