// Takes business email from the owner's own Google script. The script proves who it is with a Google identity
// token, so there is no key to store. The database accepts it only for the Manager owner, from the approved script.
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "cache-control": "private, no-store" } });

async function identity(token: string) {
  if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token) || token.length > 4096) return null;
  const response = await fetch("https://oauth2.googleapis.com/tokeninfo?id_token=" + encodeURIComponent(token), {
    redirect: "error", signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) { await response.body?.cancel(); return null; }
  const claims = await response.json();
  const good = ["https://accounts.google.com", "accounts.google.com"].includes(claims.iss) &&
    typeof claims.email === "string" && claims.email.length < 320 && String(claims.email_verified) === "true" &&
    Number(claims.exp) * 1000 > Date.now() && typeof claims.aud === "string" && claims.aud.length < 200;
  return good ? { aud: claims.aud as string, email: claims.email.toLowerCase() as string } : null;
}

// deno-lint-ignore no-explicit-any
const valid = (t: any) => t && /^[0-9a-f]{8,32}$/.test(t.id) && ["dpa", "ft", "leadleve"].includes(t.box) &&
  Number.isFinite(Date.parse(t.last_at)) && Array.isArray(t.messages) && t.messages.length <= 50;

Deno.serve(async (request) => {
  if (request.method !== "POST") return json({ error: "method" }, 405);
  try {
    const who = await identity((request.headers.get("authorization") ?? "").replace(/^Bearer /, ""));
    if (!who) return json({ error: "unauthorized" }, 401);
    const raw = await request.text();
    if (raw.length > 8_000_000) return json({ error: "too_large" }, 413);
    const threads = JSON.parse(raw)?.threads;
    if (!Array.isArray(threads) || threads.length > 25 || !threads.every(valid)) return json({ error: "invalid" }, 400);
    const role = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const response = await fetch(Deno.env.get("SUPABASE_URL") + "/rest/v1/rpc/mail_ingest", {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(15000),
      headers: { authorization: "Bearer " + role, apikey: role, "content-type": "application/json" },
      // Postgres text cannot hold a null character.
      body: JSON.stringify({ p_aud: who.aud, p_email: who.email, p_threads: threads }).replaceAll("\\u0000", ""),
    });
    if (!response.ok) { console.error("mail_ingest", response.status, (await response.text()).slice(0, 300)); return json({ error: "storage" }, 502); }
    const saved = await response.json();
    return saved < 0 ? json({ status: "waiting_for_approval" }, 403) : json({ saved });
  } catch (error) {
    console.error("mail-ingest", error instanceof Error ? error.message : "failed");
    return json({ error: "failed" }, 500);
  }
});
