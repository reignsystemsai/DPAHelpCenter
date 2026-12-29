import {renderDpaEmail} from "../../../manager/dpa-email-brand.mjs";
import {dpaEmailPublisher,dpaUnsubscribeHeaders} from "../_shared/dpa-email-publisher.ts";
import { prepareInstagramOperatorDraft } from "../_shared/ig-operator-follow-up.mjs";
import { clientEmailHtml } from "./client-email.mjs";
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.112.3";

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
const clean = (value: unknown, max = 500) => String(value ?? "").trim().slice(0, max);
const pilotInstagramContacts = ["391446899", "1410084545"];
const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (character) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[character]!);

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers });
  if (request.method !== "POST") return response({ error: "Method not allowed" }, 405);

  const authorization = request.headers.get("authorization") || "";
  const token = authorization.replace(/^Bearer\s+/i, "");
  if (!token) return response({ error: "Authentication required" }, 401);

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
  const { data: authData, error: authError } = await supabase.auth.getUser(token);
  if (authError || !authData.user) return response({ error: "Invalid session" }, 401);

  const { data: member } = await supabase.from("manager_members").select("user_id,active,role").eq("user_id", authData.user.id).eq("active", true).maybeSingle();
  if (!member) return response({ error: "Manager access required" }, 403);

  const body = await request.json().catch(() => ({}));
  const action = clean(body.action, 80);
  if (action === "prepare_ig_followup") {
    if (member.role !== "owner") return response({ error: "Owner access required" }, 403);

    const leadId = clean(body.lead_id, 80);
    if (!/^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(leadId)) {
      return response({ error: "A valid lead ID is required" }, 400);
    }
    const [conversations, operation] = await Promise.all([
      supabase.from("ig_dm_conversations").select("id,contact_id,handoff")
        .eq("lead_id", leadId).eq("is_test", true).eq("match_status", "linked")
        .in("contact_id", pilotInstagramContacts).limit(2),
      supabase.from("lead_operations").select("archived_at,deleted_at,purging_at")
        .eq("lead_id", leadId).maybeSingle(),
    ]);
    if (conversations.error || operation.error) {
      return response({ error: "Instagram eligibility could not be verified" }, 503);
    }
    if (conversations.data.length !== 1 || operation.data?.archived_at ||
      operation.data?.deleted_at || operation.data?.purging_at) {
      return response({ error: "No unique active Instagram pilot conversation is linked" }, 409);
    }
    const [conversation] = conversations.data;
    const inbound = await supabase.from("ig_dm_messages").select("event_id,occurred_at")
      .eq("conversation_id", conversation.id).eq("direction", "inbound")
      .order("occurred_at", { ascending: false }).order("id", { ascending: false })
      .limit(1).maybeSingle();
    if (inbound.error) return response({ error: "Instagram delivery history is unavailable" }, 503);

    const draft = prepareInstagramOperatorDraft({
      contactId: conversation.contact_id,
      lastInboundId: inbound.data?.event_id,
      lastInboundAt: inbound.data?.occurred_at,
      automationPaused: conversation.handoff && body.automation_paused === true,
      optedOut: body.outreach_permitted === true ? false : undefined,
      purpose: body.purpose,
      unresolvedSupportRequest: body.unresolved_support_request === true,
      draftText: typeof body.draft_text === "string" ? body.draft_text.trim().slice(0, 2000) : "",
    });
    return response(draft, draft.ok ? 200 : 409);
  }
  // One email the owner wrote, to one client. Replies land in the DPA Help Center inbox.
  if (action === "send_client_email") {
    if (member.role !== "owner") return response({ error: "Owner access required" }, 403);
    const uuid = /^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
    const requestId = clean(body.request_id, 80), id = clean(body.lead_id, 80);
    const subject = clean(body.subject, 200).replace(/\s+/g, " "), text = clean(body.text, 10000);
    if (!uuid.test(requestId) || !uuid.test(id) || !subject || !text) return response({ error: "Lead, subject and message are required" }, 400);
    const key = clean(Deno.env.get("RESEND_API_KEY"), 500);
    if (!key) return response({ error: "Resend is not configured" }, 503);
    const client = await supabase.from("prephub_leads").select("id,email").eq("id", id).maybeSingle();
    if (client.error) return response({ error: "Client record is unavailable" }, 503);
    const to = clean(client.data?.email, 254).toLowerCase();
    if (!to) return response({ error: "Client email is unavailable" }, 404);
    if (clean(body.to, 254).toLowerCase() !== to) return response({ error: "That is not the email on this client's record" }, 409);
    const [stopped, paused] = await Promise.all([
      supabase.from("prephub_email_suppressions").select("email").eq("email", to).maybeSingle(),
      supabase.from("prephub_contact_preferences").select("email_paused").eq("lead_id", id).maybeSingle(),
    ]);
    if (stopped.error || paused.error) return response({ error: "Email preferences could not be verified" }, 503);
    if (stopped.data || paused.data?.email_paused) return response({ error: "This client's email is paused" }, 409);
    const result = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { "Authorization": `Bearer ${key}`, "Content-Type": "application/json", "Idempotency-Key": "client-email/" + requestId },
      body: JSON.stringify({ from: '"Doug Thompson, DPA Help Center" <ready@mail.dpahelpcenter.com>', reply_to: "info@dpahelpcenter.com",
        to: [to], subject, text, html: clientEmailHtml(text), tags: [{ name: "email_type", value: "manager_client_email" }] }),
    });
    const mail = await result.json().catch(() => ({}));
    if (!result.ok) return response({ error: clean(mail.message || "Email could not be sent") }, 502);
    const logged = await supabase.from("lead_communications").upsert({
      id: requestId, lead_id: id, channel: "email", direction: "outbound", provider: "resend", template_key: "manager_client_email",
      subject, summary: "Email from Doug sent from the Manager", status: "sent", provider_message_id: clean(mail.id, 250) || null,
      metadata: { initiated_by: authData.user.id }, occurred_at: new Date().toISOString(),
    }, { onConflict: "id", ignoreDuplicates: true });
    if (logged.error) console.error("client email log", logged.error.code);
    return response({ ok: true, id: mail.id, logged: !logged.error });
  }
  if (action !== "send_buyer_email") return response({ error: "Unsupported action" }, 400);

  const leadId = clean(body.lead_id, 80);
  const { data: lead, error: leadError } = await supabase.from("prephub_leads").select("id,email,first_name,current_readiness_score").eq("id", leadId).single();
  if (leadError || !lead) return response({ error: "Buyer record not found" }, 404);

  const resendKey = clean(Deno.env.get("RESEND_API_KEY"), 500);
  if (!resendKey) return response({ error: "Resend is not configured" }, 503);
  const email = clean(lead.email, 254).toLowerCase();
  if (!email) return response({ error: "Buyer email is unavailable" }, 422);
  const [suppression, preference] = await Promise.all([
    supabase.from("prephub_email_suppressions").select("email").eq("email", email).maybeSingle(),
    supabase.from("prephub_contact_preferences").select("email_paused").eq("lead_id", lead.id).maybeSingle(),
  ]);
  if (suppression.error || preference.error) return response({ error: "Email preferences could not be verified" }, 503);
  if (suppression.data || preference.data?.email_paused) return response({ error: "Buyer email is paused" }, 409);
  const publisher = await dpaEmailPublisher(supabase,email).catch(() => null);
  if (!publisher) return response({ error: "Publisher details are unavailable" }, 503);
  const firstName = escapeHtml(lead.first_name || "Homebuyer");
  const loginUrl = "https://www.dpahelpcenter.com/prephub";
  const subject = `${lead.first_name || "Homebuyer"}, your PREPHUB next steps`;
  const emailResponse = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { "Authorization": `Bearer ${resendKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: "DPA Help Center <ready@mail.dpahelpcenter.com>",
      reply_to: "help@dpahelpcenter.com",
      to: [lead.email],
      subject,
      html:renderDpaEmail({...publisher,title:subject,bodyHtml:`<p>Hi ${firstName},</p><p>Your homebuyer preparation is waiting in PREPHUB. Log in to review your preparation, organize your documents, and keep your next steps moving.</p><p>You’re <strong>${Number(lead.current_readiness_score) || 0}%</strong> prepared to be matched to a program. This score supports preparation and is not a loan approval.</p>`,actions:[{label:"Log in to PREPHUB",url:loginUrl}]}),
      headers:dpaUnsubscribeHeaders(publisher.unsubscribeUrl),
      text: `Hi ${lead.first_name || "Homebuyer"},\n\nYour homebuyer preparation is waiting in PREPHUB. Log in to review your preparation, organize your documents, and keep moving.\n\n${loginUrl}`,
      tags: [{ name: "email_type", value: "manager_prep_followup" }],
    }),
  });
  const emailResult = await emailResponse.json().catch(() => ({}));
  const sent = emailResponse.ok;

  await supabase.from("lead_communications").insert({
    lead_id: lead.id,
    channel: "email",
    direction: "outbound",
    provider: "resend",
    template_key: "manager_prep_followup",
    subject,
    summary: "PREPHUB follow-up sent from Network Manager",
    status: sent ? "sent" : "failed",
    provider_message_id: sent ? clean(emailResult.id, 250) || null : null,
    metadata: { initiated_by: authData.user.id },
    occurred_at: new Date().toISOString(),
  });

  return sent ? response({ ok: true, id: emailResult.id }) : response({ error: clean(emailResult.message || "Email could not be sent") }, 502);
});
