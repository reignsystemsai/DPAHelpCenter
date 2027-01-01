// The "you have 6 things left" reminder. Who is due, and whether they gave permission, is decided in the database (20270101170000_question_reminders.sql).
import { createClient } from "npm:@supabase/supabase-js@2.112.3";
import { reminderEmail, reminderSubject, reminderText } from "../../../manager/question-reminder.mjs";
import { spaceText } from "../../../manager/text-spacing.mjs";
import { dpaEmailPublisher, dpaUnsubscribeHeaders } from "../_shared/dpa-email-publisher.ts";
import { emailActivity } from "../_shared/prephub-email-activity.ts";
import { prephubEntry } from "../_shared/prephub-entry.ts";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false, autoRefreshToken: false } });
const rpc = async (name: string, args: Record<string, unknown> = {}) => { const { data, error } = await db.rpc(name, args); if (error) throw Error(name + ": " + error.code); return data as any; };
const same = (a: string, b: string) => { if (!a || !b) return false; let d = a.length ^ b.length; for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0); return d === 0; };
const OWNER = { email: "drtglobal@gmail.com" }; // The sample goes only here, with a made-up client.

async function text(to: string, body: string) {
  const cfg = await rpc("prephub_sms_config"), sid = String(cfg?.account || Deno.env.get("TWILIO_ACCOUNT_SID") || "").trim(), tk = (Deno.env.get("TWILIO_AUTH_TOKEN") || "").trim(), svc = String(Deno.env.get("TWILIO_MESSAGING_SERVICE_SID") || cfg?.service || "").trim();
  if (!sid || !tk) throw Error("texting is not set up");
  const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, { method: "POST", signal: AbortSignal.timeout(12000), headers: { Authorization: "Basic " + btoa(`${sid}:${tk}`), "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ To: to, From: "+16892681400", ...(svc ? { MessagingServiceSid: svc } : {}), Body: body }) });
  const o = await r.json().catch(() => ({})); if (!r.ok || !o.sid) throw Error("text refused " + (o.code || r.status));
  return { id: o.sid as string, subject: "Text", body };
}
async function email(to: string, j: any, link: string, tracking: any, key: string) {
  const publisher = await dpaEmailPublisher(db, to), html = reminderEmail({ ...publisher, first: j.first, n: j.n, link: tracking ? tracking.link(link) : link }), subject = reminderSubject(j);
  const r = await fetch("https://api.resend.com/emails", { method: "POST", signal: AbortSignal.timeout(12000), headers: { "Content-Type": "application/json", Authorization: "Bearer " + Deno.env.get("RESEND_API_KEY"), "Idempotency-Key": key },
    body: JSON.stringify({ from: "DPA Help Center <ready@mail.dpahelpcenter.com>", to: [to], reply_to: "info@dpahelpcenter.com", subject, html: tracking ? tracking.html(html) : html, headers: dpaUnsubscribeHeaders(publisher.unsubscribeUrl) }) });
  const o = await r.json().catch(() => ({})); if (!r.ok || !o.id) throw Error("email refused " + r.status);
  if (tracking) await tracking.bind(o.id).catch(() => {});
  return { id: o.id as string, subject, body: `${j.n} left, day ${j.day}` };
}
Deno.serve(async (req) => {
  try {
    if (req.method !== "POST" || !same(req.headers.get("x-worker-secret") || "", String(await rpc("prephub_autopilot_secret") || ""))) return Response.json({ error: "locked" }, { status: 401 });
    const b = await req.json().catch(() => ({})); let sent = 0;
    if (b.sample === true) { const j = { first: "Maria", n: 6, day: 2 }, link = "https://www.dpahelpcenter.com/prephub/"; const e = await email(OWNER.email, j, link, null, "question-reminder-sample-" + crypto.randomUUID()); return Response.json({ email: e.id }); }
    for (const id of (Array.isArray(b.ids) ? b.ids : []).filter((v: unknown) => /^[0-9a-f-]{36}$/.test(String(v))).slice(0, 8)) {
      const j = await rpc("question_reminders_job", { p_id: id }); if (!j) continue; // already sent, or they came back
      const o = await (async () => { const u = new URL(await prephubEntry(db, j.lead)); u.searchParams.set("view", "overview"); return j.channel === "sms" ? text(j.phone, spaceText(reminderText({ ...j, link: u.href }))) : email(j.email, j, u.href, await emailActivity(db, j.lead).catch(() => null), "question-reminder-" + j.id); })().catch((e) => { console.error("question-reminder", j.channel, (e as Error).message); return null; });
      await rpc("question_reminders_result", { p_id: id, p_status: o ? "sent" : "failed", p_provider: o?.id ?? null, p_subject: o?.subject ?? null, p_words: o ? (j.channel === "sms" ? reminderText({ ...j, link: "[their link]" }) : o.body) : null }); if (o) sent++;
    }
    return Response.json({ sent });
  } catch (e) { console.error("question-reminder", (e as Error).message); return Response.json({ error: "Reminders stopped" }, { status: 500 }); }
});
