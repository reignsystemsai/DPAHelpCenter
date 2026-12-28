// Scenario Desk → "Send programs": shows or sends one client the programs they may qualify for. Owner only. Nothing sends by itself.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.112.3";
import { dpaEmailPublisher, dpaUnsubscribeHeaders } from "../_shared/dpa-email-publisher.ts";
import { prephubEntry } from "../_shared/prephub-entry.ts";
import { bookingLink } from "../_shared/booking-link.ts";
import { possibilitiesEmail } from "./email.mjs";
const headers = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS", "Content-Type": "application/json" };
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
const KEY = "program_possibilities";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false, autoRefreshToken: false } });
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const { data: who } = await db.auth.getUser(token);
  if (!who?.user) return reply({ error: "Sign in first" }, 401);
  const { data: member } = await db.from("manager_members").select("role").eq("user_id", who.user.id).eq("active", true).maybeSingle();
  if (member?.role !== "owner") return reply({ error: "Owner access required" }, 403);
  const body = await req.json().catch(() => ({})), id = String(body.lead_id || ""), send = body.action === "send";
  if (!/^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(id) || !["preview", "send"].includes(body.action)) return reply({ error: "Pick a client first" }, 400);
  try {
    const fresh = await db.rpc("dpa_tool_run_clients", { p_lead: id });
    if (fresh.error) throw fresh.error;
    const [lead, run] = await Promise.all([
      db.from("prephub_leads").select("id,email,first_name,city,route,current_readiness_score").eq("id", id).single(),
      fresh.data ? db.from("dpa_client_programs").select("*").eq("lead_id", id).maybeSingle() : { data: null, error: null }]);
    if (lead.error || run.error) throw lead.error || run.error;
    if (!run.data) return reply({ error: "This client is below a 600 score, or was deleted." }, 409);
    if (send && run.data.archived) return reply({ error: "This client is archived. Restore them first." }, 409);
    if (run.data.missing) return reply({ error: `Add their ${run.data.missing} first.` }, 409);
    if (!run.data.programs.length) return reply({ error: "No programs fit this client right now." }, 409);
    const to = String(lead.data.email || "").trim().toLowerCase();
    if (!to) return reply({ error: "No email on file" }, 409);
    const [stopped, paused, before] = await Promise.all([
      db.from("prephub_email_suppressions").select("email").eq("email", to).maybeSingle(),
      db.from("prephub_contact_preferences").select("email_paused").eq("lead_id", id).maybeSingle(),
      db.from("lead_communications").select("occurred_at").eq("lead_id", id).eq("template_key", KEY).gte("occurred_at", new Date(Date.now() - 7 * 864e5).toISOString()).limit(1)]);
    if (stopped.error || paused.error || before.error) throw stopped.error || paused.error || before.error;
    if (send && (stopped.data || paused.data?.email_paused)) return reply({ error: "This client’s email is paused" }, 409);
    if (send && before.data?.length) return reply({ error: "Already sent in the last 7 days" }, 409);
    const publisher = await dpaEmailPublisher(db, to), ready = run.data.bucket === "ready", demo = "https://www.dpahelpcenter.com/";
    const mail = possibilitiesEmail({ ...publisher, firstName: String(lead.data.first_name || "").trim(), bucket: run.data.bucket, score: Math.max(0, Math.min(100, Number(lead.data.current_readiness_score) || 0)),
      city: String(lead.data.city || "").trim().toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase()), route: lead.data.route, programs: run.data.programs, stacks: run.data.stacks, at640: run.data.at_640,
      applyUrl: send && ready ? await prephubEntry(db, id, "application") : demo, prephubUrl: send && !ready ? await prephubEntry(db, id) : demo, bookUrl: send ? await bookingLink(id) : demo });
    if (!send) return reply({ ok: true, to, subject: mail.subject, html: mail.html, recent: before.data?.[0]?.occurred_at || null });
    const key = Deno.env.get("RESEND_API_KEY"); if (!key) return reply({ error: "Email is not set up" }, 503);
    const week = Math.floor(Date.now() / (7 * 864e5));
    const out = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "Idempotency-Key": `${KEY}/${id}/${week}` },
      body: JSON.stringify({ from: '"Doug Thompson, DPA Help Center" <ready@mail.dpahelpcenter.com>', reply_to: "info@dpahelpcenter.com", to: [to], subject: mail.subject, html: mail.html, text: mail.text, headers: dpaUnsubscribeHeaders(publisher.unsubscribeUrl), tags: [{ name: "email_type", value: KEY }] }) });
    const res = await out.json().catch(() => ({}));
    if (!out.ok) return reply({ error: String(res.message || "Email could not be sent").slice(0, 200) }, 502);
    const log = await db.from("lead_communications").insert({ id: crypto.randomUUID(), lead_id: id, channel: "email", direction: "outbound", provider: "resend", template_key: KEY, subject: mail.subject,
      summary: "Program possibilities sent from the Scenario Desk", status: "sent", provider_message_id: res.id || null, metadata: { initiated_by: who.user.id, bucket: run.data.bucket, programs: run.data.programs.map((p: { slug: string }) => p.slug) }, occurred_at: new Date().toISOString() });
    if (log.error) console.error("program possibilities log", log.error.code);
    return reply({ ok: true, to, logged: !log.error });
  } catch (e) { console.error("program possibilities", (e as { code?: string; message?: string })?.code || (e as Error)?.message); return reply({ error: "Could not build this email. Try again." }, 500); }
});
