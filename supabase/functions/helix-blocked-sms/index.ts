const ownerPhone = "+16892828783";
const senderPhone = "+16892681400";
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

Deno.serve(async request => {
  const reply = (status: string, code = 200) => Response.json({ status }, {
    status: code, headers: { "Cache-Control": "no-store" },
  });
  if (request.method !== "POST") return reply("method_not_allowed", 405);
  const workerKey = request.headers.get("x-worker-launcher-key") ?? "";
  if (!/^[A-Za-z0-9_-]{43}$/.test(workerKey)) return reply("unauthorized", 401);
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return reply("database_unavailable", 503);
  async function rpc(name: string, args: Record<string, unknown> = {}) {
    const result = await fetch(url + "/rest/v1/rpc/" + name, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(2500),
      headers: { "Content-Type": "application/json", apikey: key!, authorization: "Bearer " + key },
      body: JSON.stringify(args),
    });
    if (!result.ok) throw new Error(name + " HTTP " + result.status);
    return result.json();
  }
  try {
    if (!await rpc("doug_render_key_valid", { p_key: workerKey })) return reply("unauthorized", 401);
    const raw = await request.text();
    if (raw.length > 3000) return reply("invalid_body", 400);
    let data;
    try { data = JSON.parse(raw); } catch { return reply("invalid_body", 400); }
    if (!uuid.test(data?.ticket_id ?? "") || !/^[a-z][a-z-]{0,40}$/.test(data?.agent_id ?? "") ||
        typeof data?.reason !== "string" || !data.reason.trim() || data.reason.length > 450) {
      return reply("invalid_body", 400);
    }
    if (!await rpc("prephub_audit_owner_sms_allowed")) return reply("owner_opted_out");
    const configuration = await rpc("prephub_sms_config");
    const account = configuration?.account?.trim() || Deno.env.get("TWILIO_ACCOUNT_SID")?.trim();
    const service = Deno.env.get("TWILIO_MESSAGING_SERVICE_SID")?.trim() || configuration?.service;
    const token = Deno.env.get("TWILIO_AUTH_TOKEN")?.trim();
    if (!/^AC[0-9a-f]{32}$/i.test(account ?? "") || !/^MG[0-9a-f]{32}$/i.test(service ?? "") || !token) {
      return reply("carrier_not_configured", 503);
    }
    const agent = data.agent_id.charAt(0).toUpperCase() + data.agent_id.slice(1);
    const result = await fetch("https://api.twilio.com/2010-04-01/Accounts/" + account + "/Messages.json", {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(8000),
      headers: { Authorization: "Basic " + btoa(account + ":" + token) },
      body: new URLSearchParams({
        To: ownerPhone, From: senderPhone, MessagingServiceSid: service,
        Body: agent + " job " + data.ticket_id.slice(0, 8) + " is blocked. " + data.reason.trim(),
      }),
    });
    const receipt = await result.json();
    if (!result.ok) {
      console.error(JSON.stringify({ ticket_id: data.ticket_id, event: "blocked_sms", provider_status: result.status, provider_code: receipt.code }));
      return reply("carrier_rejected", 502);
    }
    if (receipt.to !== ownerPhone || !/^SM[0-9a-f]{32}$/i.test(receipt.sid)) return reply("carrier_unconfirmed", 502);
    console.log(JSON.stringify({ ticket_id: data.ticket_id, event: "blocked_sms", status: "accepted", message_sid: receipt.sid }));
    return reply("accepted", 202);
  } catch (error) {
    console.error("Blocked-job SMS request failed", error instanceof Error ? error.message : String(error));
    return reply("unconfirmed", 503);
  }
});
