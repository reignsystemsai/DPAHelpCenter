const headers = { "Cache-Control": "private, no-store" };

Deno.serve(async (request: Request) => {
  const reply = (body: unknown, status = 200) => Response.json(body, { status, headers });
  if (request.method !== "POST") return reply({ error: "Method not allowed" }, 405);

  const launcherKey = request.headers.get("x-worker-launcher-key") ?? "";
  if (!/^[A-Za-z0-9_-]{43}$/.test(launcherKey)) return reply({ error: "Unauthorized" }, 401);

  try {
    const raw = await request.text();
    if (raw.length > 17000) return reply({ error: "Invalid request" }, 400);
    const { action, ...data } = JSON.parse(raw);
    if (!["claim", "finish", "audit_claim", "audit_finish"].includes(action)) {
      return reply({ error: "Invalid request" }, 400);
    }
    const url = Deno.env.get("SUPABASE_URL");
    const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !key) return reply({ error: "Worker database unavailable" }, 503);
    const response = await fetch(url + "/rest/v1/rpc/doug_specialist_runner", {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(12000),
      headers: { "Content-Type": "application/json", apikey: key, authorization: "Bearer " + key },
      body: JSON.stringify({ p_key: launcherKey, p_action: action, p_data: data }),
    });
    if (!response.ok) return reply({ error: "Worker database unavailable" }, 503);
    const outcome = await response.json();
    return outcome ? reply(outcome) : reply({ error: "Unauthorized or expired lease" }, 409);
  } catch {
    return reply({ error: "Specialist runner unavailable" }, 503);
  }
});
