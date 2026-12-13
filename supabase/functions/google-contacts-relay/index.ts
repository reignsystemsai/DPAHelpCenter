import { diagnoseBroker, handleHandoff, synchronize } from "./broker.ts";

const tokenUrl = "https://oauth2.googleapis.com/token";
const userInfoUrl = "https://openidconnect.googleapis.com/v1/userinfo";
const contactsUrl = "https://people.googleapis.com/v1/people/me/connections";
const redirectUri = "https://lifestylesix.com/api/google-contacts/callback";
const providerErrors = new Set([
  "invalid_client", "invalid_grant", "invalid_request", "invalid_scope",
  "redirect_uri_mismatch", "unauthorized_client", "unsupported_grant_type",
]);

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

function boundedString(value: unknown, length: number): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= length;
}

async function authenticate(key: string) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(key)) return false;
  const base = Deno.env.get("SUPABASE_URL");
  const role = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!base || !role) return false;
  const response = await fetch(base + "/rest/v1/rpc/prephub_contacts_notice_key_allowed", {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(5000),
    headers: { Authorization: "Bearer " + role, apikey: role, "Content-Type": "application/json" },
    body: JSON.stringify({ p_key: key }),
  });
  return response.ok && await response.json() === true;
}

function googleTokenRequest(input: unknown) {
  if (!boundedString(input, 8000)) return null;
  const source = new URLSearchParams(input);
  const id = source.get("client_id");
  const secret = source.get("client_secret");
  if (!id || !/^[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(id) ||
      !boundedString(secret, 256)) return null;
  const grant = source.get("grant_type");
  const form = new URLSearchParams({ client_id: id, client_secret: secret });
  if (grant === "authorization_code") {
    const code = source.get("code");
    const verifier = source.get("code_verifier");
    if (source.get("redirect_uri") !== redirectUri || !boundedString(code, 2048) ||
        !verifier || !/^[A-Za-z0-9_-]{43}$/.test(verifier)) return null;
    form.set("redirect_uri", redirectUri);
    form.set("code", code);
    form.set("code_verifier", verifier);
  } else if (grant === "refresh_token") {
    const refresh = source.get("refresh_token");
    if (!boundedString(refresh, 4096)) return null;
    form.set("refresh_token", refresh);
  } else return null;
  form.set("grant_type", grant);
  return form.toString();
}

Deno.serve(async (request) => {
  if (request.method === "GET") return handleHandoff(new URL(request.url).searchParams.get("handoff") ?? "");
  if (request.method !== "POST") return json({ error: "method" }, 405);
  try {
    const key = request.headers.get("x-contacts-sync-key") ?? "";
    if (!await authenticate(key)) return json({ error: "unauthorized" }, 401);
    const raw = await request.text();
    if (raw.length > 12000) return json({ error: "request_too_large" }, 413);
    const payload = JSON.parse(raw);
    if (payload?.action === "diagnose_broker") return json(await diagnoseBroker(key));
    if (payload?.action === "sync") {
      const result = await synchronize(key, payload.force === true);
      return json(result, ["sync_failed", "reconnect_required"].includes(result.status) ? 502 : 200);
    }
    if (payload?.action === "token") {
      const form = googleTokenRequest(payload.form);
      if (!form) return json({ error: "invalid_request" }, 400);
      const response = await fetch(tokenUrl, {
        method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
        body: form, redirect: "error", signal: AbortSignal.timeout(10000),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok || typeof body?.access_token !== "string") {
        return json({ error: providerErrors.has(body?.error) ? body.error : "token_response" }, response.ok ? 502 : response.status);
      }
      const { access_token, refresh_token, id_token, scope } = body;
      return json({ access_token, refresh_token, id_token, scope });
    }
    if (payload?.action !== "userinfo" && payload?.action !== "people") return json({ error: "invalid_request" }, 400);
    if (!boundedString(payload.accessToken, 4096) || !/^[!-~]+$/.test(payload.accessToken))
      return json({ error: "invalid_request" }, 400);
    let destination = new URL(userInfoUrl);
    if (payload.action === "people") {
      destination = new URL(contactsUrl);
      destination.search = new URLSearchParams({
        personFields: "metadata,names,phoneNumbers,emailAddresses", sources: "READ_SOURCE_TYPE_CONTACT",
        pageSize: "200", requestSyncToken: "true",
      });
      for (const field of ["pageToken", "syncToken"]) {
        const value = payload[field];
        if (value == null) continue;
        if (!boundedString(value, 4096)) return json({ error: "invalid_request" }, 400);
        destination.searchParams.set(field, value);
      }
    }
    const response = await fetch(destination, {
      headers: { Authorization: "Bearer " + payload.accessToken, Accept: "application/json" },
      redirect: "error", signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) return json({ error: "google_request_failed" }, response.status);
    const body = await response.json();
    if (payload.action === "userinfo") return json({ email: body.email, email_verified: body.email_verified });
    const { connections, nextPageToken, nextSyncToken } = body;
    return json({ connections, nextPageToken, nextSyncToken });
  } catch {
    return json({ error: "token_network" }, 502);
  }
});
