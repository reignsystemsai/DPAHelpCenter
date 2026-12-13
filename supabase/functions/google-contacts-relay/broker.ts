const siteBroker = "https://lifestylesix.com/api/internal/google-contacts-sync";
const siteManager = "https://lifestylesix.com/manager";
const callback = "https://lifestylesix.com/api/google-contacts/callback";
const tokenUrl = "https://oauth2.googleapis.com/token";
const userInfoUrl = "https://openidconnect.googleapis.com/v1/userinfo";
const peopleUrl = "https://people.googleapis.com/v1/people/me/connections";
const contactsScope = "https://www.googleapis.com/auth/contacts.readonly";
const tokenErrors = new Set(["invalid_grant", "invalid_client", "redirect_uri_mismatch", "invalid_scope", "unauthorized_client"]);

function apiUrl(path: string) {
  const base = Deno.env.get("SUPABASE_URL");
  if (!base) throw Error("storage");
  return base + path;
}

async function brokerKey() {
  const role = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!role) throw Error("storage");
  const result = await fetch(apiUrl("/rest/v1/rpc/prephub_contacts_broker_key"), {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(5000),
    headers: { Authorization: "Bearer " + role, apikey: role, "Content-Type": "application/json" }, body: "{}",
  });
  if (!result.ok) throw Error("storage");
  const key = await result.json();
  if (typeof key !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(key)) throw Error("storage");
  return key;
}

async function siteCall(key: string, action: Record<string, unknown>) {
  try {
    const response = await fetch(siteBroker, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(12000),
      headers: { "Content-Type": "application/json", "x-contacts-sync-key": key },
      body: JSON.stringify(action),
    });
    const body = await response.json();
    if (!body || typeof body.status !== "string") throw Error("storage");
    return body;
  } catch { throw Error("storage"); }
}

async function exchange(clientId: string, clientSecret: string, payload: Record<string, string>) {
  if (typeof clientId !== "string" || !/^[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(clientId) ||
      typeof clientSecret !== "string" || !clientSecret || clientSecret.length > 256) throw Error("invalid_client");
  let response;
  try {
    response = await fetch(tokenUrl, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(12000),
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams({ ...payload, client_id: clientId, client_secret: clientSecret }).toString(),
    });
  } catch { throw Error("token_network"); }
  const token = await response.json().catch(() => null);
  if (!response.ok || typeof token?.access_token !== "string")
    throw Error(tokenErrors.has(token?.error) ? token.error : "token_exchange");
  return token;
}

function verifiedEmail(identity: { email?: string; email_verified?: boolean | string } | null, owner: string) {
  return typeof identity?.email === "string" && identity.email.toLowerCase() === owner &&
    (identity.email_verified === true || identity.email_verified === "true");
}

async function identify(token: { id_token?: string; access_token: string }, grant: Record<string, string>) {
  if (typeof token.id_token === "string") {
    try {
      const parts = token.id_token.split(".");
      if (parts.length !== 3) return false;
      const payload = parts[1].replaceAll("-", "+").replaceAll("_", "/");
      const claims = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(payload), c => c.charCodeAt(0))));
      if (!["https://accounts.google.com", "accounts.google.com"].includes(claims.iss) ||
          claims.aud !== grant.client_id || (claims.azp && claims.azp !== grant.client_id) ||
          claims.nonce !== grant.nonce || !Number.isFinite(claims.exp) || claims.exp * 1000 <= Date.now()) return false;
      // This token came directly from Google over HTTPS with authenticated client
      // exchange and never passed through the browser.
      if (typeof claims.email === "string") return verifiedEmail(claims, grant.owner_email);
    } catch { return false; }
  }
  const response = await fetch(userInfoUrl, {
    headers: { Authorization: "Bearer " + token.access_token }, redirect: "error", signal: AbortSignal.timeout(10000),
  });
  return response.ok && verifiedEmail(await response.json(), grant.owner_email);
}

async function notifyImport(key: string, generation: string, count: number) {
  try {
    const receipt = await fetch(apiUrl("/functions/v1/doug-business-alerts"), {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(8500),
      headers: { "Content-Type": "application/json", "x-contacts-sync-key": key },
      body: JSON.stringify({ action: "contacts_imported", count }),
    });
    if (receipt.ok && (await receipt.json()).sms_status === "sent")
      await siteCall(key, { action: "mark_notice", generation });
  } catch { /* The daily audit can retry the same idempotent event. */ }
}

export async function synchronize(key: string, force: boolean, existingAccess?: string) {
  const claim = await siteCall(key, { action: "claim_sync", force, useExistingAccess: !!existingAccess });
  if (claim.status !== "claimed") return { status: claim.status };
  const generation = claim.generation;
  try {
    const access = existingAccess ?? (await exchange(claim.client_id, claim.client_secret, {
      grant_type: "refresh_token", refresh_token: claim.refreshToken,
    })).access_token;
    let cursor = claim.cursor;
    let pageToken = "";
    do {
      const url = new URL(peopleUrl);
      url.search = new URLSearchParams({
        personFields: "metadata,names,phoneNumbers,emailAddresses", sources: "READ_SOURCE_TYPE_CONTACT",
        pageSize: "200", requestSyncToken: "true",
      });
      if (cursor) url.searchParams.set("syncToken", cursor);
      if (pageToken) url.searchParams.set("pageToken", pageToken);
      const response = await fetch(url, {
        headers: { Authorization: "Bearer " + access }, redirect: "error", signal: AbortSignal.timeout(12000),
      });
      if (response.status === 410 && cursor) { cursor = null; pageToken = ""; continue; }
      if (!response.ok) throw Error(response.status === 401 ? "reconnect_required" : "sync_failed");
      const page = await response.json();
      const applied = await siteCall(key, { action: "apply_page", generation, contacts: page.connections ?? [] });
      if (applied.status !== "page_applied") throw Error("storage");
      pageToken = page.nextPageToken || "";
      if (!pageToken) {
        if (typeof page.nextSyncToken !== "string") throw Error("sync_failed");
        const saved = await siteCall(key, { action: "finish_sync", generation, cursor: page.nextSyncToken, full: !cursor });
        if (saved.status !== "synced") throw Error("storage");
        if (saved.notify) await notifyImport(key, generation, saved.count);
        return { status: "synced", count: saved.count };
      }
    } while (true);
  } catch (error) {
    return { status: error instanceof Error && ["invalid_grant", "reconnect_required"].includes(error.message) ? "reconnect_required" : "sync_failed" };
  } finally {
    await siteCall(key, { action: "release_sync", generation }).catch(() => {});
  }
}

function redirect(status: string) {
  return new Response(null, { status: 303, headers: {
    Location: siteManager + "?contacts=" + status + "#google-contacts",
    "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer",
  } });
}

export async function handleHandoff(handoff: string) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(handoff)) return redirect("session");
  let saved = false;
  try {
    const key = await brokerKey();
    const grant = await siteCall(key, { action: "claim_handoff", handoff });
    if (grant.status !== "claimed") return redirect("session");
    if (grant.flow === "sync") {
      const result = await synchronize(key, true);
      return redirect(result.status === "synced" ? "connected" :
        result.status === "reconnect_required" ? "refresh" : "import");
    }
    let token;
    try {
      token = await exchange(grant.client_id, grant.client_secret, {
        grant_type: "authorization_code", code: grant.code, redirect_uri: callback, code_verifier: grant.verifier,
      });
    } catch (error) {
      const outcomes: Record<string, string> = {
        invalid_grant: "grant", invalid_client: "client", unauthorized_client: "client",
        invalid_scope: "permission", redirect_uri_mismatch: "redirect", token_network: "network",
      };
      return redirect(error instanceof Error && Object.hasOwn(outcomes, error.message) ? outcomes[error.message] : "token");
    }
    if (!String(token.scope ?? "").split(/\s+/).includes(contactsScope)) return redirect("permission");
    if (!await identify(token, grant)) return redirect("account");
    const store = await siteCall(key, { action: "save_oauth", handoff, refreshToken: token.refresh_token });
    if (store.status !== "stored") return redirect(store.status === "refresh_required" ? "refresh" : "storage");
    saved = true;
    const result = await synchronize(key, true, token.access_token);
    return redirect(result.status === "synced" ? "connected" : "import");
  } catch {
    return redirect(saved ? "import" : "storage");
  }
}

export async function diagnoseBroker(key: string) {
  const client = await siteCall(key, { action: "client_config" });
  if (client.status !== "configured") return { status: client.status };
  try {
    await exchange(client.client_id, client.client_secret, {
      grant_type: "authorization_code", code: "broker-diagnostic-" + crypto.randomUUID(),
      code_verifier: "a".repeat(43), redirect_uri: callback,
    });
    return { status: "diagnostic", token_outcome: "unexpected_token_response" };
  } catch (error) {
    const outcome = error instanceof Error ? error.message : "token_exchange";
    return { status: "diagnostic", token_outcome: tokenErrors.has(outcome) || outcome === "token_network" ? outcome : "token_exchange" };
  }
}
