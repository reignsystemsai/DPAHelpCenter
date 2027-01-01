// LeadLeve booked calls. Separate from workspace-api on purpose.
// Public: slots, book (called from PrepHub). Members (x-ws-session): prefs_get, prefs_save.
import { canBook } from "../_shared/can-book.ts";
import { makeAgents } from "./agents.ts";
import { makeIg } from "./ig.ts";
import { blockingBooking } from "./rebook.mjs";
import { openTimes } from "./taken.mjs";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const ALLOWED = ["https://leadleve.com", "https://www.leadleve.com", "https://dpahelpcenter.com", "https://www.dpahelpcenter.com",
  "https://dpahelpcenter.onrender.com", "https://prephub-workspace.onrender.com"];
const isPreview = (o: string) => /^https:\/\/[a-z0-9-]+\.onrender\.com$/.test(o);
const cors = (o: string | null) => ({
  "Access-Control-Allow-Origin": o && (ALLOWED.includes(o) || isPreview(o)) ? o : ALLOWED[0],
  "Access-Control-Allow-Headers": "content-type, x-ws-session, authorization, apikey", "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin",
});
class HttpError extends Error { constructor(public status: number, msg: string) { super(msg); } }
const sha = async (s: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))).map((b) => b.toString(16).padStart(2, "0")).join("");

// Booked call = double the lead price. All prices are subject to change.
const LEAD_CENTS: Record<string, number> = { "credit repair": 1200, "real estate": 4700, "mortgage": 7900 };
const BOOK_CENTS: Record<string, number> = Object.fromEntries(Object.entries(LEAD_CENTS).map(([k, v]) => [k, v * 2]));
const HUB: Record<string, string> = { "credit repair": "Credit Leve", "real estate": "Realtor Leve", "mortgage": "Lender Leve" };
const TZ = "America/New_York", SLOT = 15, NOTICE_MIN = 60, DAYS_AHEAD = 30;

async function stripe(path: string, params?: Record<string, string>, method = "POST", idem?: string) {
  const key = Deno.env.get("STRIPE_SECRET_KEY"); if (!key) throw new HttpError(503, "Payments are not connected yet.");
  const res = await fetch("https://api.stripe.com/v1/" + path, { method,
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/x-www-form-urlencoded", ...(idem ? { "Idempotency-Key": idem } : {}) },
    body: method === "GET" ? undefined : new URLSearchParams(params ?? {}) });
  const j = await res.json(); if (!res.ok) throw new HttpError(402, j?.error?.message || "Payment failed."); return j;
}
async function mail(to: string[], subject: string, html: string, dpa = false, attachments?: { filename: string; content: string }[], raw = false) {
  const key = Deno.env.get("RESEND_API_KEY"); if (!key || !to.filter(Boolean).length) return;
  await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: dpa ? "DPA Help Center <ready@mail.dpahelpcenter.com>" : "LeadLeve <ready@mail.dpahelpcenter.com>", reply_to: dpa ? "info@dpahelpcenter.com" : "info@leadleve.com", to: to.filter(Boolean), subject, ...(attachments?.length ? { attachments } : {}),
      html: raw ? html : `<div style="font-family:Arial,sans-serif;color:#0B1530;font-size:14px;line-height:1.6">${html}</div>` }) }).catch(() => {});
}
const money = (c: number) => "$" + (c / 100).toLocaleString("en-US");
const monthKey = () => new Date().toLocaleString("en-CA", { timeZone: TZ }).slice(0, 7);

// ---- Personal booking links (only leads who submitted their info can book) ----
// Token = lead id + HMAC(service role key, "book:" + lead id). DPA intake/SMS sign the same way.
async function sign(leadId: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode("book:" + leadId)));
  return Array.from(mac.slice(0, 8)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
const stateOfZip = (z: string) => { const p = Number(String(z || "").slice(0, 3)); return p >= 320 && p <= 349 ? "FL" : (p >= 300 && p <= 319) || p === 398 || p === 399 ? "GA" : null; };
// A new call is only for someone at 100%, in PREPHUB or for another program. Calls booked before this rule can still be seen, moved or canceled.
const PREP_FIRST = "Your next step is PREPHUB. Calls open up at 100% ready.";
async function leadFromToken(t: unknown) {
  const m = String(t || "").match(/^([0-9a-f-]{36})\.([0-9a-f]{16})$/i);
  if (!m || (await sign(m[1].toLowerCase())) !== m[2].toLowerCase()) throw new HttpError(403, "This booking link is not valid. Use the link in your email or text.");
  const { data: l } = await db.from("prephub_leads").select("id,first_name,last_name,email,phone,zip,city,credit_score,current_readiness_score,assessment").eq("id", m[1].toLowerCase()).maybeSingle();
  if (!l) throw new HttpError(403, "This booking link is not valid. Use the link in your email or text.");
  const score = Number(l.current_readiness_score) || 0, credit = Number(l.credit_score ?? l.assessment?.credit_score) || 0;
  const st = String(l.assessment?.state || "").toUpperCase();
  const state = ["FL", "GA"].includes(st) ? st : stateOfZip(l.zip);
  const track = canBook(l) ? "homebuyer" : credit >= 640 ? "prep" : "credit";
  return { lead: l, state, track, allowed: track === "homebuyer" ? ["real estate", "mortgage"] : track === "prep" ? ["mortgage"] : ["credit repair"] };
}
// Signed-in PrepHub / application leads: return their own personal booking link.
async function myLink(auth: string | null, b: Record<string, any>) {
  const jwt = String(auth || "").replace(/^Bearer\s+/i, "");
  const { data: u } = jwt ? await db.auth.getUser(jwt) : { data: null } as any;
  if (!u?.user) throw new HttpError(401, "Please sign in.");
  let q = db.from("prephub_leads").select("id,current_readiness_score,assessment").eq("user_id", u.user.id);
  if (b.lead) q = q.eq("lead_id", String(b.lead).slice(0, 80));
  const { data: l } = await q.order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (!l) throw new HttpError(404, "No profile found.");
  if (!canBook(l)) return { url: SITE + "/prephub/" };
  return { url: "https://www.dpahelpcenter.com/book/?t=" + l.id + "." + (await sign(l.id)) };
}
async function sendLink(b: Record<string, any>) {
  const email = String(b.email || "").trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new HttpError(400, "Enter your email.");
  const { data: l } = await db.from("prephub_leads").select("id,first_name,current_readiness_score,assessment").ilike("email", email).order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (l && !canBook(l)) {
    await mail([email], "Your next step is in PREPHUB",
      dpaShell(`<p style="font-size:18px;font-weight:800">Your next step is in PREPHUB</p><p>Hi ${String(l.first_name || "there").replace(/[&<>"]/g, "")}, you’re closer than you think. Open PREPHUB to see what’s left to reach 100%.</p>${btn(SITE + "/prephub/", "Open my PREPHUB")}`), true, undefined, true);
  } else if (l) {
    const link = "https://www.dpahelpcenter.com/book/?t=" + l.id + "." + (await sign(l.id));
    await mail([email], "Your personal link to book your free call",
      `<p style="font-size:18px;font-weight:800">Here's your personal booking link</p><p>Hi ${l.first_name || "there"}, use the button below to book your free 15-minute call.</p><p><a href="${link}" style="display:inline-block;background:#D22630;color:#fff;text-decoration:none;font-weight:800;padding:14px 24px;border-radius:999px">Book my free call now</a></p><p style="color:#5B6A8E;font-size:13px">This link is just for you.</p>`, true);
  }
  return { ok: true }; // Same answer either way, so the page never reveals who is a lead.
}

// ---- Eastern time helpers ----
function nyOffsetMin(d: Date) {
  const s = d.toLocaleString("en-US", { timeZone: TZ, timeZoneName: "shortOffset" });
  const m = s.match(/GMT([+-]\d+)(?::(\d+))?/); return m ? Number(m[1]) * 60 + Math.sign(Number(m[1])) * Number(m[2] || 0) : -300;
}
function etToUtc(ymd: string, hm: string) {
  const guess = new Date(`${ymd}T${hm}:00Z`);
  return new Date(guess.getTime() - nyOffsetMin(guess) * 60000);
}
const etYmd = (d: Date) => d.toLocaleString("en-CA", { timeZone: TZ }).slice(0, 10);
const fmtEt = (d: Date) => d.toLocaleString("en-US", { timeZone: TZ, weekday: "long", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" }) + " ET";
const fmtDayEt = (d: Date) => d.toLocaleString("en-US", { timeZone: TZ, weekday: "long", month: "long", day: "numeric" });
const fmtTimeEt = (d: Date) => d.toLocaleString("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" }) + " ET";
// +1 689-282-8783
const fmtPhone = (p: unknown) => { const d = String(p || "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  return d.length === 10 ? `+1 ${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}` : String(p || ""); };

// ---- Booking confirmation: calendar links + change/cancel link (no phone number to call) ----
const SITE = "https://www.dpahelpcenter.com";
async function manageUrl(leadId: string) { return `${SITE}/book/?t=${leadId}.${await sign(leadId)}&manage=1`; }
async function bookUrl(leadId: string) { return `${SITE}/book/?t=${leadId}.${await sign(leadId)}`; }
const calStamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const CAL_TITLE = "Your free call with DPA Help Center";
const calDetails = (phone: string, manage: string) =>
  `A down payment specialist will call you at ${fmtPhone(phone)} to give you more details about the programs.\n\nNeed to change your day? Reschedule or cancel here: ${manage}\n\nYou're closer than you think.`;
function googleCal(start: Date, end: Date, phone: string, manage: string) {
  return "https://calendar.google.com/calendar/render?" + new URLSearchParams({ action: "TEMPLATE", text: CAL_TITLE,
    dates: `${calStamp(start)}/${calStamp(end)}`, details: calDetails(phone, manage), location: "Phone call" }).toString();
}
function icsFile(uid: string, start: Date, end: Date, phone: string, manage: string, cancel = false) {
  const esc = (t: string) => t.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");
  const body = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//DPA Help Center//Booking//EN", `METHOD:${cancel ? "CANCEL" : "PUBLISH"}`, "BEGIN:VEVENT",
    `UID:${uid}@dpahelpcenter.com`, `DTSTAMP:${calStamp(new Date())}`, `DTSTART:${calStamp(start)}`, `DTEND:${calStamp(end)}`,
    `SUMMARY:${esc(CAL_TITLE)}`, `DESCRIPTION:${esc(calDetails(phone, manage))}`, "LOCATION:Phone call", `URL:${manage}`,
    `STATUS:${cancel ? "CANCELLED" : "CONFIRMED"}`, "SEQUENCE:" + Math.floor(Date.now() / 1000), "END:VEVENT", "END:VCALENDAR"].join("\r\n");
  return btoa(body);
}
function dpaShell(inner: string) {
  return `<div style="background:#F4F7FC;padding:28px 12px;font-family:Inter,Arial,sans-serif;color:#021124">
<div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:22px;padding:32px 28px;box-shadow:0 18px 50px rgba(2,17,36,.06)">
<img src="https://www.dpahelpcenter.com/assets/logo/dpa-help-center-email.png" alt="DPA HELP CENTER" width="143" height="87" style="display:block;border:0;color:#021124;font:800 16px/1.2 Arial,sans-serif">
${inner}
<p style="margin:26px 0 0;font-size:15px;line-height:1.6">Let's get you home,<br><b>The Down Payment Assistance Help Center LLC</b></p>
</div>
<p style="max-width:560px;margin:16px auto 0;text-align:center;font-size:11px;line-height:1.6;color:#52617C">The Down Payment Assistance Help Center LLC · NMLS #2927423 · Equal Housing Opportunity<br>30 N Gould St, Ste R, Sheridan, WY 82801</p>
</div>`;
}
const btn = (href: string, label: string, ghost = false) =>
  `<a href="${href}" style="display:block;text-align:center;text-decoration:none;font-weight:800;font-size:16px;padding:16px 20px;border-radius:999px;margin-top:12px;${ghost ? "background:#ffffff;color:#021124;border:1.5px solid #D9E1EE" : "background:#D22630;color:#ffffff"}">${label}</a>`;
async function sendConfirmation(o: { email: string; first: string; phone: string; leadId: string; uid: string; start: Date; end: Date; moved?: boolean }) {
  const manage = await manageUrl(o.leadId), name = o.first || "there";
  const when = `${fmtDayEt(o.start)} at ${fmtTimeEt(o.start)}`;
  const inner = `<div style="margin-top:22px;font-size:12px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:#D22630">${o.moved ? "Your new time is set" : "You're booked"}</div>
<h1 style="margin:6px 0 0;font-size:28px;line-height:1.15;font-weight:900;letter-spacing:-.02em">${o.moved ? "See you at your new time" : "You're booked"}, ${name}.</h1>
<div style="margin-top:18px;background:#F4F7FC;border-radius:16px;padding:18px 20px">
<div style="font-size:13px;color:#52617C">Your free 15-minute call</div>
<div style="font-size:22px;font-weight:900;letter-spacing:-.01em;margin-top:2px">${fmtDayEt(o.start)}</div>
<div style="font-size:18px;font-weight:700;color:#D22630">${fmtTimeEt(o.start)}</div></div>
<p style="font-size:16px;line-height:1.6;margin:18px 0 0">We look forward to speaking with you <b>${when}</b>. A down payment specialist will call you at <b>${fmtPhone(o.phone)}</b> to give you more details about the programs.</p>
<p style="font-size:16px;line-height:1.6;margin:12px 0 0">We look forward to working with you. And remember, <b>you're closer than you think.</b></p>
${btn(googleCal(o.start, o.end, o.phone, manage), "Save to my calendar")}
<p style="margin:8px 0 0;font-size:12px;color:#52617C;text-align:center">Apple or Outlook? Open the calendar invite attached to this email.</p>
<div style="margin-top:24px;border-top:1px solid #E3E9F4;padding-top:18px">
<div style="font-size:16px;font-weight:800">Need to change your day?</div>
<p style="font-size:14px;color:#52617C;margin:4px 0 0">Pick a new time or cancel in one click. It frees your spot for someone else.</p>
${btn(manage, "Reschedule or cancel", true)}</div>`;
  await mail([o.email], `${o.moved ? "Your call is moved" : "You're booked"}: ${when}`, dpaShell(inner), true,
    [{ filename: "dpa-help-center-call.ics", content: icsFile(o.uid, o.start, o.end, o.phone, manage) }], true);
}
async function sendCanceled(o: { email: string; first: string; phone: string; leadId: string; uid: string; start: Date; end: Date }) {
  const again = await bookUrl(o.leadId);
  const inner = `<div style="margin-top:22px;font-size:12px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:#D22630">Call canceled</div>
<h1 style="margin:6px 0 0;font-size:28px;line-height:1.15;font-weight:900;letter-spacing:-.02em">Your call is canceled, ${o.first || "there"}.</h1>
<p style="font-size:16px;line-height:1.6;margin:16px 0 0">Your call on <b>${fmtDayEt(o.start)} at ${fmtTimeEt(o.start)}</b> is canceled. Whenever you're ready, pick a new time. You're closer than you think.</p>
${btn(again, "Book a new time")}`;
  await mail([o.email], `Your call is canceled: ${fmtDayEt(o.start)} at ${fmtTimeEt(o.start)}`, dpaShell(inner), true,
    [{ filename: "dpa-help-center-call.ics", content: icsFile(o.uid, o.start, o.end, o.phone, await manageUrl(o.leadId), true) }], true);
}

// ---- Nearest served city ----
const hav = (a: number, b: number, c: number, d: number) => {
  const r = Math.PI / 180, x = Math.sin((c - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin((d - b) * r / 2) ** 2;
  return 7918 * Math.asin(Math.sqrt(x));
};
async function resolveCity(zip?: string, city?: string) {
  const { data: cities } = await db.from("ws_cities").select("id,state,city,city_key,lat,lng").eq("open", true);
  if (!cities?.length) throw new HttpError(503, "No cities open.");
  const key = String(city || "").trim().toLowerCase();
  const exact = cities.find((c) => c.city_key === key); if (exact) return exact;
  const z = String(zip || "").replace(/\D/g, "").slice(0, 5);
  if (z.length === 5) {
    try {
      const r = await fetch(`https://api.zippopotam.us/us/${z}`); if (r.ok) {
        const j = await r.json(); const p = j.places?.[0];
        if (p) { const la = Number(p.latitude), lo = Number(p.longitude);
          return cities.filter((c) => c.lat != null).sort((a, b) => hav(la, lo, a.lat, a.lng) - hav(la, lo, b.lat, b.lng))[0]; }
      }
    } catch (_) { /* fall through */ }
  }
  return cities.find((c) => c.city_key === "orlando") ?? cities[0];
}

// ---- Who can take a booked call in a city + hub ----
async function eligible(cityId: string, industry: string) {
  const { data: cm } = await db.from("ws_city_members").select("workspace_id").eq("city_id", cityId).eq("industry", industry);
  const ids = (cm ?? []).map((r) => r.workspace_id); if (!ids.length) return [];
  const { data: ws } = await db.from("ws_workspaces").select("id,name,company,owner_name,industry,billing_status,stripe_customer_id,book_enabled,book_cap,last_booked_at,cap_alert_month")
    .in("id", ids).eq("book_enabled", true).in("billing_status", ["trialing", "active"]).not("stripe_customer_id", "is", null);
  const start = etToUtc(monthKey() + "-01", "00:00").toISOString();
  const out = [];
  for (const w of ws ?? []) {
    const { count } = await db.from("ws_bookings").select("id", { count: "exact", head: true }).eq("workspace_id", w.id).gte("created_at", start).gt("charged_cents", 0);
    if ((count ?? 0) >= (w.book_cap || 0)) continue;
    if (industry === "real estate") {
      const { data: ag } = await db.from("ws_referral_agreements").select("id").eq("workspace_id", w.id).limit(1);
      if (!ag?.length) continue;
    }
    const { data: rules } = await db.from("ws_availability_rules").select("weekday,start_time,end_time").eq("workspace_id", w.id);
    if (!rules?.length) continue;
    out.push({ ...w, used: count ?? 0, rules, ...(await dayRules(w.id)) });
  }
  return out;
}
async function busy(wsId: string, from: Date, to: Date) {
  const { data } = await db.from("ws_bookings").select("starts_at,ends_at").eq("workspace_id", wsId).neq("status", "canceled")
    .lt("starts_at", to.toISOString()).gt("ends_at", from.toISOString());
  const { data: blocks } = await db.from("ws_availability_blocks").select("starts_at,ends_at").eq("workspace_id", wsId)
    .lt("starts_at", to.toISOString()).gt("ends_at", from.toISOString());
  return [...(data ?? []), ...(blocks ?? [])].map((b) => [new Date(b.starts_at).getTime(), new Date(b.ends_at).getTime() + 10 * 60000]);
}
// Member's blocked days and one-day hours (Booking calendar). Blocked = no slots that day; day hours replace the weekly hours for that date.
async function dayRules(wsId: string) {
  const { data } = await db.from("ws_booking_settings").select("blocked,day_hours").eq("workspace_id", wsId).maybeSingle();
  return { blocked: Array.isArray(data?.blocked) ? data!.blocked : [], day_hours: data?.day_hours && typeof data.day_hours === "object" ? data.day_hours : {} };
}
function memberSlots(m: any, busyList: number[][], from: Date, days: number) {
  const out = new Set<number>(); const earliest = Date.now() + NOTICE_MIN * 60000;
  const off = new Set<string>(m.blocked ?? []), dh = m.day_hours ?? {};
  for (let i = 0; i < days; i++) {
    const day = new Date(from.getTime() + i * 864e5); const ymd = etYmd(day);
    if (off.has(ymd)) continue;
    const wd = new Date(ymd + "T12:00:00Z").getUTCDay();
    const ranges = dh[ymd]?.opens && dh[ymd]?.closes ? [{ start_time: dh[ymd].opens, end_time: dh[ymd].closes }] : m.rules.filter((x: any) => x.weekday === wd);
    for (const r of ranges) {
      let t = etToUtc(ymd, String(r.start_time).slice(0, 5)).getTime();
      const end = etToUtc(ymd, String(r.end_time).slice(0, 5)).getTime();
      for (; t + SLOT * 60000 <= end; t += SLOT * 60000) {
        if (t < earliest) continue;
        if (busyList.some(([s, e]) => t < e && t + SLOT * 60000 > s)) continue;
        out.add(t);
      }
    }
  }
  return out;
}

// The command center (Bobby) takes every call no paying member takes. A time he already has is never offered or booked twice.
async function commandCenter() {
  const { data } = await db.from("ws_workspaces").select("id,company,owner_name,name").ilike("city", "all cities")
    .eq("industry", "credit repair").in("billing_status", ["trialing", "active"]).order("created_at").limit(1).maybeSingle();
  return data;
}
// Dec 30 2026: everyone under 100% gets their credit, income or tax call from Daisy. Her calendar is its own workspace.
const DAISY = "da15ca11-0000-4000-8000-000000000001";
async function daisyDesk() {
  const { data } = await db.from("ws_workspaces").select("id,company,owner_name,name").eq("id", DAISY).eq("status", "active").maybeSingle();
  return data;
}
async function takenTimes(wsId: string, from: Date, to: Date) {
  const { data, error } = await db.from("ws_bookings").select("starts_at,ends_at").eq("workspace_id", wsId).neq("status", "canceled")
    .lt("starts_at", to.toISOString()).gt("ends_at", from.toISOString());
  if (error) throw error;
  return (data ?? []).map((x) => [Date.parse(x.starts_at), Date.parse(x.ends_at)]);
}
// Hidden only while the command center is the only one taking calls. With paying members, someone else may be free then.
async function hideTaken(list: string[], ready = false) {
  const daisy = ready ? null : await daisyDesk();
  if (daisy) return openTimes(list, await takenTimes(daisy.id, new Date(), new Date(Date.now() + (DAYS_AHEAD + 1) * 864e5)), SLOT);
  const { count } = await db.from("ws_workspaces").select("id", { count: "exact", head: true }).eq("book_enabled", true)
    .in("billing_status", ["trialing", "active"]).not("stripe_customer_id", "is", null);
  const cc = count ? null : await commandCenter();
  if (!cc) return list;
  const off = new Set((await dayRules(cc.id)).blocked), free = list.filter((iso) => !off.has(etYmd(new Date(iso)))); // days off
  return openTimes(free, await takenTimes(cc.id, new Date(), new Date(Date.now() + (DAYS_AHEAD + 1) * 864e5)), SLOT);
}

// Clients can pick any time 9 AM-7 PM Eastern. The round robin then gives the call to the next member free at that time.
const OPEN_START = "09:00", OPEN_END = "19:00";
async function slots(b: Record<string, any>) {
  const g = await leadFromToken(b.t);
  const industry = String(b.industry || "").toLowerCase(); if (!g.allowed.includes(industry)) throw new HttpError(400, "Unknown call type.");
  const city = await resolveCity(g.lead.zip, g.lead.city);
  const earliest = Date.now() + NOTICE_MIN * 60000, list: string[] = [];
  for (let i = 0; i < DAYS_AHEAD; i++) {
    const ymd = etYmd(new Date(Date.now() + i * 864e5));
    let t = etToUtc(ymd, OPEN_START).getTime(); const end = etToUtc(ymd, OPEN_END).getTime();
    for (; t + SLOT * 60000 <= end; t += SLOT * 60000) if (t >= earliest) list.push(new Date(t).toISOString());
  }
  return { city: city.city, state: city.state, hub: HUB[industry], slots: await hideTaken(list, g.track === "homebuyer") };
}


async function book(b: Record<string, any>) {
  const g = await leadFromToken(b.t);
  if (g.track !== "homebuyer") throw new HttpError(409, PREP_FIRST);
  const L = g.lead;
  const cs = Number(L.credit_score ?? L.assessment?.credit_score) || 0, rs = Number(L.current_readiness_score) || 0;
  const info = [cs ? `Credit score: ${cs}` : "", rs ? `Homebuyer readiness: ${rs}%` : "", [L.city, g.state, L.zip].filter(Boolean).join(", ")].filter(Boolean).join("<br>");
  b = { ...b, first_name: L.first_name, last_name: L.last_name, email: L.email, phone: b.phone || L.phone, zip: L.zip, city: L.city, source_ref: L.id, prep: g.track === "prep" };
  if (!g.allowed.includes(String(b.industry || "").toLowerCase())) throw new HttpError(400, "Unknown call type.");
  const industry = String(b.industry || "").toLowerCase();
  // Prep call: 640+ credit but not 100% ready. Goes to Lender Leve only, at the lead price.
  const prep = b.prep === true && industry === "mortgage";
  const unit = prep ? LEAD_CENTS.mortgage : BOOK_CENTS[industry];
  if (!unit) throw new HttpError(400, "Unknown call type.");
  const kind = prep ? "Prep call" : "Booked call";
  const first = String(b.first_name || "").trim().slice(0, 60), last = String(b.last_name || "").trim().slice(0, 60);
  const email = String(b.email || "").trim().toLowerCase().slice(0, 120), phone = String(b.phone || "").replace(/[^0-9+]/g, "").slice(0, 16);
  if (!first || phone.replace(/\D/g, "").length < 10 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new HttpError(400, "Enter your name, phone and email.");
  if (b.consent !== true) throw new HttpError(400, "Please agree to be contacted about your call.");
  const start = new Date(String(b.slot || "")); if (isNaN(start.getTime()) || start.getTime() < Date.now() + 30 * 60000) throw new HttpError(400, "Pick a time.");
  const end = new Date(start.getTime() + SLOT * 60000);
  // One booking per person per hub every 30 days, unless that call was missed: its time passed and nobody connected.
  const since = new Date(Date.now() - 30 * 864e5).toISOString();
  const { data: dup } = await db.from("ws_bookings").select("starts_at,status,first_connected_at,charged_cents").eq("industry", industry).neq("status", "canceled").gte("created_at", since)
    .or(`client_email.eq.${email},client_phone.eq.${phone}`).order("starts_at", { ascending: false }).limit(20);
  const kept = blockingBooking(dup ?? [], Date.now());
  if (kept) return { ok: true, already: true, starts_at: kept.starts_at };
  const city = await resolveCity(b.zip, b.city);
  const daisy = g.track === "homebuyer" ? null : await daisyDesk(); // under 100%: straight to Daisy, no rotation
  const members = daisy ? [] : (await eligible(city.id, industry)).sort((x, y) => (x.last_booked_at ? Date.parse(x.last_booked_at) : 0) - (y.last_booked_at ? Date.parse(y.last_booked_at) : 0));
  for (const m of members) {
    const bl = await busy(m.id, start, end);
    if (!memberSlots(m, bl, new Date(start.getTime() - 864e5), 2).has(start.getTime())) continue;
    const cust = await stripe(`customers/${m.stripe_customer_id}`, undefined, "GET").catch(() => null);
    const def = cust?.invoice_settings?.default_payment_method; if (!def) continue;
    // Primary card first, then backups (up to 3 cards). If every card fails, the member gets an "update your card" email.
    const others = ((await stripe(`customers/${m.stripe_customer_id}/payment_methods?type=card&limit=10`, undefined, "GET").catch(() => null))?.data ?? []).map((x: any) => x.id).filter((x: string) => x !== def);
    const key = await sha(`${m.id}|${email}|${industry}|${start.toISOString()}`);
    let pi: any = null;
    for (const [i, pm] of [def, ...others].slice(0, 3).entries()) {
      try {
        const r = await stripe("payment_intents", { amount: String(unit), currency: "usd", customer: m.stripe_customer_id, payment_method: pm,
          off_session: "true", confirm: "true", "automatic_payment_methods[enabled]": "true", "automatic_payment_methods[allow_redirects]": "never",
          description: `LeadLeve: ${kind.toLowerCase()} (${HUB[industry]}) ${fmtEt(start)}`, "metadata[workspace_id]": m.id, "metadata[kind]": prep ? "prep_call" : "booked_call" }, "POST", "book-" + key.slice(0, 38) + "-" + i);
        if (r.status === "succeeded") { pi = r; break; }
      } catch (_) { /* try the next card */ }
    }
    if (!pi) { await memberNotice(m.id, "Your card on file didn't go through", `<p>We tried to charge your card${others.length ? "s" : ""} on file for a booked call and ${others.length ? "none" : "it"} went through, so that call went to someone else.</p><p>Sign in to LeadLeve, open Agents, tap Contact on your card, and update your card on file.</p><p><a href="${SITE}/app/">Open LeadLeve</a></p>`).catch(() => {}); continue; }
    const { data: lead } = await db.from("ws_leads").insert({ workspace_id: m.id, first_name: first, last_name: last || null, phone, email, state: city.state,
      credit_score: cs || null, city: city.city, section: "new", call_consent: true, sms_consent: b.sms === true, last_activity_at: new Date().toISOString() }).select("id").single();
    if (b.source_ref) await db.from("ws_hub_pool").insert({ industry, first_name: first, last_name: last || null, phone, email, state: city.state, city: city.city,
      sms_consent: b.sms === true, call_consent: true, source_ref: String(b.source_ref).slice(0, 80), assigned_workspace: m.id, assigned_lead: lead!.id, assigned_at: new Date().toISOString() });
    const { data: bk } = await db.from("ws_bookings").insert({ workspace_id: m.id, lead_id: lead!.id, starts_at: start.toISOString(), ends_at: end.toISOString(),
      meeting_type: "phone", status: "booked", industry, charged_cents: unit, payment_intent: pi.id, client_email: email, client_phone: phone,
      source_ref: b.source_ref ? String(b.source_ref).slice(0, 80) : null }).select("id").single();
    await db.from("ws_lead_purchases").insert({ workspace_id: m.id, industry, qty: 1, delivered: 1, unit_cents: unit, charged_cents: unit, payment_intent: pi.id, status: "paid", kind: prep ? "prep" : "booking" });
    await db.from("ws_workspaces").update({ last_booked_at: new Date().toISOString() }).eq("id", m.id);
    let agId: string | null = null;
    if (industry === "real estate") {
      const { data: ag } = await db.from("ws_referral_agreements").select("id,agent_name,broker_name,version,agent_email").eq("workspace_id", m.id).order("signed_at", { ascending: false }).limit(1).single();
      agId = ag?.id ?? null;
      await db.from("ws_referrals").insert({ workspace_id: m.id, lead_id: lead!.id, agreement_id: agId, fee_pct: 25, status: "referred", next_followup_at: new Date(Date.now() + 7 * 864e5).toISOString() });
      await mail([ag?.agent_email, "info@leadleve.com"], `Referral confirmation: ${first} ${last}`,
        `<p style="font-size:18px;font-weight:800">Referral confirmation</p><p><b>${first} ${last}</b> was referred by <b>Douglas R. Thompson, Realtor, La Rosa Realty</b> to <b>${ag?.agent_name}</b> (${ag?.broker_name}) under the signed LeadLeve Real Estate Referral Agreement (${ag?.version}).</p><p><b>Referral fee: 25%</b> of the receiving agent's gross commission, paid broker to broker at closing. Tracked for the life of the client.</p>`);
    }
    const { data: st } = await db.from("ws_booking_settings").select("notify_email").eq("workspace_id", m.id).maybeSingle();
    const who = m.company || m.owner_name || m.name;
    await mail([st?.notify_email], `New ${kind.toLowerCase()}: ${first} ${last}, ${fmtEt(start)}`,
      `<p style="font-size:18px;font-weight:800">You have a new ${kind.toLowerCase()}</p>${prep ? "<p>This buyer has 640+ credit and is finishing their preparation. Help them close the gaps so they can move forward.</p>" : ""}<p><b>${first} ${last}</b><br>${phone}<br>${email}</p>${info ? `<p>${info}</p>` : ""}<p><b>${fmtEt(start)}</b> · 15 minutes · phone call</p><p>Charged ${money(unit)} to your card on file. The client is in your LeadLeve CRM.</p>`);
    await sendConfirmation({ email, first, phone, leadId: L.id, uid: bk?.id || key, start, end });
    // Cap reached: tell the member once a month.
    if (m.used + 1 >= (m.book_cap || 0) && m.cap_alert_month !== monthKey()) {
      await db.from("ws_workspaces").update({ cap_alert_month: monthKey() }).eq("id", m.id);
      await mail([st?.notify_email], `You reached your cap of ${m.book_cap} booked calls`,
        `<p style="font-size:18px;font-weight:800">You reached your monthly cap</p><p>You've received ${m.book_cap} of ${m.book_cap} booked calls this month, so new bookings are going to other members.</p><p>Want more? Raise your cap in LeadLeve under Get clients.</p>`);
    }
    return { ok: true, booking_id: bk?.id, starts_at: start.toISOString(), with: who, city: city.city };
  }
  // Dec 19 2026: every lead gets a call with Bobby. When no paying member takes the booking, it goes to the
  // command center (the "All cities" Credit Leve pilot workspace) at no charge, straight into its CRM and calendar.
  const cc = await commandCenter(), desk = daisy || cc; // the client's card stays in the CRM; the call goes on the desk's calendar
  if (cc && desk) {
    if ((await dayRules(desk.id)).blocked.includes(etYmd(start))) throw new HttpError(409, "We're closed that day. Please pick another.");
    if (!openTimes([start.toISOString()], await takenTimes(desk.id, start, end), SLOT).length) throw new HttpError(409, "That time was just taken. Please pick another.");
    // Reuse the client's card if they're already in the CRM (no duplicates).
    const ten = phone.replace(/\D/g, "").slice(-10);
    const { data: had } = await db.from("ws_leads").select("id").eq("workspace_id", cc.id).or(`email.ilike.${email},phone.ilike.%${ten}`).limit(1);
    const { data: lead } = had?.length ? { data: had[0] } : await db.from("ws_leads").insert({ workspace_id: cc.id, first_name: first, last_name: last || null, phone, email, state: city.state,
      credit_score: cs || null, city: city.city, section: "new", call_consent: true, sms_consent: b.sms === true, last_activity_at: new Date().toISOString() }).select("id").single();
    if (lead) {
      if (b.source_ref) await db.from("ws_hub_pool").insert({ industry, first_name: first, last_name: last || null, phone, email, state: city.state, city: city.city,
        sms_consent: b.sms === true, call_consent: true, source_ref: String(b.source_ref).slice(0, 80), assigned_workspace: cc.id, assigned_lead: lead.id, assigned_at: new Date().toISOString() });
      const { data: bk } = await db.from("ws_bookings").insert({ workspace_id: desk.id, lead_id: lead.id, starts_at: start.toISOString(), ends_at: end.toISOString(),
        meeting_type: "phone", status: "booked", industry, charged_cents: 0, payment_intent: null, client_email: email, client_phone: phone,
        source_ref: b.source_ref ? String(b.source_ref).slice(0, 80) : null }).select("id").single();
      if (bk) {
        const { data: st } = await db.from("ws_booking_settings").select("notify_email").eq("workspace_id", desk.id).maybeSingle();
        await mail([st?.notify_email], `New ${kind.toLowerCase()}: ${first} ${last}, ${fmtEt(start)}`,
          `<p style="font-size:18px;font-weight:800">You have a new ${kind.toLowerCase()}</p><p><b>${first} ${last}</b><br>${phone}<br>${email}</p>${info ? `<p>${info}</p>` : ""}<p>${HUB[industry] || industry} · ${city.city}, ${city.state}</p><p><b>${fmtEt(start)}</b> · 15 minutes · phone call</p><p>No charge. The client is in your LeadLeve CRM.</p>`).catch(() => {});
        await sendConfirmation({ email, first, phone, leadId: L.id, uid: bk.id, start, end });
        return { ok: true, booking_id: bk.id, starts_at: start.toISOString(), with: desk.company || desk.owner_name || desk.name, city: city.city };
      }
    }
  }
  // Nobody in the rotation is free at that time: keep the booking and send it to the LeadLeve team to place.
  const { data: pend } = await db.from("ws_pending_bookings").insert({ industry, city: city.city, state: city.state, starts_at: start.toISOString(), first_name: first, last_name: last || null,
    phone, email, sms_consent: b.sms === true, source_ref: b.source_ref ? String(b.source_ref).slice(0, 80) : null }).select("id").single();
  await mail(["info@leadleve.com"], `Unassigned call: ${first} ${last}, ${HUB[industry]}, ${fmtEt(start)}`,
    `<p style="font-size:18px;font-weight:800">A client booked a time no member had open</p><p><b>${first} ${last}</b><br>${phone}<br>${email}</p>${info ? `<p>${info}</p>` : ""}<p>${HUB[industry]} · ${city.city}, ${city.state}<br><b>${fmtEt(start)}</b></p><p>Please assign this call or reach out to the client.</p>`);
  await sendConfirmation({ email, first, phone, leadId: L.id, uid: pend?.id || L.id, start, end });
  return { ok: true, pending: true, starts_at: start.toISOString(), city: city.city };
}

// ---- Lead self-service: see, reschedule or cancel their own upcoming calls (personal signed link) ----
async function upcoming(leadId: string) {
  const now = new Date().toISOString();
  const { data: a } = await db.from("ws_bookings").select("id,workspace_id,industry,starts_at,ends_at").eq("source_ref", leadId)
    .in("status", ["booked", "confirmed"]).gt("starts_at", now).order("starts_at");
  const { data: p } = await db.from("ws_pending_bookings").select("id,industry,starts_at").eq("source_ref", leadId)
    .neq("status", "canceled").is("booking_id", null).gt("starts_at", now).order("starts_at");
  return [...(a ?? []).map((x) => ({ ...x, kind: "member" })), ...(p ?? []).map((x) => ({ ...x, kind: "pending", workspace_id: null,
    ends_at: new Date(Date.parse(x.starts_at) + SLOT * 60000).toISOString() }))]
    .sort((x, y) => Date.parse(x.starts_at) - Date.parse(y.starts_at));
}
async function findMine(leadId: string, id: unknown) {
  const bk = (await upcoming(leadId)).find((x) => x.id === String(id || ""));
  if (!bk) throw new HttpError(404, "We couldn't find that call. It may have already passed or been canceled.");
  return bk;
}
function openWindow() {
  const earliest = Date.now() + NOTICE_MIN * 60000, list: number[] = [];
  for (let i = 0; i < DAYS_AHEAD; i++) {
    const ymd = etYmd(new Date(Date.now() + i * 864e5));
    let t = etToUtc(ymd, OPEN_START).getTime(); const end = etToUtc(ymd, OPEN_END).getTime();
    for (; t + SLOT * 60000 <= end; t += SLOT * 60000) if (t >= earliest) list.push(t);
  }
  return list;
}
async function rescheduleSlots(bk: any) {
  if (bk.kind !== "member") return openWindow(); // Not yet placed with a member: any open hour.
  const { data: rules } = await db.from("ws_availability_rules").select("weekday,start_time,end_time").eq("workspace_id", bk.workspace_id);
  const from = new Date(), to = new Date(Date.now() + DAYS_AHEAD * 864e5);
  const own = Date.parse(bk.starts_at);
  const bl = (await busy(bk.workspace_id, from, to)).filter(([s]) => s !== own); // the call being moved doesn't block itself
  const open = new Set(openWindow());
  return [...memberSlots({ rules: rules ?? [], ...(await dayRules(bk.workspace_id)) }, bl, from, DAYS_AHEAD)].filter((t) => open.has(t)).sort((a, b) => a - b);
}
async function memberNotice(wsId: string, subject: string, html: string) {
  const { data: st } = await db.from("ws_booking_settings").select("notify_email").eq("workspace_id", wsId).maybeSingle();
  if (st?.notify_email) await mail([st.notify_email], subject, html);
}
async function manage(b: Record<string, any>) {
  const g = await leadFromToken(b.t);
  const list = await upcoming(g.lead.id);
  return { first_name: g.lead.first_name, email: g.lead.email, phone: fmtPhone(g.lead.phone), track: g.track,
    bookings: list.map((x) => ({ id: x.id, industry: x.industry, starts_at: x.starts_at })) };
}
async function reslots(b: Record<string, any>) {
  const g = await leadFromToken(b.t);
  const bk = await findMine(g.lead.id, b.id);
  return { slots: (await rescheduleSlots(bk)).map((t) => new Date(t).toISOString()) };
}
async function reschedule(b: Record<string, any>) {
  const g = await leadFromToken(b.t), L = g.lead;
  const bk = await findMine(L.id, b.id);
  const start = new Date(String(b.slot || "")); const t = start.getTime();
  if (isNaN(t) || !(await rescheduleSlots(bk)).includes(t)) throw new HttpError(409, "That time was just taken. Please pick another.");
  const end = new Date(t + SLOT * 60000), was = new Date(bk.starts_at);
  const name = `${L.first_name || ""} ${L.last_name || ""}`.trim();
  if (bk.kind === "member") {
    await db.from("ws_bookings").update({ starts_at: start.toISOString(), ends_at: end.toISOString() }).eq("id", bk.id);
    await memberNotice(bk.workspace_id, `Call moved: ${name}, ${fmtEt(start)}`,
      `<p style="font-size:18px;font-weight:800">Your client moved their call</p><p><b>${name}</b><br>${fmtPhone(L.phone)}<br>${L.email}</p><p>New time: <b>${fmtEt(start)}</b><br><span style="color:#52617C">Was: ${fmtEt(was)}</span></p>`);
  } else {
    await db.from("ws_pending_bookings").update({ starts_at: start.toISOString() }).eq("id", bk.id);
    await mail(["info@leadleve.com"], `Unassigned call moved: ${name}, ${fmtEt(start)}`,
      `<p><b>${name}</b> moved their unassigned call to <b>${fmtEt(start)}</b> (was ${fmtEt(was)}).</p>`);
  }
  await sendConfirmation({ email: L.email, first: L.first_name, phone: L.phone, leadId: L.id, uid: bk.id, start, end, moved: true });
  return { ok: true, id: bk.id, starts_at: start.toISOString() };
}
async function cancelCall(b: Record<string, any>) {
  const g = await leadFromToken(b.t), L = g.lead;
  const bk = await findMine(L.id, b.id);
  const start = new Date(bk.starts_at), end = new Date(bk.ends_at);
  const name = `${L.first_name || ""} ${L.last_name || ""}`.trim();
  if (bk.kind === "member") {
    await db.from("ws_bookings").update({ status: "canceled" }).eq("id", bk.id);
    await memberNotice(bk.workspace_id, `Call canceled: ${name}, ${fmtEt(start)}`,
      `<p style="font-size:18px;font-weight:800">Your client canceled their call</p><p><b>${name}</b><br>${fmtPhone(L.phone)}<br>${L.email}</p><p>Was: <b>${fmtEt(start)}</b>. That time is open again on your calendar.</p>`);
  } else {
    await db.from("ws_pending_bookings").update({ status: "canceled" }).eq("id", bk.id);
    await mail(["info@leadleve.com"], `Unassigned call canceled: ${name}, ${fmtEt(start)}`, `<p><b>${name}</b> canceled their unassigned call for ${fmtEt(start)}.</p>`);
  }
  await sendCanceled({ email: L.email, first: L.first_name, phone: L.phone, leadId: L.id, uid: bk.id, start, end });
  return { ok: true };
}

// ---- Live client feed for members (anonymized, real activity only) ----
const METRO = (z: string) => { const p = Number(String(z || "").slice(0, 3));
  if (p >= 330 && p <= 332) return "Miami"; if (p === 333 || p === 334) return "Fort Lauderdale";
  if (p === 327 || p === 328 || p === 347) return "Orlando"; if ((p >= 335 && p <= 338) || p === 346) return "Tampa";
  if ((p >= 300 && p <= 303) || p === 311) return "Atlanta"; if (p === 313 || p === 314) return "Savannah"; return null; };
async function liveFeed(ws: string) {
  const { data: w } = await db.from("ws_workspaces").select("industry,city").eq("id", ws).single();
  const pilot = /^all cities$/i.test(w?.city || ""); // Pilot member: every city, one command center.
  const { data: cm } = await db.from("ws_city_members").select("ws_cities(city)").eq("workspace_id", ws).limit(1).maybeSingle();
  const myCity = pilot ? "all cities" : (cm as any)?.ws_cities?.city || null, ind = w?.industry || "";
  const since = new Date(Date.now() - 60 * 864e5).toISOString();
  const { data: rows } = await db.from("prephub_leads").select("lead_id,email,first_name,zip,credit_score,current_readiness_score,assessment,created_at,updated_at").gte("updated_at", since).order("updated_at", { ascending: false }).limit(500);
  // Same test-lead rule as ws_is_test_lead(): test and QA leads never show to members.
  const isTest = (l: any) => /^DPA-(COHORT|RELEASE|TEST|QA)-/.test(l.lead_id || "") || /^drtglobal(\+[^@]*)?@gmail\.com$/i.test(l.email || "") || /^instagramtest@/i.test(l.email || "")
    || l.assessment?.test_cohort?.is_test === true || String(l.assessment?.owner_test) === "true" || String(l.assessment?.is_test) === "true";
  const list = (rows ?? []).filter((l: any) => !isTest(l)).map((l: any) => {
    const cs = Number(l.credit_score ?? l.assessment?.credit_score) || 0, rs = Number(l.current_readiness_score) || 0;
    const track = rs >= 100 ? "real estate" : cs >= 640 ? "mortgage" : "credit repair";
    return { l, cs, rs, track, city: METRO(l.zip) };
  }).filter((x) => (pilot || x.city) && x.track === ind).map((x) => (pilot && !x.city ? { ...x, city: "Other" } : x));
  // Same rule as "clients available": joined in the last 30 days, city by ZIP, hub by track.
  const dayStart = new Date(Date.now() - 864e5).getTime(), d30 = Date.now() - 30 * 864e5;
  const count = (arr: any[]) => ({ active: arr.filter((x) => Date.parse(x.l.created_at) >= d30).length, today: arr.filter((x) => Date.parse(x.l.created_at) >= dayStart).length });
  const stage = (x: any) => x.rs >= 100 ? "100% ready to buy" : x.rs > 0 ? `preparing · ${x.rs}% ready` : "started preparing";
  const mineList = pilot ? list : list.filter((x) => x.city === myCity);
  return { city: myCity, mine: count(mineList), all: count(list),
    events: mineList.slice(0, 25).map((x) => ({ who: (String(x.l.first_name || "").trim()[0] || "A").toUpperCase() + ".", city: x.city, mine: pilot || x.city === myCity,
      credit: x.cs ? (x.cs >= 800 ? "800+" : Math.floor(x.cs / 20) * 20 + "s") : null, stage: stage(x), at: x.l.updated_at })) };
}

// ---- 7-day activity seat: buy clients at least once every 7 days (or have an upcoming booked call) to keep your seat ----
const SEAT_DAYS = 7;
async function seatInfo(ws: string) {
  const { data: w } = await db.from("ws_workspaces").select("created_at,billing_status,seat_status,seat_suspended_at,reactivated_at,city").eq("id", ws).single();
  const { data: lp } = await db.from("ws_lead_purchases").select("created_at").eq("workspace_id", ws).eq("status", "paid").eq("kind", "lead").order("created_at", { ascending: false }).limit(1).maybeSingle();
  const { count: up } = await db.from("ws_bookings").select("id", { count: "exact", head: true }).eq("workspace_id", ws).neq("status", "canceled").gt("starts_at", new Date().toISOString());
  const start = Math.max(Date.parse(w!.created_at), lp ? Date.parse(lp.created_at) : 0);
  const deadline = start + SEAT_DAYS * 864e5;
  return { status: w!.seat_status || "active", city: w!.city, upcoming: up ?? 0, last_purchase: lp?.created_at ?? null, deadline: new Date(deadline).toISOString(),
    days_left: Math.max(0, Math.ceil((deadline - Date.now()) / 864e5)), suspended_at: w!.seat_suspended_at, reactivated_at: w!.reactivated_at, billing: w!.billing_status };
}
async function memberEmail(ws: string) {
  const { data: st } = await db.from("ws_booking_settings").select("notify_email").eq("workspace_id", ws).maybeSingle();
  if (st?.notify_email) return st.notify_email;
  const { data: m } = await db.from("ws_members").select("email").eq("workspace_id", ws).eq("role", "owner").limit(1).maybeSingle();
  return m?.email ?? null;
}
async function reactivate(ws: string) {
  const { data: w } = await db.from("ws_workspaces").select("seat_status,seat_city_id,industry,billing_status").eq("id", ws).single();
  if (w?.seat_status !== "suspended") return { ...(await seatInfo(ws)), reactivated: false };
  if (!["trialing", "active"].includes(w.billing_status)) throw new HttpError(402, "Your membership isn't active. Restart it to reactivate your seat.");
  const { data: c } = await db.from("ws_cities").select("id,city,seats").eq("id", w.seat_city_id).maybeSingle();
  if (!c) throw new HttpError(409, "We couldn't find your city. Email info@leadleve.com.");
  const { count } = await db.from("ws_city_members").select("workspace_id", { count: "exact", head: true }).eq("city_id", c.id).eq("industry", w.industry);
  if ((count ?? 0) >= c.seats) throw new HttpError(409, `${c.city} is full right now. Your seat went to another member. Join the waitlist to get the next open seat.`);
  const took = await db.from("ws_city_members").insert({ city_id: c.id, industry: w.industry, workspace_id: ws });
  if (took.error) throw new HttpError(409, `${c.city} just filled up. Join the waitlist to get the next open seat.`);
  await db.from("ws_workspaces").update({ seat_status: "active", seat_suspended_at: null, seat_warned_at: null, reactivated_at: new Date().toISOString() }).eq("id", ws);
  return { ...(await seatInfo(ws)), reactivated: true };
}
async function seatSweep(key: unknown) {
  const { data: k } = await db.from("ws_private").select("value").eq("name", "seat_sweep_key").single();
  if (!k || String(key || "") !== k.value) throw new HttpError(403, "Forbidden.");
  const out = { warned: 0, suspended: 0, freed: 0 };
  const { data: seats } = await db.from("ws_city_members").select("workspace_id,city_id,ws_workspaces(billing_status,seat_status,seat_warned_at,reactivated_at,city)");
  for (const s of seats ?? []) {
    const w: any = (s as any).ws_workspaces; const ws = s.workspace_id;
    if (/^all cities$/i.test(w?.city || "")) continue; // pilot command center is exempt from the 7-day rule
    if (!["trialing", "active"].includes(w?.billing_status)) { // canceled or never paid: free the seat
      await db.from("ws_city_members").delete().eq("workspace_id", ws).eq("city_id", s.city_id); out.freed++; continue; }
    const i = await seatInfo(ws); if (i.upcoming > 0) continue;
    const left = Date.parse(i.deadline) - Date.now();
    const graceOk = !w.reactivated_at || Date.now() - Date.parse(w.reactivated_at) > 3600e3;
    if (left <= 0 && graceOk) {
      await db.from("ws_city_members").delete().eq("workspace_id", ws).eq("city_id", s.city_id);
      await db.from("ws_workspaces").update({ seat_status: "suspended", seat_city_id: s.city_id, seat_suspended_at: new Date().toISOString() }).eq("id", ws);
      const to = await memberEmail(ws); if (to) await mail([to], `Your ${w.city} seat is paused`,
        `<p style="font-size:18px;font-weight:800">Your ${w.city} seat is paused</p><p>LeadLeve seats are activity based. No clients were bought in the last ${SEAT_DAYS} days and no calls are booked, so your seat was released for another member.</p><p>You can reactivate yourself in a minute: log in, tap <b>Reactivate my seat</b>, and buy at least 1 client. If ${w.city} is full, you'll be offered the waitlist.</p><p><a href="https://www.leadleve.com/app/" style="display:inline-block;background:#D22630;color:#fff;text-decoration:none;font-weight:800;padding:14px 24px;border-radius:999px">Reactivate my seat</a></p>`);
      out.suspended++;
    } else if (left > 0 && left <= 2 * 864e5 && (!w.seat_warned_at || Date.parse(w.seat_warned_at) < Date.parse(i.deadline) - SEAT_DAYS * 864e5)) {
      await db.from("ws_workspaces").update({ seat_warned_at: new Date().toISOString() }).eq("id", ws);
      const d = new Date(i.deadline).toLocaleString("en-US", { timeZone: TZ, weekday: "long", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" });
      const to = await memberEmail(ws); if (to) await mail([to], `Keep your ${w.city} seat: buy a client by ${d.split(",").slice(0, 2).join(",")}`,
        `<p style="font-size:18px;font-weight:800">Keep your ${w.city} seat</p><p>LeadLeve seats are activity based. Buy at least 1 client by <b>${d} ET</b> to keep your seat. If not, your seat is released to the next member.</p><p><a href="https://www.leadleve.com/app/" style="display:inline-block;background:#D22630;color:#fff;text-decoration:none;font-weight:800;padding:14px 24px;border-radius:999px">Get clients</a></p>`);
      out.warned++;
    }
  }
  return out;
}

// ---- Member settings ----
const { who, agentRoute } = makeAgents({ db, HttpError, sha, stripe, mail, SITE });
async function session(token: string | null) {
  if (!token) throw new HttpError(401, "Not logged in.");
  const { data } = await db.from("ws_sessions").select("workspace_id").eq("token_hash", await sha(token)).gt("expires_at", new Date().toISOString()).maybeSingle();
  if (!data) throw new HttpError(401, "Not logged in."); return data.workspace_id as string;
}
async function prefsGet(ws: string) {
  const { data: w } = await db.from("ws_workspaces").select("industry,book_enabled,book_cap").eq("id", ws).single();
  const start = etToUtc(monthKey() + "-01", "00:00").toISOString();
  const { data: bks } = await db.from("ws_bookings").select("id,starts_at,status,charged_cents,created_at,lead_id,ws_leads(first_name,last_name,phone)")
    .eq("workspace_id", ws).gt("charged_cents", 0).order("starts_at", { ascending: false }).limit(25);
  const used = (bks ?? []).filter((x) => x.created_at >= start).length;
  return { enabled: w?.book_enabled ?? false, cap: w?.book_cap ?? 0, used, unit_cents: BOOK_CENTS[w?.industry ?? ""] ?? 0, hub: HUB[w?.industry ?? ""],
    bookings: (bks ?? []).map((x: any) => ({ starts_at: x.starts_at, status: x.status, charged_cents: x.charged_cents,
      lead_id: x.lead_id, name: `${x.ws_leads?.first_name ?? ""} ${x.ws_leads?.last_name ?? ""}`.trim(), phone: x.ws_leads?.phone })) };
}
async function prefsSave(ws: string, b: Record<string, any>) {
  const enabled = b.enabled === true, cap = Math.max(0, Math.min(200, Math.floor(Number(b.cap) || 0)));
  if (enabled && cap < 1) throw new HttpError(400, "Set how many booked calls you want each month.");
  if (enabled && b.agree !== true) throw new HttpError(400, "Please check the box to authorize the charges.");
  const { data: w } = await db.from("ws_workspaces").select("billing_status,stripe_customer_id,book_terms_at").eq("id", ws).single();
  if (enabled && (!["trialing", "active"].includes(w?.billing_status) || !w?.stripe_customer_id)) throw new HttpError(402, "Start your membership first.");
  await db.from("ws_workspaces").update({ book_enabled: enabled, book_cap: cap, book_terms_at: enabled ? new Date().toISOString() : w?.book_terms_at, cap_alert_month: null }).eq("id", ws);
  return prefsGet(ws);
}

async function hoursSave(ws: string, b: Record<string, any>) {
  const email = String(b.email || "").trim().toLowerCase(), phone = String(b.phone || "").replace(/[^0-9+]/g, "").slice(0, 16);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new HttpError(400, "Enter a valid email.");
  if (phone.replace(/\D/g, "").length < 10) throw new HttpError(400, "Enter a valid mobile number.");
  const hours = (Array.isArray(b.hours) ? b.hours : []).map((h: any) => ({ weekday: Number(h.weekday), start: String(h.start || ""), end: String(h.end || "") }))
    .filter((h: any) => h.weekday >= 0 && h.weekday <= 6 && /^\d\d:\d\d$/.test(h.start) && /^\d\d:\d\d$/.test(h.end));
  if (!hours.length) throw new HttpError(400, "Choose at least one day.");
  if (hours.some((h: any) => h.start >= h.end)) throw new HttpError(400, "Each time block must end after it starts.");
  for (let d = 0; d < 7; d++) { const l = hours.filter((h: any) => h.weekday === d).sort((x: any, y: any) => x.start.localeCompare(y.start));
    for (let i = 1; i < l.length; i++) if (l[i].start < l[i - 1].end) throw new HttpError(400, "Two time blocks on the same day overlap."); }
  await db.from("ws_booking_settings").upsert({ workspace_id: ws, notify_email: email, notify_phone: phone, setup_done_at: new Date().toISOString() }, { onConflict: "workspace_id" });
  await db.from("ws_availability_rules").delete().eq("workspace_id", ws);
  await db.from("ws_availability_rules").insert(hours.map((h: any) => ({ workspace_id: ws, weekday: h.weekday, start_time: h.start, end_time: h.end })));
  await db.from("ws_workspaces").update({ timezone: TZ, has_calendar: true }).eq("id", ws);
  return { ok: true };
}

Deno.serve(async (req) => {
  const headers = { ...cors(req.headers.get("origin")), "Content-Type": "application/json" };
  if (req.method === "OPTIONS") return new Response(null, { headers });
  try {
    const b = await req.json().catch(() => ({}));
    const a = String(b.action || ""); let out;
    const agOut = await agentRoute(a, b, req.headers.get("x-ws-session"));
    if (agOut !== undefined) out = agOut;
    else if (a === "lead") { const g = await leadFromToken(b.t); out = { first_name: g.lead.first_name, phone: g.lead.phone, email: g.lead.email, state: g.state, track: g.track }; }
    else if (a === "send_link") out = await sendLink(b);
    else if (a === "my_link") out = await myLink(req.headers.get("authorization"), b);
    else if (a === "slots") out = await slots(b);
    else if (a === "pub_slots" || a === "ig_book") { const ig = makeIg({ db, HttpError, sign, leadFromToken, book, etYmd, etToUtc, NOTICE_MIN, DAYS_AHEAD, OPEN_START, OPEN_END, SLOT, hideTaken });
      out = a === "pub_slots" ? await ig.pubSlots() : await ig.igBook(b); }
    else if (a === "book") out = await book(b);
    else if (a === "manage") out = await manage(b);
    else if (a === "reslots") out = await reslots(b);
    else if (a === "reschedule") out = await reschedule(b);
    else if (a === "cancel") out = await cancelCall(b);
    else if (a === "set_score") { const ws = await session(req.headers.get("x-ws-session")); const sc = Math.round(Number(b.score));
      if (!(sc >= 300 && sc <= 850)) throw new HttpError(400, "Enter a score from 300 to 850.");
      const { data: l } = await db.from("ws_leads").select("id").eq("id", String(b.leadId || "")).eq("workspace_id", ws).maybeSingle();
      if (!l) throw new HttpError(404, "Not found.");
      await db.from("ws_leads").update({ credit_score: sc, credit_updated_at: new Date().toISOString(), last_activity_at: new Date().toISOString() }).eq("id", l.id); out = { ok: true }; }
    else if (a === "prepared") { // Credit Leve: client reached 640+. Recorded and sent back to the DPA Help Center team.
      const ws = await session(req.headers.get("x-ws-session"));
      const { data: w } = await db.from("ws_workspaces").select("industry,company,owner_name,name,city").eq("id", ws).single();
      if (w?.industry !== "credit repair") throw new HttpError(400, "Prepared is for Credit Leve clients.");
      const { data: l } = await db.from("ws_leads").select("id,first_name,last_name,credit_score").eq("id", String(b.leadId || "")).eq("workspace_id", ws).maybeSingle();
      if (!l) throw new HttpError(404, "Not found.");
      if (!(Number(l.credit_score) >= 640)) throw new HttpError(400, "Update the client's credit score to 640 or higher first.");
      const { data: pool } = await db.from("ws_hub_pool").select("id,source_ref").eq("assigned_lead", l.id).maybeSingle();
      const ins = await db.from("ws_lead_completions").insert({ workspace_id: ws, lead_id: l.id, industry: "credit repair", milestone: "Credit repair complete: 640+ credit score",
        client_consent: false, pool_id: pool?.id ?? null, source_ref: pool?.source_ref ?? null });
      if (ins.error && ins.error.code !== "23505") throw new HttpError(500, "Could not save.");
      await db.from("ws_leads").update({ completed_at: new Date().toISOString(), last_activity_at: new Date().toISOString() }).eq("id", l.id);
      await mail(["info@dpahelpcenter.com"], `640+ prepared: ${l.first_name} ${l.last_name || ""} (${l.credit_score})`,
        `<p style="font-size:18px;font-weight:800">Client reached 640+</p><p><b>${l.first_name} ${l.last_name || ""}</b> now has a <b>${l.credit_score}</b> credit score.</p><p>Marked Prepared by ${w.company || w.owner_name || w.name} (Credit Leve, ${w.city}).</p>${pool?.source_ref ? `<p>PrepHub lead id: ${pool.source_ref}</p>` : ""}`);
      out = { ok: true }; }
    else if (a === "live_now") { const ws = await session(req.headers.get("x-ws-session")); // Clients in their PrepHub right now.
      const { data, error } = await db.rpc("ws_live_now", { p_ws: ws }); if (error) throw new HttpError(500, "Live now is not available.");
      out = { live: data ?? [] }; }
    else if (a === "notes_list") { const ws = await session(req.headers.get("x-ws-session"));
      const { data } = await db.from("ws_lead_notes").select("id,body,via,author,created_at").eq("workspace_id", ws).eq("lead_id", String(b.leadId || "")).order("created_at", { ascending: false }).limit(100);
      out = { notes: data ?? [] }; }
    else if (a === "notes_counts") { const ws = await session(req.headers.get("x-ws-session")); // per client: how many notes + newest
      const { data } = await db.from("ws_lead_notes").select("lead_id,body,created_at").eq("workspace_id", ws).order("created_at", { ascending: false }).limit(5000);
      const m: Record<string, { n: number; last: string; at: string }> = {};
      for (const r of data ?? []) { const k = r.lead_id as string; if (!m[k]) m[k] = { n: 0, last: r.body as string, at: r.created_at as string }; m[k].n++; }
      out = { counts: m }; }
    else if (a === "note_edit") { const ws = await session(req.headers.get("x-ws-session")); const body = String(b.body || "").trim().slice(0, 5000);
      if (!body) throw new HttpError(400, "A note can't be empty.");
      const { data: n } = await db.from("ws_lead_notes").update({ body }).eq("id", String(b.id || "")).eq("workspace_id", ws).select("id,body,via,author,created_at").maybeSingle();
      if (!n) throw new HttpError(404, "Not found."); out = { ok: true, note: n }; }
    else if (a === "notes_delete") { const ws = await session(req.headers.get("x-ws-session")); // one or many
      const ids = (Array.isArray(b.ids) ? b.ids : []).map(String).filter((x: string) => /^[0-9a-f-]{36}$/i.test(x)).slice(0, 500);
      if (!ids.length) throw new HttpError(400, "Pick at least one note.");
      const { data: gone } = await db.from("ws_lead_notes").delete().eq("workspace_id", ws).in("id", ids).select("id"); out = { ok: true, deleted: (gone ?? []).length }; }
    else if (a === "note_add") { const me = await who(req.headers.get("x-ws-session")), ws = me.ws; const body = String(b.body || "").trim().slice(0, 5000);
      if (!body) throw new HttpError(400, "Write or say a note first.");
      const { data: l } = await db.from("ws_leads").select("id").eq("id", String(b.leadId || "")).eq("workspace_id", ws).maybeSingle();
      if (!l) throw new HttpError(404, "Not found.");
      const { data: n } = await db.from("ws_lead_notes").insert({ workspace_id: ws, lead_id: l.id, body, via: b.via === "voice" ? "voice" : "typed", author: me.agent ? me.agent.name : String((await db.from("ws_workspaces").select("owner_name").eq("id", ws).single()).data?.owner_name || "Owner").split(" ")[0] }).select("id,body,via,author,created_at").single();
      await db.from("ws_leads").update({ last_activity_at: new Date().toISOString() }).eq("id", l.id); out = { ok: true, note: n }; }
    else if (a === "outreach") { // Not Engaged outreach counters: each tap adds one (called / texted / emailed / webinar sent).
      const ws = await session(req.headers.get("x-ws-session")); const k = String(b.kind || "");
      if (!["calls", "texts", "emails", "webinars"].includes(k)) throw new HttpError(400, "Pick an outreach type.");
      const col = "out_" + k;
      const { data: l } = await db.from("ws_leads").select(`id,${col}`).eq("id", String(b.leadId || "")).eq("workspace_id", ws).maybeSingle();
      if (!l) throw new HttpError(404, "Not found.");
      const delta = Number(b.delta) === -1 ? -1 : 1; // + adds one, - takes one away (never below 0)
      const count = Math.max(0, (Number((l as Record<string, unknown>)[col]) || 0) + delta);
      await db.from("ws_leads").update({ [col]: count, last_activity_at: new Date().toISOString() }).eq("id", l.id); out = { ok: true, count }; }
    else if (a === "set_recurring") { const ws = await session(req.headers.get("x-ws-session"));
      const { data: l } = await db.from("ws_leads").select("id").eq("id", String(b.leadId || "")).eq("workspace_id", ws).maybeSingle();
      if (!l) throw new HttpError(404, "Not found.");
      await db.from("ws_leads").update({ recurring: b.on === true, last_activity_at: new Date().toISOString() }).eq("id", l.id); out = { ok: true }; }
    else if (a === "mark_closed") { const ws = await session(req.headers.get("x-ws-session"));
      const { data: l } = await db.from("ws_leads").select("id").eq("id", String(b.leadId || "")).eq("workspace_id", ws).maybeSingle();
      if (!l) throw new HttpError(404, "Not found.");
      await db.from("ws_leads").update({ section: "client", closed_at: new Date().toISOString(), last_activity_at: new Date().toISOString() }).eq("id", l.id); out = { ok: true }; }
    else if (a === "move_stage") { const ws = await session(req.headers.get("x-ws-session")); const to = String(b.section || "");
      if (!["new", "not_engaged", "engaged", "ready", "client", "archive"].includes(to)) throw new HttpError(400, "Pick a stage.");
      const { data: l } = await db.from("ws_leads").select("id,closed_at").eq("id", String(b.leadId || "")).eq("workspace_id", ws).maybeSingle();
      if (!l) throw new HttpError(404, "Not found.");
      await db.from("ws_leads").update({ section: to, ...(to === "client" && !l.closed_at ? { closed_at: new Date().toISOString() } : {}), last_activity_at: new Date().toISOString() }).eq("id", l.id); out = { ok: true }; }
    else if (a === "archive_leads") { // Batch delete from the CRM: hidden from the member's lists (kept on file, not erased).
      const ws = await session(req.headers.get("x-ws-session"));
      const ids = (Array.isArray(b.leadIds) ? b.leadIds : []).map(String).filter((x: string) => /^[0-9a-f-]{36}$/i.test(x)).slice(0, 500);
      if (!ids.length) throw new HttpError(400, "Pick at least one client.");
      const { data: done } = await db.from("ws_leads").update({ section: "archived", last_activity_at: new Date().toISOString() }).eq("workspace_id", ws).in("id", ids).select("id");
      out = { ok: true, count: done?.length ?? 0 }; }
    else if (a === "cancel_membership") { // Self-serve cancel. In the free trial: canceled now, never charged. After: stops at the end of the paid period.
      const ws = await session(req.headers.get("x-ws-session"));
      const { data: w } = await db.from("ws_workspaces").select("billing_status,stripe_subscription_id").eq("id", ws).single();
      const trial = w?.billing_status === "trialing";
      if (w?.stripe_subscription_id) {
        if (trial) await stripe(`subscriptions/${w.stripe_subscription_id}`, undefined, "DELETE");
        else await stripe(`subscriptions/${w.stripe_subscription_id}`, { cancel_at_period_end: "true" });
      }
      await db.from("ws_workspaces").update(trial || !w?.stripe_subscription_id ? { billing_status: "canceled", book_enabled: false } : { cancel_at_period_end: true }).eq("id", ws);
      await mail(["info@leadleve.com"], `Membership canceled${trial ? " (in trial)" : ""}`, `<p>Workspace ${ws} canceled their membership${trial ? " during the free trial. No charge." : ". Stops at the end of the paid period."}</p>`);
      out = { ok: true, trial }; }
    else if (a === "seat") out = await seatInfo(await session(req.headers.get("x-ws-session")));
    else if (a === "reactivate") out = await reactivate(await session(req.headers.get("x-ws-session")));
    else if (a === "seat_sweep") out = await seatSweep(b.key);
    else if (a === "live_feed") out = await liveFeed(await session(req.headers.get("x-ws-session")));
    else if (a === "prefs_get") out = await prefsGet(await session(req.headers.get("x-ws-session")));
    else if (a === "hours_save") out = await hoursSave(await session(req.headers.get("x-ws-session")), b);
    else if (a === "prefs_save") out = await prefsSave(await session(req.headers.get("x-ws-session")), b);
    else throw new HttpError(400, "Unknown action.");
    return new Response(JSON.stringify(out), { headers });
  } catch (e) {
    return new Response(JSON.stringify({ error: e instanceof HttpError ? e.message : "Something went wrong." }), { status: e instanceof HttpError ? e.status : 500, headers });
  }
});


