// @ts-nocheck
// FT Homebuyers: homes, pre-approval codes, realtor assignment, signing and showings.
// Everything here answers "closed" to the public until ft_settings.live is true. The private preview sees made-up homes only.
import { createClient } from "npm:@supabase/supabase-js@2.112.3";

const env = (k: string) => (Deno.env.get(k) || "").trim();
const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
const TZ = "America/New_York", AGREEMENT = "draft-0"; // the attorney's agreement replaces draft-0 before launch
const SITES = ["https://fthomebuyers.com", "https://www.fthomebuyers.com", "https://ft-homebuyers.onrender.com"];
const take = (r: any) => { if (r.error) throw Error(r.error.message); return r.data; };
const sha = async (t: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)))].map((x) => x.toString(16).padStart(2, "0")).join("");
const same = (a: string, b: string) => { if (!a || a.length !== b?.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };
const ten = (p: unknown) => String(p || "").replace(/\D/g, "").slice(-10);
const hex = (n: number) => [...crypto.getRandomValues(new Uint8Array(n))].map((x) => x.toString(16).padStart(2, "0")).join("");
const LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no look-alikes
const newCode = () => { let c = ""; while (c.length < 8) { const [x] = crypto.getRandomValues(new Uint8Array(1)); if (x < 248) c += LETTERS[x % 31]; } return c; };
const codeHash = (phone: string, code: string) => sha(`${ten(phone)}:${String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "")}`);
const fmt = (at: number | string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { timeZone: TZ, ...o }).format(new Date(at));

const HOME = "id,sample,price,beds,baths,sqft,address,city,state,zip,lat,lng,photos,brokerage,about";
const agentView = (a: any) => a && { first: a.first_name, name: `${a.first_name} ${a.last_name}`, photo: a.photo_url, cities: a.cities };
const agentOf = async (id: string | null) => id ? take(await db.from("ft_agents").select("*").eq("id", id).maybeSingle()) : null;

// Open hours in Eastern time, on the hour, from tomorrow out one week, minus what is already booked.
async function times(agent: any) {
  const taken = new Set(take(await db.from("ft_showings").select("slot").eq("agent_id", agent.id).in("status", ["pending", "confirmed"]).gt("slot", new Date().toISOString())).map((s: any) => Date.parse(s.slot)));
  const out: number[] = [], days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], today = fmt(Date.now(), { dateStyle: "short" });
  for (let t = Math.ceil(Date.now() / 36e5) * 36e5, end = t + 7 * 864e5; t < end; t += 36e5) {
    if (taken.has(t) || fmt(t, { dateStyle: "short" }) === today) continue;
    const h = fmt(t, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }), d = days.indexOf(fmt(t, { weekday: "short" }));
    if ((agent.hours || []).some((x: any) => x.weekday === d && h >= x.opens && h < x.closes)) out.push(t);
  }
  return out;
}
const slotView = (t: number) => ({ at: new Date(t).toISOString(), day: fmt(t, { weekday: "short", month: "short", day: "numeric" }), time: fmt(t, { hour: "numeric", minute: "2-digit" }) });
async function me(c: any) {
  const shows = take(await db.from("ft_showings").select("slot,status,ft_homes(address,city)").eq("client_id", c.id).in("status", ["pending", "confirmed"]).gt("slot", new Date().toISOString()).order("slot"));
  return { first: c.first_name, agent: agentView(await agentOf(c.agent_id)), signed: !!c.signed_at && c.signed_version === AGREEMENT,
    showings: shows.map((s: any) => ({ ...slotView(Date.parse(s.slot)), status: s.status, address: `${s.ft_homes.address}, ${s.ft_homes.city}` })) };
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin") || "";
  const headers: Record<string, string> = { "Content-Type": "application/json", "Cache-Control": "no-store", Vary: "Origin",
    ...(SITES.includes(origin) ? { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "content-type,authorization", "Access-Control-Allow-Methods": "POST,OPTIONS" } : {}) };
  const reply = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "POST") return reply({ error: "POST only" }, 405);
  try {
    const raw = await req.text(); if (raw.length > 5000) return reply({ error: "Too large" }, 413);
    const b = JSON.parse(raw);
    const set = take(await db.from("ft_settings").select("live,preview_hash").single());
    const preview = !!b.preview && same(await sha(String(b.preview)), set.preview_hash || "");
    if (b.action === "state") return reply({ live: set.live, preview });

    // The owner gives a pre-approved client their code. It is shown once; only its hash is kept.
    if (b.action === "issue") {
      const { data: u } = await db.auth.getUser((req.headers.get("authorization") || "").replace(/^Bearer /, ""));
      const m = u?.user ? take(await db.from("manager_members").select("role").eq("user_id", u.user.id).eq("active", true).maybeSingle()) : null;
      if (m?.role !== "owner") return reply({ error: "No." }, 403);
      const l = take(await db.from("prephub_leads").select("id,first_name,phone,city").eq("lead_id", String(b.lead_id || "")).maybeSingle());
      const until = Date.parse(b.expires || ""); // the day the pre-approval ends
      if (!l || ten(l.phone).length !== 10 || !(until > Date.now())) return reply({ error: "Needs a client with a phone number and the day the pre-approval ends." }, 400);
      const code = newCode(), had = take(await db.from("ft_clients").select("id").eq("lead_id", l.id).limit(1));
      const row = { lead_id: l.id, first_name: l.first_name, phone: ten(l.phone), city: l.city || null, code_hash: await codeHash(l.phone, code), code_expires_at: new Date(until).toISOString(), tries: 0, token_hash: null };
      take(had.length ? await db.from("ft_clients").update(row).eq("id", had[0].id) : await db.from("ft_clients").insert(row));
      return reply({ code });
    }

    if (!set.live && !preview) return reply({ error: "Home search isn't open yet.", closed: true }, 403);
    const sample = preview; // the preview never touches real homes, clients or realtors

    if (b.action === "search") {
      let q = db.from("ft_homes").select(HOME).eq("sample", sample).eq("status", "Active").order("modified_at", { ascending: false }).limit(60);
      const place = String(b.place || "").split(",")[0].trim().slice(0, 60);
      if (/^\d{5}$/.test(place)) q = q.eq("zip", place); else if (place) q = q.ilike("city", place.replace(/[%_\\]/g, "") + "%");
      if (Number(b.max) > 0) q = q.lte("price", Number(b.max));
      if (Number(b.beds) > 0) q = q.gte("beds", Number(b.beds));
      return reply({ homes: take(await q) });
    }
    if (b.action === "unlock") {
      const phone = ten(b.phone), no = () => reply({ error: "That code and mobile number don't match. Check your text and try again." }, 401);
      if (preview && String(b.code).toUpperCase() === "SAMPLE") {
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
    if (!/^[a-f0-9]{48}$/.test(b.token || "")) return reply({ error: "Enter your pre-approval code first.", locked: true }, 401);
    const c = take(await db.from("ft_clients").select("*").eq("token_hash", await sha(b.token)).eq("sample", sample).maybeSingle());
    if (!c || Date.parse(c.code_expires_at) < Date.now()) return reply({ error: "Enter your pre-approval code again.", locked: true }, 401);
    if (b.action === "me") return reply(await me(c));
    if (b.action === "different") {
      const before = c.agent_id; c.agent_id = take(await db.rpc("ft_assign", { p_client: c.id, p_switch: true }));
      return reply({ ...(await me(c)), changed: before !== c.agent_id });
    }
    if (b.action === "sign") {
      const name = String(b.name || "").trim().replace(/\s+/g, " ").slice(0, 120); if (!/\S+\s+\S+/.test(name)) return reply({ error: "Type your first and last name." }, 400);
      if (!sample && AGREEMENT.startsWith("draft")) return reply({ error: "Signing isn't open yet." }, 403); // a draft is never signed for real
      c.signed_name = name; c.signed_at = new Date().toISOString(); c.signed_version = AGREEMENT;
      take(await db.from("ft_clients").update({ signed_name: name, signed_at: c.signed_at, signed_version: AGREEMENT }).eq("id", c.id)); return reply(await me(c));
    }
    const agent = await agentOf(c.agent_id); if (!agent) return reply({ error: "We're matching you with a realtor. Check back soon." }, 409);
    if (b.action === "times") return reply({ slots: (await times(agent)).map(slotView) });
    if (b.action === "book") {
      if (!c.signed_at || c.signed_version !== AGREEMENT) return reply({ error: "Sign once before your first showing.", sign: true }, 403);
      const at = Date.parse(b.slot), gone = () => reply({ error: "That time was just taken. Pick another one." }, 409);
      const h = take(await db.from("ft_homes").select("id").eq("id", String(b.home || "")).eq("sample", sample).eq("status", "Active").maybeSingle());
      if (!h) return reply({ error: "That home is no longer for sale." }, 410);
      if (!(await times(agent)).includes(at)) return gone();
      const r = await db.from("ft_showings").insert({ client_id: c.id, home_id: h.id, agent_id: agent.id, slot: new Date(at).toISOString() });
      if (r.error) { if (r.error.code === "23505") return gone(); throw Error(r.error.message); }
      return reply(await me(c));
    }
    return reply({ error: "Unknown request" }, 400);
  } catch (e) { console.error("ft-homes", e instanceof Error ? e.message : e); return reply({ error: "Something went wrong. Please try again." }, 500); }
});
