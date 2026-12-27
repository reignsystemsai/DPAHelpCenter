// Daisy's calls before PREPHUB Live. Who she may call, and when, is decided in the database (20261226170000_event_track.sql).
import { createClient } from "npm:@supabase/supabase-js@2.112.3";
import { eventBrief, eventClosings, eventOpening, eventTools } from "./daisy.mjs";
import { TOPICS } from "../../../manager/event-track.mjs";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false, autoRefreshToken: false } });
const VOICE = "https://helux-ai-workforce.onrender.com/api/v1/event-call";
const same = (a: string, b: string) => { if (!a || !b) return false; let d = a.length ^ b.length; for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0); return d === 0; };
class Problem extends Error { constructor(public status: number, message: string) { super(message); } }
const rpc = async (name: string, args: Record<string, unknown> = {}) => { const { data, error } = await db.rpc(name, args); if (error) throw error; return data as any; };
const act = (id: string, action: string, p: unknown = {}) => rpc("event_call", { p_id: id, p_action: action, p });

async function dial(id: string) {
  try {
    const r = await fetch(VOICE + "/calls", { method: "POST", signal: AbortSignal.timeout(25000), headers: { "Content-Type": "application/json", "x-helux-key": Deno.env.get("HELUX_API_KEY") || "" }, body: JSON.stringify({ call_id: id }) });
    if (r.ok) return true;
    console.error("event-call", r.status, (await r.text()).slice(0, 200));
  } catch (e) { console.error("event-call", (e as Error).message); }
  await act(id, "end", { status: "failed" }); return false;
}
// "Tuesday night", or "tonight" and "tomorrow night" when it is that close.
function when(event: string, today: string) {
  const n = Math.round((Date.parse(event) - Date.parse(today)) / 864e5);
  return n <= 0 ? "tonight" : n === 1 ? "tomorrow night" : n < 7 ? "Tuesday night" : "on " + new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", timeZone: "UTC" }).format(new Date(event + "T12:00Z"));
}
async function voice(b: any) {
  const id = String(b.call_id || ""); if (!/^[0-9a-f-]{36}$/.test(id)) throw new Problem(400, "No call.");
  if (b.action === "voice_context") {
    const c = await act(id, "context"); if (!c?.ok) throw new Problem(403, "locked");
    const p = { name: c.first, side: c.side, when: when(c.event, c.today), topic: (TOPICS as any)[c.event] || "the next steps toward a home" };
    return { phone: "+1" + c.phone, name: String(c.first).trim().split(/\s+/)[0], kind: "event", opening: eventOpening(p), mode: c.loop ? "loop" : "phone", instructions: eventBrief(p), tools: eventTools(c.side), closings: eventClosings(p), buyer: c.scene || "" };
  }
  if (b.action === "voice_tool") {
    if (b.name === "save_spot") return await act(id, "spot").catch(() => ({ saved: false }));
    if (b.name === "save_note") { await act(id, "note", { note: b.args?.note }); return { saved: true, next: "Out loud now: say back in one short sentence what you will tell Doug. If that came from a question, ask \"Anything else for Doug?\" and wait. If not, say the goodbye, and only then hang up." }; }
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
      if (b.action === "work") { const ids = await rpc("event_calls_claim") as string[]; let n = 0; for (const id of ids) if (await dial(id)) n++; out = { dialed: n }; }
      else if (b.action === "practice") { const id = await rpc("event_call_practice", { p_side: b.side === "in" ? "in" : "out", p_scene: String(b.scene || "") }); out = { id, ok: await dial(id) }; }
      else throw new Problem(400, "Unknown action.");
    }
    return new Response(JSON.stringify(out), { headers });
  } catch (e) {
    if (!(e instanceof Problem)) console.error("event-call", (e as Error)?.message || e);
    return new Response(JSON.stringify({ error: e instanceof Problem ? e.message : "Something went wrong." }), { status: e instanceof Problem ? e.status : 500, headers });
  }
});
