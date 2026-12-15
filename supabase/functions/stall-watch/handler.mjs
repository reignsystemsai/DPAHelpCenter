const MAX_PAYLOAD_BYTES = 8192;
const TYPES = new Set(["draft", "stuck", "approval", "question", "error", "quiet"]);
const HOSTS = { Claude: "claude.ai", ChatGPT: "chatgpt.com" };
const OWNER_SMS_URL = "https://helux-ai-workforce.onrender.com/api/v1/manager/owner-sms";
const OWNER_PHONE = "+16892828783";

function readText(value, maxLength, required = true) {
  if (typeof value !== "string" || value.length > maxLength) throw new Error("invalid_payload");
  const text = value.trim();
  if (required && !text) throw new Error("invalid_payload");
  return text;
}

function normalizeEvent(input, now) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("invalid_payload");
  const { event, site, type, escalate, minutes } = input;
  if (!["stall_open", "stall_cleared"].includes(event) || !Object.hasOwn(HOSTS, site) || !TYPES.has(type) ||
      typeof escalate !== "boolean" || typeof minutes !== "number" || !Number.isFinite(minutes) ||
      minutes < 0 || minutes > 525600 || (event === "stall_open" && escalate && minutes < 10)) {
    throw new Error("invalid_payload");
  }
  const at = typeof input.at === "number" ? input.at : Date.parse(readText(input.at, 40));
  if (!Number.isFinite(at) || at <= 0 || at > now + 300000) throw new Error("invalid_payload");
  const url = new URL(readText(input.url, 2048));
  if (url.protocol !== "https:" || url.host !== HOSTS[site] || url.username || url.password) {
    throw new Error("invalid_payload");
  }
  return {
    event, site, type, escalate, minutes, url: url.href, at: new Date(at).toISOString(),
    label: readText(input.label, 80), title: readText(input.title, 240), detail: readText(input.detail, 1000, false),
  };
}

function corsFor(request) {
  const origin = request.headers.get("origin");
  if (!origin) return {};
  if (origin !== "https://claude.ai" && origin !== "https://chatgpt.com" &&
      !/^chrome-extension:\/\/[a-p]{32}$/.test(origin)) return null;
  return {
    "access-control-allow-origin": origin,
    "access-control-allow-methods": "POST, OPTIONS",
    "access-control-allow-headers": "authorization, content-type",
    vary: "Origin",
  };
}

async function digest(key) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
  return Array.from(new Uint8Array(hash), (octet) => octet.toString(16).padStart(2, "0")).join("");
}

async function isAuthorized(key, configuredKey, rpc) {
  const presented = await digest(key);
  if (!configuredKey) return await rpc("stall_watch_key_allowed", { p_digest: presented }) === true;
  const expected = await digest(configuredKey);
  let different = 0;
  for (let i = 0; i < expected.length; i++) different |= expected.charCodeAt(i) ^ presented.charCodeAt(i);
  return different === 0;
}

async function sendOwnerText(event, ownerKey, fetcher) {
  try {
    const response = await fetcher(OWNER_SMS_URL, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(10000),
      headers: { "content-type": "application/json", "x-helux-key": ownerKey },
      body: JSON.stringify({
        to: OWNER_PHONE,
        body: `Stall: ${event.site} ${event.label} for 10+ min: ${event.title}`.replace(/\s+/g, " "),
      }),
    });
    if (response.status === 401 || response.status === 422) return { outcome: "failed", sid: null };
    if (!response.ok) return { outcome: "uncertain", sid: null };
    const result = await response.json();
    if (result.ok === true && typeof result.sid === "string" && result.sid) {
      return { outcome: "sent", sid: result.sid };
    }
  } catch {
    // The SMS request may already have been accepted. Never resubmit it.
  }
  return { outcome: "uncertain", sid: null };
}

export function createStallWatchHandler({ rpc, getEnv, fetcher = fetch, now = Date.now }) {
  return async (request) => {
    const cors = corsFor(request);
    const headers = { ...cors, "cache-control": "no-store" };
    const json = (body, status = 200) => Response.json(body, { status, headers });
    if (cors === null) return json({ error: "origin_not_allowed" }, 403);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
    const bearer = /^Bearer ([A-Za-z0-9_-]{43,128})$/i.exec(request.headers.get("authorization") ?? "");
    if (!bearer) return json({ error: "unauthorized" }, 401);

    try {
      if (!await isAuthorized(bearer[1], getEnv("STALL_WATCH_KEY"), rpc)) {
        return json({ error: "unauthorized" }, 401);
      }
      if (Number(request.headers.get("content-length")) > MAX_PAYLOAD_BYTES) {
        return json({ error: "payload_too_large" }, 413);
      }
      const raw = await request.text();
      if (new TextEncoder().encode(raw).length > MAX_PAYLOAD_BYTES) {
        return json({ error: "payload_too_large" }, 413);
      }
      let event;
      try {
        event = normalizeEvent(JSON.parse(raw), now());
      } catch {
        return json({ error: "invalid_payload" }, 400);
      }
      const ownerKey = getEnv("HELUX_API_KEY")?.trim();
      const result = await rpc("stall_watch_apply", { p_event: event, p_can_text: !!ownerKey });
      if (result.sms !== "claimed") return json(result);
      const { outcome, sid } = await sendOwnerText(event, ownerKey, fetcher);
      const recorded = await rpc("stall_watch_sms_finish", { p_id: result.id, p_outcome: outcome, p_sid: sid });
      if (recorded !== true) return json({ ...result, sms: "outcome_not_persisted" }, 502);
      return json({ ...result, sms: outcome }, outcome === "sent" ? 200 : 502);
    } catch {
      return json({ error: "stall_watch_unavailable" }, 503);
    }
  };
}
