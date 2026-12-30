// The first 3 days after someone reaches 100%. Who gets what, and when, is decided in the database (20261230240000_first_three_days.sql).
import { createClient } from "npm:@supabase/supabase-js@2.112.3";
import { stopAt } from "../../../manager/application-stops.mjs";
import { FIRST_DAYS, firstDaysText, renderDpaReadinessEmail } from "../../../manager/dpa-readiness-templates.mjs";
import { spaceText } from "../../../manager/text-spacing.mjs";
import { application, compact, shortBook } from "../_shared/dpa-journey.ts";
import { dpaEmailPublisher, dpaUnsubscribeHeaders } from "../_shared/dpa-email-publisher.ts";
import { emailActivity } from "../_shared/prephub-email-activity.ts";
import { pick } from "./pick.mjs";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false, autoRefreshToken: false } });
const rpc = async (name: string, args: Record<string, unknown> = {}) => { const { data, error } = await db.rpc(name, args); if (error) throw Error(name + ": " + error.message); return data as any; };
const same = (a: string, b: string) => { if (!a || !b) return false; let d = a.length ^ b.length; for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0); return d === 0; };

async function text(j: any, key: string, stop: any) {
  const words = FIRST_DAYS[key].text, applicationUrl = words.includes("{apply}") ? await compact(db, j.lead, [{ action: "application", url: await application(db, j.lead) }]) : "", bookUrl = words.includes("{book}") ? "https://" + await shortBook(db, j.lead, "FL") : "";
  const body = spaceText(firstDaysText(key, { firstName: j.first, applicationUrl, bookUrl, stop, booked: j.status?.booked }));
  const cfg = await rpc("prephub_sms_config"), sid = String(cfg?.account || Deno.env.get("TWILIO_ACCOUNT_SID") || "").trim(), token = (Deno.env.get("TWILIO_AUTH_TOKEN") || "").trim(), svc = String(Deno.env.get("TWILIO_MESSAGING_SERVICE_SID") || cfg?.service || "").trim();
  const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, { method: "POST", signal: AbortSignal.timeout(12000), headers: { Authorization: "Basic " + btoa(`${sid}:${token}`), "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ To: "+1" + j.phone, From: "+16892681400", ...(svc ? { MessagingServiceSid: svc } : {}), Body: body }) });
  const o = await r.json().catch(() => ({})); if (!r.ok || !o.sid) throw Error("text refused " + (o.code || r.status));
  return { id: o.sid as string, subject: "Text", body };
}
async function email(j: any, key: string, stop: any) {
  const publisher = await dpaEmailPublisher(db, j.email), tracking = await emailActivity(db, j.lead).catch(() => null), url = await application(db, j.lead);
  const m = renderDpaReadinessEmail(key, { ...publisher, firstName: j.first, state: "FL", stop, applicationUrl: tracking ? tracking.link(url) : url });
  const r = await fetch("https://api.resend.com/emails", { method: "POST", signal: AbortSignal.timeout(12000), headers: { "Content-Type": "application/json", Authorization: "Bearer " + Deno.env.get("RESEND_API_KEY"), "Idempotency-Key": "first-days-" + j.id },
    body: JSON.stringify({ from: "DPA Help Center <ready@mail.dpahelpcenter.com>", to: [j.email], reply_to: "info@dpahelpcenter.com", subject: m.subject, html: tracking ? tracking.html(m.html) : m.html, text: m.text, headers: dpaUnsubscribeHeaders(publisher.unsubscribeUrl) }) });
  const o = await r.json().catch(() => ({})); if (!r.ok || !o.id) throw Error("email refused " + r.status);
  if (tracking) await tracking.bind(o.id).catch(() => {});
  return { id: o.id as string, subject: m.subject, body: m.body };
}
Deno.serve(async (req) => {
  try {
    if (req.method !== "POST" || !same(req.headers.get("x-worker-secret") || "", String(await rpc("prephub_autopilot_secret") || ""))) return Response.json({ error: "locked" }, { status: 401 });
    const b = await req.json().catch(() => ({})); let sent = 0;
    for (const id of (Array.isArray(b.ids) ? b.ids : []).filter((v: unknown) => /^[0-9a-f-]{36}$/.test(String(v))).slice(0, 5)) {
      const j = await rpc("first_days_job", { p_id: id }); if (!j) continue; // already sent, or no longer the right thing to send
      const row = stopAt(j.status?.step), stop = row ? { ...row, n: Number(j.status.step) } : null, key = pick(j);
      const o = await (j.channel === "sms" ? text(j, key, stop) : email(j, key, stop)).catch((e) => { console.error("first-days", j.touch, (e as Error).message); return null; });
      await rpc("first_days_result", { p_id: id, p_status: o ? "sent" : "failed", p_provider: o?.id ?? null, p_subject: o?.subject ?? null, p_words: o?.body ?? null }); if (o) sent++;
    }
    return Response.json({ sent });
  } catch (e) { console.error("first-days", (e as Error).message); return Response.json({ error: "First days stopped" }, { status: 500 }); }
});
