const TABLE = "doug_business_alerts";
const OWNER = "+16892828783";
const BUSINESS_LINE = "+16892681400";
const KINDS = new Set(["completed", "blocked", "failed", "approval_needed", "hot_lead", "phil_reply"]);
const FIELDS = "event_key,kind,source,summary,next_step,sms_status,created_at";

function reply(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "cache-control": "private, no-store" } });
}
function allowed(value: string, secret: string) {
  if (!secret || value.length !== secret.length) return false;
  let diff = 0;
  for (let i = 0; i < value.length; i++) diff |= value.charCodeAt(i) ^ secret.charCodeAt(i);
  return diff === 0;
}
function line(input: unknown, max: number) {
  if (typeof input !== "string") return "";
  return input.replace(/\s+/g, " ").trim().slice(0, max);
}

Deno.serve(async (request) => {
  const read = request.method === "GET";
  if (!read && request.method !== "POST") return reply({ error: "method_not_allowed" }, 405);
  const secret = Deno.env.get(read ? "BUSINESS_ALERTS_READ_KEY" : "BUSINESS_ALERTS_INGEST_KEY") ?? "";
  if (!allowed(request.headers.get("x-business-alerts-key") ?? "", secret)) {
    return reply({ error: "unauthorized" }, 401);
  }

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return reply({ error: "storage_unavailable" }, 503);

  function database(path: string, init: RequestInit = {}) {
    return fetch(url + "/rest/v1/" + path, {
      ...init,
      headers: {
        apikey: serviceKey!, authorization: "Bearer " + serviceKey,
        "content-type": "application/json", ...init.headers,
      },
      signal: AbortSignal.timeout(5_000),
    });
  }

  try {
    if (read) {
      const response = await database(TABLE + "?select=" + FIELDS + "&order=created_at.desc&limit=25");
      if (!response.ok) return reply({ error: "storage_unavailable" }, 502);
      return reply({ alerts: await response.json() });
    }

    const raw = await request.text();
    if (raw.length > 4_000) return reply({ error: "payload_too_large" }, 413);
    let input;
    try { input = JSON.parse(raw); } catch { return reply({ error: "invalid_event" }, 400); }
    const { kind } = input ?? {};
    const event_key = line(input?.event_key, 160);
    const source = line(input?.source, 60);
    const summary = line(input?.summary, 240);
    const next_step = line(input?.next_step, 160);
    if (!KINDS.has(kind) || !/^[a-zA-Z0-9:_-]{1,160}$/.test(event_key) || !source || !summary || !next_step) {
      return reply({ error: "invalid_event" }, 400);
    }

    const inserted = await database(TABLE + "?on_conflict=event_key", {
      method: "POST", headers: { prefer: "resolution=ignore-duplicates,return=representation" },
      body: JSON.stringify({ event_key, kind, source, summary, next_step }),
    });
    if (!inserted.ok) return reply({ error: "storage_unavailable" }, 502);
    if (!(await inserted.json()).length) return reply({ log: "duplicate" }, 200);

    let sms_status = "blocked";
    let sms_provider_id = null;
    const optIn = await database("rpc/prephub_audit_owner_sms_allowed", { method: "POST", body: "{}" });
    const account = Deno.env.get("TWILIO_ACCOUNT_SID")?.trim() ?? "";
    const token = Deno.env.get("TWILIO_AUTH_TOKEN")?.trim() ?? "";
    if (optIn.ok && await optIn.json() === true && /^AC[0-9a-f]{32}$/i.test(account) && token) {
      try {
        const provider = await fetch("https://api.twilio.com/2010-04-01/Accounts/" + account + "/Messages.json", {
          method: "POST", signal: AbortSignal.timeout(8_000),
          headers: { authorization: "Basic " + btoa(account + ":" + token) },
          body: new URLSearchParams({ To: OWNER, From: BUSINESS_LINE, Body: source + ": " + summary + "\nNext: " + next_step }),
        });
        const result = await provider.json();
        sms_provider_id = provider.ok && /^SM[0-9a-f]{32}$/i.test(result.sid) ? result.sid : null;
        sms_status = sms_provider_id ? "sent" : "failed";
      } catch { sms_status = "uncertain"; }
    }

    const saved = await database(TABLE + "?event_key=eq." + encodeURIComponent(event_key), {
      method: "PATCH", body: JSON.stringify({ sms_status, sms_provider_id }),
    });
    return reply(saved.ok ? { log: "recorded", sms_status } : { error: "delivery_state_unconfirmed" }, saved.ok ? 201 : 502);
  } catch {
    return reply({ error: "alert_unavailable" }, 502);
  }
});
