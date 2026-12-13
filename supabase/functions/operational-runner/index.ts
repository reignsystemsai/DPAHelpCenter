const headers = { "Cache-Control": "private, no-store" };
const agents = new Set(["dispatch", "dot", "daisy", "approvals"]);
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

Deno.serve(async (request: Request) => {
  const reply = (body: unknown, status = 200) => Response.json(body, { status, headers });
  if (request.method !== "POST") return reply({ error: "Method not allowed" }, 405);

  const launcherKey = request.headers.get("x-worker-launcher-key") ?? "";
  if (!/^[A-Za-z0-9_-]{43}$/.test(launcherKey)) return reply({ error: "Unauthorized" }, 401);

  try {
    const raw = await request.text();
    if (raw.length > 512) return reply({ error: "Invalid request" }, 400);
    const { agent_id: agent, ticket_id: ticket } = JSON.parse(raw);
    if (!agents.has(agent) || (ticket != null && (typeof ticket !== "string" || !uuid.test(ticket)))) {
      return reply({ error: "Invalid request" }, 400);
    }
    const url = Deno.env.get("SUPABASE_URL");
    const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !key) return reply({ error: "Worker database unavailable" }, 503);
    const response = await fetch(url + "/rest/v1/rpc/doug_render_operational_agent", {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(12000),
      headers: { "Content-Type": "application/json", apikey: key, authorization: "Bearer " + key },
      body: JSON.stringify({ p_key: launcherKey, p_agent: agent, p_ticket_id: ticket ?? null }),
    });
    if (!response.ok) return reply({ error: "Worker database unavailable" }, 503);
    const outcome = await response.json();
    return outcome ? reply(outcome) : reply({ error: "Unauthorized" }, 401);
  } catch {
    return reply({ error: "Operational runner unavailable" }, 503);
  }
});
