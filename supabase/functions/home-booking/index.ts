// Homepage booking: the step right after the homepage questions.
// 100% ready goes to Doug's calendar. Under 100% goes to Daisy's, through the live leadleve-booking function.
import { createClient } from "npm:@supabase/supabase-js@2.112.3";
import { bookingLink } from "../_shared/booking-link.ts";

const project = Deno.env.get("SUPABASE_URL")!;
const db = createClient(project, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const site = "https://www.dpahelpcenter.com";
class Problem extends Error { constructor(public status: number, message: string) { super(message); } }

async function bobby(body: Record<string, unknown>) {
  const response = await fetch(project + "/functions/v1/leadleve-booking", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(25000),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Problem(response.status, result.error || "Booking is temporarily unavailable.");
  return result;
}
async function doug(lead: string, action: string, slot: string | null = null) {
  const { data, error } = await db.rpc("doug_ready_calendar", { p_lead: lead, p_action: action, p_slot: slot });
  if (error) throw error;
  if (data?.error) throw new Problem(409, data.error);
  return data;
}

// Same rule the Instagram booking page uses: the lead ID and email must match, saved within the last hour.
async function visitor(body: Record<string, unknown>) {
  const leadId = String(body.lead_id || "").slice(0, 100), email = String(body.email || "").trim().toLowerCase();
  if (!/^DPA-[A-Za-z0-9-]+$/.test(leadId) || !email) throw new Problem(400, "Please finish the questions first.");
  const { data: lead, error } = await db.from("prephub_leads")
    .select("id,lead_id,email,phone,created_at,updated_at,current_readiness_score,assessment").eq("lead_id", leadId).maybeSingle();
  if (error) throw error;
  const saved = lead ? Math.max(Date.parse(lead.created_at) || 0, Date.parse(lead.updated_at) || 0) : 0;
  if (!lead || String(lead.email || "").trim().toLowerCase() !== email || Date.now() - saved > 3600000)
    throw new Problem(403, "We couldn't find your details. Use the booking link in your email.");
  // Someone with a login keeps their saved plan, but this visit goes by the answers they just gave.
  const now = lead.assessment?.latest_booking, given = Date.parse(now?.final_submitted_at);
  if (Date.now() - given < 3600000 && Number.isFinite(Number(now.readiness_score))) lead.current_readiness_score = Math.min(Number(lead.current_readiness_score) || 0, Number(now.readiness_score));
  return lead;
}

// A brand new lead goes straight into their application. An email that's been used before gets a code first,
// because typing an email doesn't prove it's theirs and the file can hold a Social Security number.
async function applicationLink(lead: Record<string, any>) {
  const { data: fresh, error } = await db.rpc("home_new_lead", { p_lead: lead.id });
  if (error) throw error;
  if (!fresh) return null;
  const email = String(lead.email).trim().toLowerCase();
  // Dated a minute back: this isn't an email, so it must not hold up a code they ask for right after.
  const start = await db.from("prephub_application_starts").insert({ email, details: null, created_at: new Date(Date.now() - 61000).toISOString() }).select("id").single();
  if (start.error) throw start.error;
  const { data, error: linkError } = await db.auth.admin.generateLink({ type: "magiclink", email });
  if (linkError || !data.properties?.hashed_token) throw linkError || Error("No application link");
  return `${site}/application/#${new URLSearchParams({ application_token: data.properties.hashed_token, request: start.data.id })}`;
}

Deno.serve(async (request) => {
  const origin = request.headers.get("origin") || "";
  const headers: Record<string, string> = { "Content-Type": "application/json", "Cache-Control": "no-store", Vary: "Origin",
    "Access-Control-Allow-Origin": [site, "https://dpahelpcenter.com", "https://dpahelpcenter.onrender.com", "https://fthomebuyers.com", "https://www.fthomebuyers.com"].includes(origin) ? origin : site,
    "Access-Control-Allow-Headers": "content-type,apikey,authorization", "Access-Control-Allow-Methods": "POST,OPTIONS" };
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (request.method !== "POST") return reply({ error: "Use POST." }, 405);
  try {
    const raw = await request.text();
    if (raw.length > 3000) throw new Problem(413, "Request is too large.");
    const body = JSON.parse(raw);

    // /book links in emails and texts: a 100% ready lead is sent on to Doug's calendar.
    if (body.action === "doug_link") {
      const token = String(body.t || "").toLowerCase(), id = token.split(".")[0];
      if (!/^[0-9a-f-]{36}\.[0-9a-f]{16}$/.test(token) || await bookingLink(id) !== `${site}/book/?t=${token}`) throw new Problem(403, "This booking link is not valid.");
      return reply({ url: `${site}/booking/#${(await doug(id, "list")).token}` });
    }

    if (!["slots", "book", "application"].includes(body.action)) throw new Problem(400, "Unknown action.");
    const lead = await visitor(body), score = Number(lead.current_readiness_score) || 0, ready = score >= 100;
    if (body.action === "application") return reply({ application: await applicationLink(lead) });
    const slot = Number.isFinite(Date.parse(body.slot)) ? new Date(body.slot).toISOString() : null;
    if (body.action === "book" && !slot) throw new Problem(400, "Pick a time.");

    if (!ready) {
      if (body.action === "slots") return reply({ ready, score, minutes: 15, slots: (await bobby({ action: "pub_slots" })).slots });
      const booked = await bobby({ action: "ig_book", lead_id: lead.lead_id, email: lead.email, slot,
        sms: lead.assessment?.sms_consent?.opted_in === true });
      // Last step after booking: PREPHUB, opened in one tap for a new lead. Everyone else signs in with their email.
      const { data: entry, error: entryError } = await db.rpc("home_prephub_link", { p_lead: lead.id });
      if (entryError) console.error("home-booking prephub link", entryError.code);
      return reply({ ready, booked: booked.starts_at, already: booked.already === true,
        prephub: entry ? `${site}/prephub/open.html#${encodeURIComponent(entry)}` : `${site}/prephub/` });
    }

    const calendar = await doug(lead.id, body.action === "book" ? "book" : "list", slot);
    if (calendar.slots) return reply({ ready, score, minutes: 30, slots: calendar.slots });
    // Their own application, opened in one tap for a new lead. Everyone else confirms by email on the application page.
    const { data: entry, error: entryError } = await db.rpc("home_application_link", { p_lead: lead.id });
    if (entryError) console.error("home-booking application link", entryError.code);
    return reply({ ready, booked: calendar.booking.slot, completed: calendar.booking.completed, already: new Date(calendar.booking.slot).toISOString() !== slot,
      application: entry ? `${site}/application/#entry=${encodeURIComponent(entry)}` : `${site}/application/` });
  } catch (error) {
    if (error instanceof Problem) return reply({ error: error.message }, error.status);
    console.error("home-booking", error instanceof Error ? error.message : error);
    return reply({ error: "Booking is temporarily unavailable. Please try again." }, 500);
  }
});
