// The line people call in on. Who is calling, what she may do and what gets saved is decided in the database (20261231000000_inbound_calls.sql).
import { createClient } from "npm:@supabase/supabase-js@2.112.3";
import * as script from "./script.mjs";
import { audit, safeProgram } from "./compliance.mjs";
import { prepTools } from "../welcome-call/prep/tools.ts";
import { linkText, pageEmail, PAGES } from "../prep-call/words.mjs";
import { linkEmail } from "../welcome-call/link-email.mjs";
import { application, shortBook } from "../_shared/dpa-journey.ts";
import { prephubEntry } from "../_shared/prephub-entry.ts";
import { dpaEmailPublisher, dpaUnsubscribeHeaders } from "../_shared/dpa-email-publisher.ts";
import { spaceText } from "../../../manager/text-spacing.mjs";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false, autoRefreshToken: false } });
const VOICE = "https://helux-ai-workforce.onrender.com/api/v1/inbound-call";
const same = (a: string, b: string) => { if (!a || !b) return false; let d = a.length ^ b.length; for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0); return d === 0; };
class Problem extends Error { constructor(public status: number, message: string) { super(message); } }
const rpc = async (name: string, args: Record<string, unknown> = {}) => { const { data, error } = await db.rpc(name, args); if (error) throw error; return data as any; };
const act = (id: string, action: string, p: unknown = {}) => rpc("inbound_act", { p_id: id, p_action: action, p });
const uuid = (v: unknown) => /^[0-9a-f-]{36}$/.test(String(v || ""));
// Her credit, income and tax tools, pointed at this line's own records.
const kit = { db, act, sendText, rpc: (name: string, args: Record<string, unknown> = {}) => rpc(({ prep_tool: "inbound_tool", prep_reach: "inbound_reach" } as any)[name] || name, args) };
const prepNames = new Set(["save_answers", "send_page_link", "credit_referral", "tax_help", "move_to_dpa_ready", "book_specialist", "save_follow_up", "save_call_notes"]);
async function sendText(phone: string, words: string) {
  const body = spaceText(words);
  try {
    const cfg = await rpc("prephub_sms_config"), sid = String(cfg?.account || Deno.env.get("TWILIO_ACCOUNT_SID") || "").trim(), key = (Deno.env.get("TWILIO_AUTH_TOKEN") || "").trim(), svc = String(Deno.env.get("TWILIO_MESSAGING_SERVICE_SID") || cfg?.service || "").trim();
    const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, { method: "POST", signal: AbortSignal.timeout(10000), headers: { Authorization: "Basic " + btoa(`${sid}:${key}`), "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ To: "+1" + phone, From: "+16892681400", ...(svc ? { MessagingServiceSid: svc } : {}), Body: body }) });
    const o = await r.json().catch(() => ({})); if (r.ok && o.sid) return { status: "sent", sid: o.sid as string, body };
    console.error("inbound-call text", o.code || r.status);
  } catch (e) { console.error("inbound-call text", (e as Error).message); }
  return { status: "failed", sid: null, body };
}
const log = (id: string, channel: string, key: string, subject: string, body: string, status: string, provider: string | null) => rpc("inbound_tool", { p_id: id, p_action: "sent", p: { channel, key, subject, body, status, provider } }).catch(() => {});
async function mail(id: string, to: any, key: string, make: (o: any) => { subject: string; html: string; text: string }) {
  const publisher = await dpaEmailPublisher(db, to.email), m = make({ ...publisher, firstName: to.first });
  const r = await fetch("https://api.resend.com/emails", { method: "POST", signal: AbortSignal.timeout(9000), headers: { "Content-Type": "application/json", Authorization: "Bearer " + Deno.env.get("RESEND_API_KEY"), "Idempotency-Key": `inbound-${id}-${key}` },
    body: JSON.stringify({ from: "DPA Help Center <ready@mail.dpahelpcenter.com>", to: [to.email], reply_to: "info@dpahelpcenter.com", subject: m.subject, html: m.html, text: m.text, headers: dpaUnsubscribeHeaders(publisher.unsubscribeUrl), tags: [{ name: "email_type", value: "dpa_inbound_link" }] }) });
  const j = await r.json().catch(() => ({})), sent = r.ok && !!j.id; await log(id, "email", key, m.subject, "Sent while they were on the phone", sent ? "sent" : "failed", j.id || null);
  return sent ? { sent: true, how: "email" } : { sent: false };
}
async function send(id: string, what: string) {
  const to = await rpc("inbound_reach", { p_id: id }); if (!to) return { sent: false };
  if (to.practice) { if (what === "start") await act(id, "save", { started: true }); return { sent: true, how: what === "start" || what === "book" ? "text" : "email" }; }
  if (what === "start" || what === "book") {
    if (!to.phone || what === "book" && !to.lead) return { sent: false };
    const words = what === "start" ? linkText({ name: to.first, page: "start", url: "dpahelpcenter.com" }) : `DPA Help Center: Hi ${String(to.first || "there").trim().split(/\s+/)[0]}, pick a time to go over your numbers with a DPA specialist: ${await shortBook(db, to.lead, "FL")} Reply STOP to opt out.`;
    const o = await sendText(to.phone, words); await log(id, "sms", what, what === "start" ? "Link to start" : "Link to pick a call time", o.body, o.status, o.sid);
    if (o.status === "sent" && what === "start") await act(id, "save", { started: true });
    return o.status === "sent" ? { sent: true, how: "text" } : { sent: false };
  }
  if (!to.email) return { sent: false };
  if (what === "apply") { const url = to.lead ? await application(db, to.lead) : "https://www.dpahelpcenter.com/application/"; return await mail(id, to, "application", (o) => linkEmail({ ...o, url })); }
  const url = to.lead ? await prephubEntry(db, to.lead) : "https://www.dpahelpcenter.com/prephub/"; return await mail(id, to, "signin", (o) => pageEmail({ ...o, page: "signin", url } as any));
}
const tried = (p: Promise<any>) => p.catch((e) => { console.error("inbound-call send", (e as Error).message); return { sent: false }; });
async function voice(b: any) {
  // The phone menu: who to ring for "speak to an agent", and the record of the call. Works even when Daisy can't start.
  if (b.action === "voice_menu") { const id = await rpc("inbound_open", { p_from: String(b.from || ""), p_sid: String(b.sid || "") || null }), x = await rpc("inbound_context", { p_id: id }); return { call_id: id, transfer_to: x?.transfer_to || null }; }
  if (b.action === "voice_context") {
    const id = uuid(b.call_id) ? b.call_id : await rpc("inbound_open", { p_from: String(b.from || ""), p_sid: String(b.sid || "") || null });
    const x = await rpc("inbound_context", { p_id: id }); if (!x?.open) throw new Problem(403, "locked");
    if (script.TOPICS.includes(String(b.topic))) { x.topic = b.topic; await act(id, "save", { menu: b.topic }); }
    if (x.topic === "message") x.transfer_to = null; // we just tried the phones
    return { call_id: id, phone: "+1" + x.phone, name: String(x.first || "there").trim().split(/\s+/)[0], kind: "inbound", opening: script.opening(x), mode: x.scene ? "loop" : "phone", instructions: script.brief(x), tools: script.tools(x), closings: script.closings(), minutes: 15, pause: 800, ...(x.transfer_to ? { transfer: { to: x.transfer_to, ...script.TRANSFER } } : {}), buyer: x.scene || "" };
  }
  const id = String(b.call_id || ""); if (!uuid(id)) throw new Problem(400, "No call.");
  if (b.action === "voice_tool") {
    const a = b.args || {};
    // Her own calls push for a check-in after the notes. People who call us only get one if they ask or agree to a time.
    if (b.name === "save_call_notes") { const r: any = await prepTools(kit as any, id, "save_call_notes", a); return { saved: r?.saved === true }; }
    if (prepNames.has(String(b.name))) return await prepTools(kit as any, id, String(b.name), a);
    if (b.name === "look_up_programs") { const r = await rpc("inbound_programs", { p_place: String(a.place || ""), p_words: String(a.name || "") }); return { ...r, programs: (r?.programs || []).map(safeProgram), next: "Tell them about two at most, one short sentence each, then ask if they want to hear about another." }; }
    if (b.name === "send_sign_in_link") return await tried(send(id, "signin"));
    if (b.name === "send_start_link") return await tried(send(id, "start"));
    if (b.name === "send_application_link") return await tried(send(id, "apply"));
    if (b.name === "send_booking_link") return await tried(send(id, "book"));
    if (b.name === "take_message") { await act(id, a.call_back === false ? "caller" : "message", a.call_back === false ? { reason: a.note } : { note: a.note }); return { saved: true }; }
    if (b.name === "save_caller") { await act(id, "caller", a); return { saved: true }; }
    if (b.name === "transfer_to_person") return { connected: false, next: "Nobody can pick up right now. Say: \"I can have someone call you back. What should I tell them?\" Then call take_message." };
    if (b.name === "transfer_result") { await act(id, "transfer", { answered: a.answered === true, status: a.status }); return { ok: true }; }
    if (b.name === "stop_calls") { await act(id, "stop"); return { stopped: true }; }
    if (b.name === "not_interested") { await act(id, "quit"); return { stopped: true }; }
    if (b.name === "end_call") { await act(id, "save", { outcome: a.outcome }); return { ended: true }; }
    return { error: "Unknown tool" };
  }
  if (b.action === "voice_end") {
    const lines = Array.isArray(b.transcript) ? b.transcript : [], flags = audit(lines); if (flags.length) { console.error("inbound-call compliance", id, flags.map((f) => f.rule).join(",")); }
    await act(id, "save", { compliance: flags });
    // They pressed 4, nobody picked up, and they left no message. The team still needs to know.
    if (b.topic === "message" && !lines.some((l: any) => l?.role === "system" && /^take_message /.test(String(l.text)))) await act(id, "transfer", { answered: false, status: "no message" });
    const r = await act(id, "end", { status: b.status, transcript: b.transcript || [] }); if (!r?.again) await prepTools(kit as any, id, "end", {}).catch((e) => console.error("inbound-call end", (e as Error).message)); return r; }
  throw new Problem(400, "Unknown action.");
}
Deno.serve(async (req) => {
  const headers = { "Content-Type": "application/json", "Cache-Control": "no-store" };
  try {
    if (req.method !== "POST") throw new Problem(405, "POST only.");
    const b = await req.json().catch(() => ({})); let out: unknown;
    if (b.action === "route") out = { new: (await rpc("inbound_route", { p_from: String(b.from || "") })) === true };
    else if (String(b.action).startsWith("voice_")) { if (!same(req.headers.get("x-helux-key") || "", Deno.env.get("HELUX_API_KEY") || "")) throw new Problem(401, "No."); out = await voice(b); }
    else {
      if (!same(req.headers.get("x-worker-secret") || "", String(await rpc("prephub_autopilot_secret") || ""))) throw new Problem(401, "No.");
      if (!["practice", "call_owner"].includes(b.action) || !uuid(b.id)) throw new Problem(400, "Unknown action.");
      const r = await fetch(VOICE + "/calls", { method: "POST", signal: AbortSignal.timeout(25000), headers: { "Content-Type": "application/json", "x-helux-key": Deno.env.get("HELUX_API_KEY") || "" }, body: JSON.stringify({ call_id: b.id }) });
      if (!r.ok) { console.error("inbound-call practice", r.status, (await r.text()).slice(0, 200)); await act(b.id, "end", { status: "failed" }); } out = { ok: r.ok };
    }
    return new Response(JSON.stringify(out), { headers });
  } catch (e) {
    if (!(e instanceof Problem)) console.error("inbound-call", (e as Error)?.message || e);
    return new Response(JSON.stringify({ error: e instanceof Problem ? e.message : "Something went wrong." }), { status: e instanceof Problem ? e.status : 500, headers });
  }
});
