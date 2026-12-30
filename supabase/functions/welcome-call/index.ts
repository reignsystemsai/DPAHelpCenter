// Daisy's Day 1 call to 100% ready leads. Who she may call, and when, is decided in the database (20261230140000_welcome_call.sql).
import { createClient } from "npm:@supabase/supabase-js@2.112.3";
import { RESEND, TRANSFER, welcomeBrief, welcomeClosings, welcomeOpening, welcomeTools } from "./daisy.mjs";
import { heardTime } from "./heard-time.mjs";
import { linkEmail } from "./link-email.mjs";
import { renderDpaReadinessEmail } from "../../../manager/dpa-readiness-templates.mjs";
import { application } from "../_shared/dpa-journey.ts";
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
// The real welcome email, sent only to the owner from his own 100% ready test record, so every button can be tried.
async function ownerWelcome() {
  const email = "drtglobal@gmail.com", lead = await rpc("welcome_call_test_lead", { p_email: email }); if (!lead) throw new Problem(404, "No test record.");
  const { data: person, error } = await db.from("prephub_leads").select("first_name").eq("id", lead).single(); if (error) throw error;
  const publisher = await dpaEmailPublisher(db, email), m = renderDpaReadinessEmail("ready", { ...publisher, firstName: person.first_name, state: "FL", applicationUrl: await application(db, lead) });
  const r = await fetch("https://api.resend.com/emails", { method: "POST", signal: AbortSignal.timeout(9000), headers: { "Content-Type": "application/json", Authorization: "Bearer " + Deno.env.get("RESEND_API_KEY") },
    body: JSON.stringify({ from: "DPA Help Center <ready@mail.dpahelpcenter.com>", to: [email], reply_to: "info@dpahelpcenter.com", subject: m.subject + " (test " + new Date().toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" }) + ")", html: m.html, text: m.text, headers: dpaUnsubscribeHeaders(publisher.unsubscribeUrl) }) });
  return { sent: r.ok };
}
async function voice(b: any) {
  const id = String(b.call_id || ""); if (!uuid(id)) throw new Problem(400, "No call.");
  if (b.action === "voice_context") {
    const c = await act(id, "context"); if (!c?.ok) throw new Problem(403, "locked");
    const p = { name: c.first, kind: c.kind, now: c.now };
    return { phone: "+1" + c.phone, name: String(c.first).trim().split(/\s+/)[0], kind: "welcome", opening: welcomeOpening(p), mode: c.loop ? "loop" : "phone", instructions: welcomeBrief(p), tools: welcomeTools(), closings: welcomeClosings(p), patient: 1, ...(c.transfer_to ? { transfer: { to: c.transfer_to, ...TRANSFER } } : {}), buyer: c.scene || "" };
  }
  if (b.action === "voice_tool") {
    if (b.name === "starting_now") { await act(id, "save", { said_yes: true }); return { ok: true, wait: true, next: "Out loud now: tell them to open the email and tap Start my application, and that you'll wait." }; }
    if (b.name === "send_link_email") { const r = await sendLink(id).catch((e) => { console.error("welcome-call email", (e as Error).message); return { sent: false, reason: "The email did not go through." }; }); if (!r.sent) await act(id, "note", { note: "The application link could not be emailed during the call. Please send it." }).catch(() => {}); return { ...r, wait: r.sent, ...(r.sent ? { next: `Out loud now: "${RESEND}"` } : {}) }; }
    if (b.name === "save_callback") return await act(id, "callback", { when: heardTime(b.args?.when, b.args?.said) });
    if (b.name === "save_note") { await act(id, "note", { note: b.args?.note }); return { saved: true }; }
    // Reached only when there is no number to connect them to, like a test call to that same phone.
    if (b.name === "transfer_to_person") { await act(id, "note", { note: "They asked to speak with a person." }); return { connected: false, next: "Say: \"I'll have someone from our team call you.\" Then go to the goodbye." }; }
    if (b.name === "transfer_result") { await act(id, "transfer", { answered: b.args?.answered === true, status: b.args?.status }); return { ok: true }; }
    if (b.name === "not_interested") { await act(id, "quit"); return { stopped: true }; }
    if (b.name === "stop_calls") { await act(id, "stop"); return { stopped: true }; }
    if (b.name === "end_call") { await act(id, "save", { outcome: b.args?.outcome }); return { ended: true }; }
    return { error: "Unknown tool" };
  }
  if (b.action === "voice_end") return await act(id, "end", { no_answer: b.no_answer === true, status: b.status, sid: b.sid, transcript: b.transcript || [] });
  throw new Problem(400, "Unknown action.");
}
Deno.serve(async (req) => {
  const headers = { "Content-Type": "application/json", "Cache-Control": "no-store" };
  try {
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
