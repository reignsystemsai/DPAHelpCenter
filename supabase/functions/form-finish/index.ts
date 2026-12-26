// People who tapped YES, I WANT HELP and left before their results: the text, the emails, Daisy's call, and the button that brings them back.
// Who is due, and whether they gave permission, is decided in the database (20261226140000_form_started.sql).
import { spaceText } from "../../../manager/text-spacing.mjs";
import { createClient } from "npm:@supabase/supabase-js@2.112.3";
import { dpaEmailPublisher, dpaUnsubscribeHeaders } from "../_shared/dpa-email-publisher.ts";
import { email, first, text } from "./words.mjs";
import { finishBrief, finishClosings, finishTools } from "./daisy.mjs";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false, autoRefreshToken: false } });
const ORIGINS = ["https://www.dpahelpcenter.com", "https://dpahelpcenter.com", "https://dpahelpcenter.onrender.com"];
const VOICE = "https://helux-ai-workforce.onrender.com/api/v1/form-finish";
const same = (a: string, b: string) => { if (!a || !b) return false; let d = a.length ^ b.length; for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0); return d === 0; };
class Problem extends Error { constructor(public status: number, message: string) { super(message); } }
const rpc = async (name: string, args: Record<string, unknown> = {}) => { const { data, error } = await db.rpc(name, args); if (error) throw error; return data as any; };

async function sendText(p: any) {
  if (await rpc("ws_sms_stopped", { p_phone: p.phone })) throw Error("They replied STOP");
  const cfg = await rpc("prephub_sms_config"), sid = String(cfg?.account || Deno.env.get("TWILIO_ACCOUNT_SID") || "").trim(), tk = (Deno.env.get("TWILIO_AUTH_TOKEN") || "").trim();
  const svc = String(Deno.env.get("TWILIO_MESSAGING_SERVICE_SID") || cfg?.service || "").trim();
  if (!sid || !tk) throw Error("Texting is not set up");
  const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, { method: "POST", signal: AbortSignal.timeout(12000),
    headers: { Authorization: "Basic " + btoa(`${sid}:${tk}`), "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ To: "+1" + p.phone, From: "+16892681400", ...(svc ? { MessagingServiceSid: svc } : {}), Body: spaceText(text(p)) }) });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw Error("Text refused " + (j.code || r.status));
  return j.sid as string;
}
async function sendEmail(p: any) {
  const publisher = await dpaEmailPublisher(db, p.email), m = email(p, publisher);
  const r = await fetch("https://api.resend.com/emails", { method: "POST", signal: AbortSignal.timeout(12000), headers: { Authorization: `Bearer ${Deno.env.get("RESEND_API_KEY")}`, "Content-Type": "application/json", "Idempotency-Key": "form-finish-" + p.id },
    body: JSON.stringify({ from: '"Doug Thompson, DPA Help Center" <ready@mail.dpahelpcenter.com>', reply_to: "info@dpahelpcenter.com", to: [p.email], ...m, headers: dpaUnsubscribeHeaders(publisher.unsubscribeUrl) }) });
  const j = await r.json().catch(() => ({})); if (!r.ok || !j.id) throw Error("Email refused " + r.status);
  return j.id as string;
}
async function call(p: any) {
  await rpc("form_finish_result", { p_id: p.id, p_status: "dialing" });
  const r = await fetch(VOICE + "/calls", { method: "POST", signal: AbortSignal.timeout(25000), headers: { "Content-Type": "application/json", "x-helux-key": Deno.env.get("HELUX_API_KEY") || "" }, body: JSON.stringify({ call_id: p.id }) });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw Error(String(j.error || "Phone server " + r.status));
}
async function send(list: any[]) {
  let sent = 0;
  for (const p of list) try {
    if (p.kind === "call") await call(p);
    else await rpc("form_finish_result", { p_id: p.id, p_status: "sent", p_provider: await (p.kind === "text" ? sendText(p) : sendEmail(p)) });
    sent++;
  } catch (e) { console.error("form-finish", p.kind, (e as Error).message); await rpc("form_finish_result", { p_id: p.id, p_status: "failed", p_detail: (e as Error).message }); }
  return { due: list.length, sent };
}
async function voice(b: any) {
  const id = String(b.call_id || ""), act = (action: string, p: unknown = {}) => rpc("form_finish_call", { p_id: id, p_action: action, p });
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new Problem(400, "No call.");
  if (b.action === "voice_context") {
    const c = await act("context"); if (!c?.ok) throw new Problem(403, "locked");
    return { phone: "+1" + c.phone, name: first(c.first), kind: "form_finish", mode: c.loop ? "loop" : "phone", instructions: finishBrief({ name: c.first }), tools: finishTools, closings: finishClosings({ name: c.first }), buyer: c.scene || "" };
  }
  if (b.action === "voice_tool") {
    if (b.name === "send_link") {
      const c = await act("context"); const now = "If anything they asked is still unanswered, answer it now. Then say it's on its way and ask: Anything else?"; if (c?.loop) return { sent: true, now };
      if (!c?.ok) return { sent: false };
      await sendText(c); await act("save", { link_sent: true }); return { sent: true, now };
    }
    if (b.name === "save_note") { await act("note", { note: b.args?.note }); return { saved: true }; }
    if (b.name === "stop_calls") { await act("stop"); return { stopped: true }; }
    if (b.name === "end_call") { await act("save", { outcome: b.args?.outcome }); return { ended: true }; }
    return { error: "Unknown tool" };
  }
  if (b.action === "voice_end") return await act("end", { no_answer: b.no_answer === true, status: b.status, sid: b.sid, transcript: b.transcript || [] });
  throw new Problem(400, "Unknown action.");
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin") || "", headers = { "Content-Type": "application/json", "Cache-Control": "no-store", Vary: "Origin", ...(ORIGINS.includes(origin) ? { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "content-type,apikey,authorization", "Access-Control-Allow-Methods": "POST" } : {}) };
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  try {
    if (req.method !== "POST") throw new Problem(405, "POST only.");
    const b = await req.json().catch(() => ({}));
    let out: unknown;
    if (b.action === "resume") { if (!/^[\w-]{16}$/.test(String(b.token || ""))) throw new Problem(404, "Not found."); out = { form: await rpc("form_finish_resume", { p_token: b.token }) }; }
    else if (String(b.action).startsWith("voice_")) { if (!same(req.headers.get("x-helux-key") || "", Deno.env.get("HELUX_API_KEY") || "")) throw new Problem(401, "No."); out = await voice(b); }
    else {
      if (!same(req.headers.get("x-worker-secret") || "", String(await rpc("prephub_autopilot_secret") || ""))) throw new Problem(401, "No.");
      if (b.action === "work") out = await send(await rpc("form_finish_claim"));
      else if (b.action === "test") { // to our own test form only; "scene" makes it a practice call where no phone rings
        const list = await rpc("form_finish_claim", { p_test: String(b.form_key), p_kind: String(b.kind) });
        if (b.scene) await rpc("form_finish_call", { p_id: list[0].id, p_action: "save", p: { mode: "loop", scene: String(b.scene).slice(0, 600) } });
        out = { ...await send(list), id: list[0]?.id };
      } else throw new Problem(400, "Unknown action.");
    }
    return new Response(JSON.stringify(out), { headers });
  } catch (e) {
    if (!(e instanceof Problem)) console.error("form-finish", (e as Error)?.message || e);
    return new Response(JSON.stringify({ error: e instanceof Problem ? e.message : "Something went wrong." }), { status: e instanceof Problem ? e.status : 500, headers });
  }
});
