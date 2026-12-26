// "Help me file my taxes": the text that tells the client we got it, and the text that hands them to the tax professional.
// Who is due, and whether they gave permission, is decided in the database (20261226235000_tax_help.sql).
import { createClient } from "npm:@supabase/supabase-js@2.112.3";
import { helpText, partnerText } from "../../../manager/tax-help-words.mjs";
import { blastEmail, blastSubject, blastText } from "../../../manager/tax-blast.mjs";
import { spaceText } from "../../../manager/text-spacing.mjs";
import { dpaEmailPublisher, dpaUnsubscribeHeaders } from "../_shared/dpa-email-publisher.ts";
import { emailActivity } from "../_shared/prephub-email-activity.ts";
import { prephubEntry } from "../_shared/prephub-entry.ts";
const OWNER = "+16892828783"; // Doug. The sample goes only here, with a made-up client.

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
      body: new URLSearchParams({ To: to, From: "+16892681400", ...(svc ? { MessagingServiceSid: svc } : {}), Body: spaceText(body) }) });
    const j = await r.json().catch(() => ({}));
    return r.ok && j.sid ? { status: "sent", sid: j.sid as string, detail: body } : { status: r.status >= 500 ? "uncertain" : "failed", detail: "Text refused " + (j.code || r.status) };
  } catch { return { status: "uncertain", detail: "The phone company did not answer" }; }
}

const helpLink = async (lead: string) => { const u = new URL(await prephubEntry(db, lead)); u.searchParams.set("view", "taxes"); u.searchParams.set("tax_help", "1"); return u.href; };
async function email(j: any) {
  const key = Deno.env.get("RESEND_API_KEY"); if (!key) return { status: "failed", detail: "Email is not set up" };
  const publisher = await dpaEmailPublisher(db, j.email), tracking = await emailActivity(db, j.lead);
  const html = tracking.html(blastEmail({ ...publisher, first: j.first, link: tracking.link(await helpLink(j.lead)) }));
  try {
    const r = await fetch("https://api.resend.com/emails", { method: "POST", signal: AbortSignal.timeout(12000),
      headers: { Authorization: "Bearer " + key, "Content-Type": "application/json", "Idempotency-Key": "tax-blast-" + j.id },
      body: JSON.stringify({ from: "DPA Help Center <ready@mail.dpahelpcenter.com>", to: [j.email], reply_to: "info@dpahelpcenter.com", subject: blastSubject, html, headers: dpaUnsubscribeHeaders(publisher.unsubscribeUrl) }) });
    const got = await r.json().catch(() => ({}));
    if (!r.ok || !got.id) return { status: r.status >= 500 ? "uncertain" : "failed", detail: "Email refused " + r.status };
    await tracking.bind(got.id);
    return { status: "sent", sid: got.id as string, detail: blastSubject };
  } catch { return { status: "uncertain", detail: "The email company did not answer" }; }
}

Deno.serve(async (req) => {
  try {
    if (req.method !== "POST" || !same(req.headers.get("x-worker-secret") || "", String(await rpc("prephub_autopilot_secret")))) return Response.json({ error: "locked" }, { status: 401 });
    const ask = await req.json().catch(() => ({}));
    if (ask?.sample === true) { const out = await text(OWNER, partnerText({ name: "Sample Client", phone: "3055550100" })); return Response.json({ sample: out.status, sid: (out as any).sid ?? null, detail: out.status === "sent" ? null : out.detail }); }
    const jobs = await rpc("tax_help_claim");
    for (const j of jobs) {
      const out = await text(j.to, j.who === "client" ? helpText(j) : partnerText(j)).catch((e) => ({ status: "failed", detail: (e as Error).message }) as any);
      await rpc("tax_help_result", { p_id: j.id, p_status: out.status, p_sid: out.sid ?? null, p_detail: out.detail ?? null });
    }
    // The one-time tax help message. Who gets it, and whether they still allow it, is checked in the database at send time.
    const blast = await rpc("tax_blast_claim");
    for (const j of blast) {
      const out = await (j.channel === "email" ? email(j) : helpLink(j.lead).then((link) => text(j.phone, blastText({ first: j.first, link })))).catch((e) => ({ status: "failed", detail: (e as Error).message }) as any);
      await rpc("tax_blast_result", { p_id: j.id, p_status: out.status, p_sid: out.sid ?? null, p_detail: j.channel === "email" || out.status !== "sent" ? out.detail ?? null : "Tax help offer" });
      await new Promise((done) => setTimeout(done, 600));
    }
    return Response.json({ sent: jobs.length, blast: blast.length });
  } catch (e) { console.error("tax-help", (e as Error).message); return Response.json({ error: "Tax help texts stopped" }, { status: 500 }); }
});
