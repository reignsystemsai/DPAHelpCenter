// @ts-nocheck
// Daisy calls the people working on one buyer's purchase. Inspection and insurance have one script, title and the lender have another. Shared with no other call.
import { createClient } from "npm:@supabase/supabase-js@2.112.3";
import { brief, closings, tools } from "./daisy.ts";
import * as DEAL from "./deal.ts";
const env = (k: string) => (Deno.env.get(k) || "").trim();
const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
const VOICE = "https://helux-ai-workforce.onrender.com/api/v1/ft-call";
const take = ({ data, error }: any) => { if (error) throw Error(error.message); return data; };
const same = (a: string, b: string) => { if (!a || !b || a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };
const get = async (id: string) => (/^[0-9a-f-]{36}$/.test(id) ? take(await db.from("ft_calls").select("*,ft_agents(company,phone,listed,active)").eq("id", id).maybeSingle()) : null);
// A realtor under another broker: Daisy says that broker's name, never ours.
const named = (t: string, brand?: string) => (brand ? t.replaceAll("info at F T homebuyers dot com, or ", "").replaceAll("Then give our email and number.", "Then give our number.").replaceAll("First-Time Homebuyers", String(brand).slice(0, 80)) : t);
const add = async (id: string, p: any) => take(await db.rpc("ft_call_merge", { p_id: id, p }));
const s = (x: unknown, n = 200) => String(x || "").trim().slice(0, n);
async function dial(id: string) {
  try { const r = await fetch(VOICE + "/calls", { method: "POST", signal: AbortSignal.timeout(25000), headers: { "Content-Type": "application/json", "x-helux-key": env("HELUX_API_KEY") }, body: JSON.stringify({ call_id: id }) }); if (r.ok) return true; console.error("ft-call", r.status, (await r.text()).slice(0, 200)); } catch (e) { console.error("ft-call", (e as Error).message); }
  take(await db.from("ft_calls").update({ status: "failed", ended_at: new Date().toISOString() }).eq("id", id)); return false;
}
async function voice(b: any) {
  const c = await get(s(b.call_id)); const deal = ["title", "lender"].includes(c?.kind), own = !!c?.ask?.phone, at = own ? c.ask : deal ? null : c?.ft_agents; // own: a company the realtor typed in for this client if (!at?.phone) return [404, { error: "No call." }];
  const p = { company: at.company, kind: c.kind, buyer: c.buyer, ...c.ask };
  if (b.action === "voice_context") return c.status !== "dialing" || (!c.practice && !own && !(at.listed && at.active)) ? [403, { error: "locked" }] : [200, { phone: "+1" + at.phone, name: at.company, kind: "company", mode: c.practice ? "loop" : "phone", patient: 5, instructions: named(deal ? DEAL.brief(p) : brief(p), c.ask?.brand), tools: deal ? DEAL.tools() : tools(c.kind), closings: closings(), buyer: c.practice || "" }];
  if (b.action === "voice_tool") {
    const a = b.args || {};
    if (b.name === "save_booking") { await add(c.id, { when: s(a.when), price: s(a.price), contact: s(a.contact), confirmation: s(a.confirmation) }); return [200, { saved: true, next: "Read the day, time and price back once, then finish the call." }]; }
    if (b.name === "save_quote") { await add(c.id, { price: s(a.price), contact: s(a.contact), need: s(a.need, 400) }); return [200, { saved: true, next: "Thank them and finish the call." }]; }
    if (b.name === "save_answer") { const safe = (x: string) => x.replace(/\d{8,}/g, "(number left out)"); await add(c.id, { answer: safe(s(a.answer, 500)), need: safe(s(a.need, 400)), contact: s(a.contact) }); return [200, { saved: true, next: "Thank them and finish the call." }]; }
    if (b.name === "save_note") { await add(c.id, { notes: [...(c.result.notes || []), s(a.note, 400)].slice(0, 10) }); return [200, { saved: true }]; }
    if (b.name === "end_call") { await add(c.id, { outcome: s(a.outcome, 30) }); return [200, { ended: true }]; }
    return [200, { error: "Unknown tool" }];
  }
  if (b.action === "voice_end") {
    if (c.client_id && !c.practice) { const r = c.result || {}, line = [r.answer, r.when && `Booked for ${r.when}.`, r.price && `Price: ${r.price}.`, r.need && `They still need: ${r.need}`, ...(r.notes || [])].filter(Boolean).join(" "), talk = `I called ${at.company}. ${line || (b.no_answer === true || r.outcome === "voicemail" ? "No one picked up, so I left word when I could." : "They didn't have an answer yet.")}`; await db.from("ft_notes").insert({ client_id: c.client_id, area: c.kind, who: "daisy", body: talk.replace(/\d{8,}/g, "(number left out)").slice(0, 1200) }); } take(await db.from("ft_calls").update({ status: b.no_answer === true ? "no_answer" : b.status === "failed" ? "failed" : "done", sid: b.sid || null, transcript: b.transcript || [], ended_at: new Date().toISOString() }).eq("id", c.id)); return [200, { ok: true }]; }
  return [400, { error: "Unknown action." }];
}
Deno.serve(async (req) => {
  const send = (st: number, x: unknown) => new Response(JSON.stringify(x), { status: st, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
  try {
    if (req.method !== "POST") return send(405, { error: "POST only." }); const b = await req.json().catch(() => ({}));
    if (String(b.action).startsWith("voice_")) { if (!same(req.headers.get("x-helux-key") || "", env("HELUX_API_KEY"))) return send(401, { error: "No." }); const [st, x] = await voice(b) as any; return send(st, x); }
    if (!same(req.headers.get("x-worker-secret") || "", String(take(await db.rpc("prephub_autopilot_secret")) || ""))) return send(401, { error: "No." });
    if (b.action === "dial") { const c = await get(s(b.id)); return c?.status === "dialing" ? send(200, { ok: await dial(c.id) }) : send(404, { error: "No call." }); }
    return send(400, { error: "Unknown action." });
  } catch (e) { console.error("ft-call", (e as Error)?.message || e); return send(500, { error: "Something went wrong." }); }
});
