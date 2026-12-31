// Daisy's Day 1 call to 100% ready leads. Who she may call, and when, is decided in the database (20261230140000_welcome_call.sql).
import { createClient } from "npm:@supabase/supabase-js@2.112.3";
import { nextStep, RESEND, SPECIALIST_TIME, TRANSFER, welcomeBrief, welcomeClosings, welcomeOpening, welcomeTools } from "./daisy.mjs";
import { trackBrief, trackOpening, trackTools, trackVoicemail } from "../home-track/calls.mjs";
import * as prep from "./prep/script.mjs";
import { prepTools } from "./prep/tools.ts";
import { heardTime } from "./heard-time.mjs";
import { callFile, callTime, callbackText } from "./callback-text.mjs";
import { spaceText } from "../../../manager/text-spacing.mjs";
import { linkEmail } from "./link-email.mjs";
import { renderDpaReadinessEmail } from "../../../manager/dpa-readiness-templates.mjs";
import { application, shortBook } from "../_shared/dpa-journey.ts";
import { dpaEmailPublisher, dpaUnsubscribeHeaders } from "../_shared/dpa-email-publisher.ts";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false, autoRefreshToken: false } });
const VOICE = "https://helux-ai-workforce.onrender.com/api/v1/welcome-call";
const same = (a: string, b: string) => { if (!a || !b) return false; let d = a.length ^ b.length; for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0); return d === 0; };
class Problem extends Error { constructor(public status: number, message: string) { super(message); } }
const rpc = async (name: string, args: Record<string, unknown> = {}) => { const { data, error } = await db.rpc(name, args); if (error) throw error; return data as any; };
const act = (id: string, action: string, p: unknown = {}) => rpc("welcome_call", { p_id: id, p_action: action, p });
const uuid = (v: unknown) => /^[0-9a-f-]{36}$/.test(String(v || ""));

async function dial(id: string) {
  try {
    const r = await fetch(VOICE + "/calls", { method: "POST", signal: AbortSignal.timeout(25000), headers: { "Content-Type": "application/json", "x-helux-key": Deno.env.get("HELUX_API_KEY") || "" }, body: JSON.stringify({ call_id: id }) });
    if (r.ok) return true;
    console.error("welcome-call", r.status, (await r.text()).slice(0, 200));
  } catch (e) { console.error("welcome-call", (e as Error).message); }
  await act(id, "end", { status: "failed" }); return false;
}
// The link goes out while they are on the phone. She only says it was sent when the email service says so.
async function sendLink(id: string) {
  const c = await act(id, "email"); // null when there is no address, or they turned emails off
  if (!c?.email) return { sent: false, reason: "No email on file, or emails are turned off." };
  if (c.practice) return { sent: true };
  const lead = c.lead_id || await rpc("welcome_call_test_lead", { p_email: c.email }), url = lead ? await application(db, lead) : "https://www.dpahelpcenter.com/application/", publisher = await dpaEmailPublisher(db, c.email), m = linkEmail({ ...publisher, firstName: c.first, url });
  const r = await fetch("https://api.resend.com/emails", { method: "POST", signal: AbortSignal.timeout(9000), headers: { "Content-Type": "application/json", Authorization: "Bearer " + Deno.env.get("RESEND_API_KEY"), "Idempotency-Key": `welcome-call-${id}-${c.n}` },
    body: JSON.stringify({ from: "DPA Help Center <ready@mail.dpahelpcenter.com>", to: [c.email], reply_to: "info@dpahelpcenter.com", subject: m.subject, html: m.html, text: m.text, headers: dpaUnsubscribeHeaders(publisher.unsubscribeUrl), tags: [{ name: "email_type", value: "dpa_welcome_call_link" }] }) });
  const j = await r.json().catch(() => ({})), sent = r.ok && !!j.id;
  await act(id, "emailed", { sent, provider: j.id || null, subject: m.subject }).catch((e) => console.error("welcome-call log", e.message));
  return sent ? { sent: true } : { sent: false, reason: "The email did not go through." };
}
// Where their application is this minute. The page is only its name.
const where = async (id: string) => (await rpc("welcome_call_status", { p_id: id }).catch((e) => { console.error("welcome-call status", (e as Error).message); return null; })) || { state: "new" };
const track = async (id: string) => await rpc("home_call", { p_id: id }).catch((e) => { console.error("welcome-call track", (e as Error).message); return null; });
// Credit, income and tax calls to people under 100% have their own script, tools and rules (supabase/functions/prep-call).
const prepFile = async (id: string) => await rpc("prep_call", { p_id: id });
async function sendText(phone: string, words: string) {
  const body = spaceText(words);
  try {
    const cfg = await rpc("prephub_sms_config"), sid = String(cfg?.account || Deno.env.get("TWILIO_ACCOUNT_SID") || "").trim(), key = (Deno.env.get("TWILIO_AUTH_TOKEN") || "").trim(), svc = String(Deno.env.get("TWILIO_MESSAGING_SERVICE_SID") || cfg?.service || "").trim();
    const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, { method: "POST", signal: AbortSignal.timeout(12000), headers: { Authorization: "Basic " + btoa(`${sid}:${key}`), "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ To: "+1" + phone, From: "+16892681400", ...(svc ? { MessagingServiceSid: svc } : {}), Body: body }) });
    const o = await r.json().catch(() => ({})); if (r.ok && o.sid) return { status: "sent", sid: o.sid as string, body };
    console.error("welcome-call text", o.code || r.status);
  } catch (e) { console.error("welcome-call text", (e as Error).message); }
  return { status: "failed", sid: null, body };
}
async function textBooking(id: string) {
  const c = await rpc("welcome_text_to", { p_id: id }); if (!c?.phone || !c.lead) return { sent: false };
  const o = await sendText(c.phone, `DPA Help Center: Hi ${String(c.first || "there").trim().split(/\s+/)[0]}, congratulations on finishing your application! Pick a time to go over your numbers with a DPA specialist: ${await shortBook(db, c.lead, "FL")} Reply STOP to opt out.`);
  await db.from("lead_communications").insert({ lead_id: c.lead, channel: "sms", direction: "outbound", provider: "twilio", template_key: "daisy_booking_link", subject: "Link to pick a call time", summary: o.body.slice(0, 500), status: o.status, provider_message_id: o.sid, metadata: {}, occurred_at: new Date().toISOString() });
  return { sent: o.status === "sent" };
}
// One text per call back time, sent when the call ends, so a time they changed on the call only goes out once and right.
async function confirmCallback(id: string) {
  const j = await rpc("welcome_callback_text", { p_id: id, p_claim: true }); if (!j?.phone) return;
  const o = await sendText(j.phone, callbackText({ name: j.first, at: j.at }));
  await rpc("welcome_callback_texted", { p_id: id, p_status: o.status, p_sid: o.sid, p_body: o.body });
}
// The real welcome email, sent only to the owner from his own 100% ready test record, so every button can be tried.
async function ownerWelcome() {
  const email = "drtglobal@gmail.com", lead = await rpc("welcome_call_test_lead", { p_email: email }); if (!lead) throw new Problem(404, "No test record.");
  const { data: person, error } = await db.from("prephub_leads").select("first_name").eq("id", lead).single(); if (error) throw error;
  const publisher = await dpaEmailPublisher(db, email), m = renderDpaReadinessEmail("ready", { ...publisher, firstName: person.first_name, state: "FL", applicationUrl: await application(db, lead) });
  const r = await fetch("https://api.resend.com/emails", { method: "POST", signal: AbortSignal.timeout(9000), headers: { "Content-Type": "application/json", Authorization: "Bearer " + Deno.env.get("RESEND_API_KEY") },
    body: JSON.stringify({ from: "DPA Help Center <ready@mail.dpahelpcenter.com>", to: [email], reply_to: "info@dpahelpcenter.com", subject: m.subject + " (test " + new Date().toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" }) + ")", html: m.html, text: m.text, headers: dpaUnsubscribeHeaders(publisher.unsubscribeUrl) }) });
  return { sent: r.ok };
}
const prepNames = new Set(["save_answers", "send_page_link", "credit_referral", "tax_help", "move_to_dpa_ready", "book_specialist", "save_follow_up", "save_call_notes"]);
async function voice(b: any) {
  const id = String(b.call_id || ""); if (!uuid(id)) throw new Problem(400, "No call.");
  if (b.action === "voice_context") {
    const c = await act(id, "context"); if (!c?.ok) throw new Problem(403, "locked");
    const plan = await prepFile(id);
    if (plan) return { phone: "+1" + c.phone, name: String(c.first).trim().split(/\s+/)[0], kind: "welcome", opening: prep.opening(plan), mode: c.loop ? "loop" : "phone", instructions: prep.brief(plan, c.now), tools: prep.tools(plan), closings: prep.closings(plan), patient: 1, wait_for_beep: 1, ring: 50, ...(c.transfer_to ? { transfer: { to: c.transfer_to, ...TRANSFER } } : {}), buyer: c.scene || "" };
    const file = await track(id); // after the application is in, she has her own script for each step
    if (file) return { phone: "+1" + c.phone, name: String(c.first).trim().split(/\s+/)[0], kind: "welcome", opening: trackOpening(file), mode: c.loop ? "loop" : "phone", instructions: trackBrief(file, c.now), tools: trackTools(file), closings: { ...welcomeClosings({ name: c.first, kind: c.kind }), voicemail: trackVoicemail(file) }, patient: 1, ...(c.transfer_to ? { transfer: { to: c.transfer_to, ...TRANSFER } } : {}), buyer: c.scene || "" };
    const p = { name: c.first, kind: c.kind, now: c.now, status: await where(id) };
    return { phone: "+1" + c.phone, name: String(c.first).trim().split(/\s+/)[0], kind: "welcome", opening: welcomeOpening(p), mode: c.loop ? "loop" : "phone", instructions: welcomeBrief(p), tools: welcomeTools(), closings: welcomeClosings(p), patient: 1, ...(c.transfer_to ? { transfer: { to: c.transfer_to, ...TRANSFER } } : {}), buyer: c.scene || "" };
  }
  if (b.action === "voice_tool") {
    if (prepNames.has(String(b.name))) return await prepTools({ db, rpc, act, sendText }, id, String(b.name), b.args);
    if (b.name === "starting_now") { await act(id, "save", { said_yes: true }); return { ok: true, wait: true, next: "Out loud now: tell them to open the email and tap Start my application, and that you'll wait." }; }
    if (b.name === "send_link_email") { const r = await sendLink(id).catch((e) => { console.error("welcome-call email", (e as Error).message); return { sent: false, reason: "The email did not go through." }; }); if (!r.sent) await act(id, "note", { note: "The application link could not be emailed during the call. Please send it." }).catch(() => {}); return { ...r, wait: r.sent, ...(r.sent ? { next: `Out loud now: "${RESEND}"` } : {}) }; }
    if (b.name === "save_callback") { const r = await act(id, "callback", { when: heardTime(b.args?.when, b.args?.said) }); return r?.saved ? { ...r, text_confirmation: Boolean((await rpc("welcome_callback_text", { p_id: id, p_claim: false }).catch(() => null))?.phone) } : r; }
    if (b.name === "check_application") { const s = await where(id); return { ...s, next: s.state === "submitted" ? "Say you see it came through, then: " + nextStep(s) : "Tell them what you see, then the next thing to do." }; }
    if (b.name === "text_booking_link") { const r = await textBooking(id).catch((e) => { console.error("welcome-call booking text", (e as Error).message); return { sent: false }; }); return r.sent ? r : { ...r, next: "Out loud now: " + SPECIALIST_TIME }; }
    if (b.name === "save_hold") return await rpc("home_hold_call", { p_id: id, p_reason: String(b.args?.reason || ""), p_until: String(b.args?.until || "") });
    if (b.name === "save_realtor_time") return { sent: await rpc("home_realtor_time", { p_id: id, p_words: b.args?.when }) === true };
    if (b.name === "save_note") { await act(id, "note", { note: b.args?.note }); return { saved: true }; }
    // Reached only when there is no number to connect them to, like a test call to that same phone.
    if (b.name === "transfer_to_person") { await act(id, "note", { note: "They asked to speak with a person." }); return { connected: false, next: "Say: \"I'll have someone from our team call you.\" Then go to the goodbye." }; }
    if (b.name === "transfer_result") { await act(id, "transfer", { answered: b.args?.answered === true, status: b.args?.status }); return { ok: true }; }
    if (b.name === "not_interested") { await act(id, "quit"); return { stopped: true }; }
    if (b.name === "stop_calls") { await act(id, "stop"); return { stopped: true }; }
    if (b.name === "end_call") { await act(id, "save", { outcome: b.args?.outcome }); return { ended: true }; }
    return { error: "Unknown tool" };
  }
  if (b.action === "voice_end") { const r = await act(id, "end", { no_answer: b.no_answer === true, status: b.status, sid: b.sid, transcript: b.transcript || [] }); if (await prepFile(id).catch(() => null)) { await prepTools({ db, rpc, act, sendText }, id, "end", {}).catch((e) => console.error("prep-call end", (e as Error).message)); return r; } await confirmCallback(id).catch((e) => console.error("welcome-call text", (e as Error).message)); return r; }
  throw new Problem(400, "Unknown action.");
}
Deno.serve(async (req) => {
  const headers = { "Content-Type": "application/json", "Cache-Control": "no-store" };
  try {
    if (req.method === "GET") { // the calendar file behind the text's link
      const at = callTime(new URL(req.url).searchParams.get("t")); if (!at) throw new Problem(404, "This link is not complete.");
      return new Response(callFile(at), { headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'inline; filename="dpa-help-center-call.ics"', "Cache-Control": "no-store" } });
    }
    if (req.method !== "POST") throw new Problem(405, "POST only.");
    const b = await req.json().catch(() => ({})); let out: unknown;
    if (String(b.action).startsWith("voice_")) { if (!same(req.headers.get("x-helux-key") || "", Deno.env.get("HELUX_API_KEY") || "")) throw new Problem(401, "No."); out = await voice(b); }
    else {
      if (!same(req.headers.get("x-worker-secret") || "", String(await rpc("prephub_autopilot_secret") || ""))) throw new Problem(401, "No.");
      if (b.action === "dial") { let n = 0; for (const id of (Array.isArray(b.ids) ? b.ids : []).filter(uuid).slice(0, 5)) if (await dial(id)) n++; out = { dialed: n }; }
      else if (b.action === "owner_welcome") out = await ownerWelcome();
      else throw new Problem(400, "Unknown action.");
    }
    return new Response(JSON.stringify(out), { headers });
  } catch (e) {
    if (!(e instanceof Problem)) console.error("welcome-call", (e as Error)?.message || e);
    return new Response(JSON.stringify({ error: e instanceof Problem ? e.message : "Something went wrong." }), { status: e instanceof Problem ? e.status : 500, headers });
  }
});
