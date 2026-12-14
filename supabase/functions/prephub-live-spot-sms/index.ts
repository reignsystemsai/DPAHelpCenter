import { shortDomain, shortSmsFits } from "../_shared/prephub-short-sms.mjs";
import { createClient } from "npm:@supabase/supabase-js@2.112.3";
import { reminderText } from "./copy.mjs";

const project = Deno.env.get("SUPABASE_URL")!;
const db = createClient(project, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});
const sender = "+16892681400";

async function rpc(name: string, args = {}) {
  const { data, error } = await db.rpc(name, args);
  if (error) throw error;
  return data;
}

async function provider() {
  const config = await rpc("prephub_sms_config");
  const service = Deno.env.get("TWILIO_MESSAGING_SERVICE_SID")?.trim() || config.service;
  const account = config.account?.trim() || Deno.env.get("TWILIO_ACCOUNT_SID")?.trim();
  const token = Deno.env.get("TWILIO_AUTH_TOKEN")?.trim();
  if (!/^AC[\da-f]{32}$/i.test(account || "") || !/^MG[\da-f]{32}$/i.test(service || "") || !token) {
    throw Error("PREPHUB SMS sender configuration is incomplete");
  }
  const headers = { Authorization: "Basic " + btoa(account + ":" + token) };
  const serviceUrl = "https://messaging.twilio.com/v1/Services/" + service;
  return {
    service,
    messages: `https://api.twilio.com/2010-04-01/Accounts/${account}/Messages`,
    headers,
    async verifyInbound() {
      const response = await fetch(serviceUrl, { headers, signal: AbortSignal.timeout(5000) });
      if (!response.ok) return false;
      const info = await response.json();
      return info.inbound_request_url === project + "/functions/v1/prephub-sms" &&
        !info.use_inbound_webhook_on_number;
    },
  };
}

type Job = { id: string; phone: string; piece: string; first_name: string; state: string; link: string };
type Provider = Awaited<ReturnType<typeof provider>>;

async function send(job: Job, twilio: Provider) {
  const body = reminderText(job);
  if (!shortSmsFits(body)) {
    await rpc("prephub_live_spot_sms_result", { p_id: job.id, p_status: "canceled", p_sid: null });
    return { piece: job.piece, status: "canceled" };
  }
  let status = "uncertain";
  let sid: string | null = null;
  try {
    const response = await fetch(twilio.messages + ".json", {
      method: "POST",
      headers: twilio.headers,
      signal: AbortSignal.timeout(7500),
      body: new URLSearchParams({
        From: sender, To: job.phone, MessagingServiceSid: twilio.service, ShortenUrls: "true", Body: body,
      }),
    });
    const receipt = await response.json();
    if (response.ok && /^SM[\da-f]{32}$/i.test(receipt.sid) && receipt.to === job.phone &&
        receipt.from === sender && receipt.messaging_service_sid === twilio.service) {
      status = "accepted";
      sid = receipt.sid;
    } else if (response.status >= 400 && response.status < 500) {
      status = "failed";
    }
  } catch {
    // Hold ambiguous requests so a provider timeout cannot result in duplicate texts.
  }
  await rpc("prephub_live_spot_sms_result", { p_id: job.id, p_status: status, p_sid: sid });
  return { piece: job.piece, status };
}

Deno.serve(async request => {
  if (request.method !== "POST") return new Response(null, { status: 405 });
  const secret = request.headers.get("x-prephub-live-worker");
  try {
    if (!secret || !await rpc("prephub_live_worker_authorized", { p_secret: secret })) {
      return new Response(null, { status: 403 });
    }
    const action = new URL(request.url).searchParams.get("action");
    if (action !== "dispatch" && action !== "test" && action !== "test-status") {
      return new Response(null, { status: 404 });
    }
    if (action === "dispatch" && !await rpc("prephub_live_spot_sms_ready")) {
      return Response.json({ processed: 0 });
    }

    if (action !== "test-status" && Deno.env.get("PREPHUB_SMS_SHORT_DOMAIN") !== shortDomain) {
      return Response.json({ error: "Verified Twilio short domain not configured" }, { status: 409 });
    }
    const twilio = await provider();
    if (action === "test-status") {
      const rows = await rpc("prephub_live_spot_sms_test_receipts");
      const messages = await Promise.all(rows.map(async (row: { id: string; piece: string; sid: string | null; status: string }) => {
        if (!row.sid || row.status !== "accepted") return { piece: row.piece, status: row.status };
        const response = await fetch(`${twilio.messages}/${row.sid}.json`, {
          headers: twilio.headers, signal: AbortSignal.timeout(5000),
        });
        if (!response.ok) return { piece: row.piece, status: row.status };
        const receipt = await response.json();
        if (receipt.sid === row.sid && receipt.to === "+16892828783" && receipt.from === sender &&
            receipt.messaging_service_sid === twilio.service &&
            ["delivered", "undelivered", "failed"].includes(receipt.status)) {
          await rpc("prephub_live_spot_sms_result", { p_id: row.id, p_status: receipt.status, p_sid: row.sid });
          return { piece: row.piece, status: receipt.status };
        }
        return { piece: row.piece, status: row.status };
      }));
      return Response.json({ messages });
    }

    if (!await twilio.verifyInbound()) {
      return Response.json({ error: "PREPHUB STOP webhook could not be verified" }, { status: 503 });
    }
    const jobs: Job[] = await rpc("prephub_live_spot_sms_claim", { p_test: action === "test" });
    const messages = await Promise.all(jobs.map(async job => {
      if (!await rpc("prephub_live_spot_sms_authorized", { p_id: job.id })) {
        await rpc("prephub_live_spot_sms_result", { p_id: job.id, p_status: "canceled", p_sid: null });
        return { piece: job.piece, status: "canceled" };
      }
      return send(job, twilio);
    }));
    return Response.json(action === "test" ? { messages } : { processed: messages.length });
  } catch (error) {
    console.error("PREPHUB Live spot reminder request failed", error instanceof Error ? error.message : "database operation failed");
    return Response.json({ error: "PREPHUB Live reminder operation failed" }, { status: 503 });
  }
});
