import { createClient } from "npm:@supabase/supabase-js@2.112.3";
import { SMS_SENDER_PHONE } from "../prephub-sms/policy.mjs";
import { resolveDpaOfferState } from "../../../manager/dpa-state-offer.mjs";

const url = Deno.env.get("SUPABASE_URL")!;
const db = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const env = (key: string) => Deno.env.get(key)?.trim() ?? "";

async function rpc(name: string, args: Record<string, unknown> = {}) {
  const { data, error } = await db.rpc(name, args);
  if (error) throw new Error(name + ":" + error.code);
  return data;
}

type Dispatch = {
  referral_id: string;
  channel: "sms" | "email";
  name: string;
  service: string;
  phone: string;
  email: string;
  first_name: string;
  last_name: string;
  lead_email: string;
  lead_phone: string;
  assessment: Record<string, unknown>;
  current_readiness_score: number;
  focus_areas: unknown;
};

function same(a: string, b: string) {
  let difference = a.length ^ b.length;
  for (let index = 0; index < Math.max(a.length, b.length); index++) {
    difference |= (a.charCodeAt(index) || 0) ^ (b.charCodeAt(index) || 0);
  }
  return difference === 0;
}

const phonePattern = /^\+[1-9]\d{7,14}$/;
const emailPattern = /^[^\s@<>,]+@[^\s@<>,]+\.[^\s@<>,]+$/;
const areas: Record<string,string> = {credit:"Credit",income:"Income and debts",dti:"Income and debts",
  employment:"Work history",job:"Work history",taxes:"Taxes",documents:"Documents",savings:"Savings"};
function normalizeLeadPhone(value: string) {
  const digits = String(value ?? "").replace(/\D/g, "");
  if (digits.length === 10) return "+1" + digits;
  if (digits.length === 11 && digits.startsWith("1")) return "+" + digits;
  return null;
}

function referralText(job: Dispatch) {
  const name = [job.first_name, job.last_name].filter(Boolean).join(" ").trim();
  const state = resolveDpaOfferState({ assessment: job.assessment });
  const phone = normalizeLeadPhone(job.lead_phone);
  if (!name || /[\r\n]/.test(name) || !phone ||
      !emailPattern.test(job.lead_email) || !/^(FL|GA)$/.test(state ?? "") ||
      ![0, 25, 50, 75, 100].includes(job.current_readiness_score)) return null;
  const gaps = Array.isArray(job.focus_areas)
    ? [...new Set(job.focus_areas.flatMap((area) => typeof area === "string" && Object.hasOwn(areas,area) ? [areas[area]] : []))]
    : [];
  return [
    "DPA Help Center · " + job.service + " referral",
    "Name: " + name,
    "Phone: " + phone,
    "Email: " + job.lead_email,
    "State: " + state,
    "Readiness: " + job.current_readiness_score + "%",
    "Preparation areas: " + (gaps.join(", ") || "None recorded"),
    "Plan: Credit Sweep + Tradeline Assessment",
    "Reply Got it to acknowledge.",
  ].join("\n");
}

async function send(job: Pick<Dispatch,"channel"|"referral_id"|"phone"> & {email?:string}, message: string) {
  const account = env("TWILIO_ACCOUNT_SID");
  const twilioKey = env("TWILIO_AUTH_TOKEN");
  const from = env("PREPHUB_PARTNER_EMAIL_FROM");
  const domain = env("PREPHUB_PARTNER_REPLY_DOMAIN");
  const resendKey = env("RESEND_API_KEY");
  if (job.channel === "sms") {
    if (!/^AC[a-f0-9]{32}$/i.test(account) || !twilioKey || !phonePattern.test(job.phone)) return null;
    const response = await fetch("https://api.twilio.com/2010-04-01/Accounts/" + account + "/Messages.json", {
      method: "POST",
      headers: { authorization: "Basic " + btoa(account + ":" + twilioKey) },
      body: new URLSearchParams({ To: job.phone, From: SMS_SENDER_PHONE, Body: message }),
      signal: AbortSignal.timeout(9000),
    });
    const data = await response.json();
    return response.ok && /^SM[a-f0-9]{32}$/i.test(data.sid ?? "") ? data.sid : null;
  }
  if (!from || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain) || !resendKey || !emailPattern.test(job.email ?? "")) return null;
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: "Bearer " + resendKey, "content-type": "application/json",
      "idempotency-key": "prephub-partner-referral/" + job.referral_id },
    body: JSON.stringify({ from, to: [job.email], reply_to: ["prephub-" + job.referral_id + "@" + domain],
      subject: "DPA Help Center · " + job.service + " referral", text: message }),
    signal: AbortSignal.timeout(9000),
  });
  const data = await response.json();
  return response.ok && typeof data.id === "string" ? data.id : null;
}

async function runWorker() {
  await rpc("prephub_build_partner_invoices");
  const alertsKey = env("BUSINESS_ALERTS_INGEST_KEY");
  if (alertsKey) {
    for (const event of await rpc("prephub_pending_partner_alerts")) {
      const response = await fetch(url + "/functions/v1/doug-business-alerts", { method: "POST",
        headers: { "content-type": "application/json", "x-business-alerts-key": alertsKey },
        body: JSON.stringify(event), signal: AbortSignal.timeout(5000) }).catch(() => null);
      if (response?.ok) await rpc("prephub_finish_partner_alert", { p_event_key: event.event_key });
    }
  }
  if (env("PREPHUB_PARTNER_SEND_ENABLED") !== "true") return { sending: false };
  if (!env("PREPHUB_PARTNER_EMAIL_FROM") || !env("PREPHUB_PARTNER_REPLY_DOMAIN") ||
      !env("RESEND_API_KEY") || !env("TWILIO_AUTH_TOKEN")) return { sending: false, configuration_needed: true };
  const job: Dispatch | null = await rpc("prephub_claim_partner_dispatch");
  if (!job) {
    const reminder = await rpc("prephub_claim_partner_reminder");
    if (!reminder) return { sending: true, claimed: false };
    const receipt = await send(reminder, "DPA Help Center: Please reply Got it when you have received the pending referral.").catch(() => null);
    return { sending: true, reminder_accepted: Boolean(receipt) };
  }
  const message = referralText(job);
  const providerId = message ? await send(job, message).catch(() => null) : null;
  await rpc("prephub_finish_partner_dispatch", { p_referral: job.referral_id,
    p_channel: job.channel, p_provider_id: providerId });
  return { sending: true, outcome: providerId ? "accepted" : "review" };
}

Deno.serve(async (request) => {
  if (request.method !== "POST") return Response.json({ error: "Use POST" }, { status: 405 });
  try {
    const secret = env("PREPHUB_PARTNER_WORKER_SECRET");
    if (secret && same(request.headers.get("x-worker-secret") ?? "", secret)) {
      return Response.json(await runWorker());
    }
    const authorization = request.headers.get("authorization") ?? "";
    if (!/^Bearer [^ ]+$/i.test(authorization)) return Response.json({ error: "Sign in" }, { status: 401 });
    const { data, error } = await db.auth.getUser(authorization.slice(7));
    if (error || !data.user) return Response.json({ error: "Sign in" }, { status: 401 });
    const owner = await db.from("manager_members").select("role").eq("user_id", data.user.id).eq("active", true).maybeSingle();
    if (owner.error || owner.data?.role !== "owner") return Response.json({ error: "Owner access required" }, { status: 403 });
    const body = await request.json();
    if (body.action === "review_invoices") return Response.json({ billing_company: env("PREPHUB_MARKETING_COMPANY_NAME") || null, invoices: await rpc("prephub_partner_invoice_review") });
    if (body.action === "record_issued" || body.action === "record_paid") {
      const recorded = await rpc("prephub_review_partner_invoice", { p_invoice: body.invoice_id,
        p_action: body.action, p_due: body.due_on ?? null });
      return Response.json({ recorded }, { status: recorded ? 200 : 409 });
    }
    return Response.json({ error: "Unknown action" }, { status: 400 });
  } catch {
    return Response.json({ error: "Partner referral processing failed" }, { status: 503 });
  }
});
