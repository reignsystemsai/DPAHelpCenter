// "Yes, Daisy can call me": the page behind the permission email, and the email itself. Who gets one is decided in the database. Her call script lives in welcome-call/prep, beside the line that runs it.
import { createClient } from "npm:@supabase/supabase-js@2.112.3";
import { askEmail } from "./words.mjs";
import { dpaEmailPublisher, dpaUnsubscribeHeaders } from "../_shared/dpa-email-publisher.ts";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false, autoRefreshToken: false } });
const rpc = async (name: string, args: Record<string, unknown> = {}) => { const { data, error } = await db.rpc(name, args); if (error) throw error; return data as any; };
const same = (a: string, b: string) => { if (!a || !b) return false; let d = a.length ^ b.length; for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0); return d === 0; };
const SITE = "https://www.dpahelpcenter.com";
Deno.serve(async (req) => {
  const origin = req.headers.get("origin") || "", headers = { "Content-Type": "application/json", "Cache-Control": "no-store", Vary: "Origin", "Access-Control-Allow-Origin": origin === "https://dpahelpcenter.com" ? origin : SITE, "Access-Control-Allow-Headers": "content-type", "Access-Control-Allow-Methods": "POST,OPTIONS" };
  const reply = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "POST") return reply({ error: "POST only." }, 405);
  try {
    const b = await req.json().catch(() => ({}));
    // Opening the link never counts as a yes. Only the tap on the page does.
    if (b.action === "ask" || b.action === "yes") {
      if (!/^[0-9a-f]{32}$/.test(String(b.t || ""))) return reply({ error: "This link is not complete." }, 404);
      const k = await rpc("prep_ask", { p_token: b.t, p_yes: b.action === "yes" }); return k ? reply(k) : reply({ error: "This link is no longer open." }, 404);
    }
    if (!same(req.headers.get("x-worker-secret") || "", String(await rpc("prephub_autopilot_secret") || ""))) return reply({ error: "No." }, 401);
    if (b.action !== "send_asks") return reply({ error: "Unknown action." }, 400);
    let sent = 0; const people = await rpc("prep_asks_claim");
    for (const p of people) {
      const publisher = await dpaEmailPublisher(db, p.email), m = askEmail({ ...publisher, firstName: p.first, at: p.at, url: `${SITE}/ok/#${p.token}` } as any);
      const r = await fetch("https://api.resend.com/emails", { method: "POST", signal: AbortSignal.timeout(9000), headers: { "Content-Type": "application/json", Authorization: "Bearer " + Deno.env.get("RESEND_API_KEY"), "Idempotency-Key": "prep-ask-" + p.token },
        body: JSON.stringify({ from: "DPA Help Center <ready@mail.dpahelpcenter.com>", to: [p.email], reply_to: "info@dpahelpcenter.com", subject: m.subject, html: m.html, text: m.text, headers: dpaUnsubscribeHeaders(publisher.unsubscribeUrl), tags: [{ name: "email_type", value: "dpa_daisy_ok" }] }) });
      const j = await r.json().catch(() => ({})), ok = r.ok && !!j.id; if (ok) sent++;
      await db.from("lead_communications").insert({ lead_id: p.lead, channel: "email", direction: "outbound", provider: "resend", template_key: "daisy_call_permission", subject: m.subject, summary: "Asked if Daisy can make their call", status: ok ? "sent" : "failed", provider_message_id: j.id || null, metadata: {}, occurred_at: new Date().toISOString() });
    }
    return reply({ asked: people.length, sent });
  } catch (e) { console.error("prep-call", (e as Error)?.message || e); return reply({ error: "Something went wrong. Please try again." }, 500); }
});
