// "Help me file my taxes": the text that tells the client we got it, and the text that hands them to the tax professional.
// Who is due, and whether they gave permission, is decided in the database (20261226235000_tax_help.sql).
import { createClient } from "npm:@supabase/supabase-js@2.112.3";
import { helpText, partnerText } from "../../../manager/tax-help-words.mjs";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false, autoRefreshToken: false } });
const rpc = async (name: string, args: Record<string, unknown> = {}) => { const { data, error } = await db.rpc(name, args); if (error) throw Error(name + ":" + error.code); return data as any; };
const same = (a: string, b: string) => { if (!a || !b) return false; let d = a.length ^ b.length; for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0); return d === 0; };

async function text(to: string, body: string) {
  const cfg = await rpc("prephub_sms_config"), sid = String(cfg?.account || Deno.env.get("TWILIO_ACCOUNT_SID") || "").trim(), tk = (Deno.env.get("TWILIO_AUTH_TOKEN") || "").trim();
  const svc = String(Deno.env.get("TWILIO_MESSAGING_SERVICE_SID") || cfg?.service || "").trim();
  if (!sid || !tk) return { status: "failed", detail: "Texting is not set up" };
  try {
    const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, { method: "POST", signal: AbortSignal.timeout(12000),
      headers: { Authorization: "Basic " + btoa(`${sid}:${tk}`), "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ To: to, From: "+16892681400", ...(svc ? { MessagingServiceSid: svc } : {}), Body: body }) });
    const j = await r.json().catch(() => ({}));
    return r.ok && j.sid ? { status: "sent", sid: j.sid as string, detail: body } : { status: r.status >= 500 ? "uncertain" : "failed", detail: "Text refused " + (j.code || r.status) };
  } catch { return { status: "uncertain", detail: "The phone company did not answer" }; }
}

Deno.serve(async (req) => {
  try {
    if (req.method !== "POST" || !same(req.headers.get("x-worker-secret") || "", String(await rpc("prephub_autopilot_secret")))) return Response.json({ error: "locked" }, { status: 401 });
    const jobs = await rpc("tax_help_claim");
    for (const j of jobs) {
      const out = await text(j.to, j.who === "client" ? helpText(j) : partnerText(j)).catch((e) => ({ status: "failed", detail: (e as Error).message }) as any);
      await rpc("tax_help_result", { p_id: j.id, p_status: out.status, p_sid: out.sid ?? null, p_detail: out.detail ?? null });
    }
    return Response.json({ sent: jobs.length });
  } catch (e) { console.error("tax-help", (e as Error).message); return Response.json({ error: "Tax help texts stopped" }, { status: 500 }); }
});
