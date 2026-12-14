const allowedActions = new Set(["conversation_history", "conversation_reply", "conversation_dispatch"]);

Deno.serve(async (request) => {
  const reply = (body: unknown, status = 200) =>
    Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
  if (request.method !== "POST") return reply({ error: "Method not allowed" }, 405);
  const workerKey = request.headers.get("x-worker-launcher-key") ?? "";
  if (!/^[A-Za-z0-9_-]{43}$/.test(workerKey)) return reply({ error: "Unauthorized" }, 401);
  try {
    const raw = await request.text();
    if (raw.length > 9000) return reply({ error: "Invalid request" }, 400);
    const { action, ...data } = JSON.parse(raw);
    if (!allowedActions.has(action)) return reply({ error: "Invalid request" }, 400);

    const url = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !serviceKey) return reply({ error: "Conversation unavailable" }, 503);
    const upstream = await fetch(url + "/rest/v1/rpc/doug_helix_conversation", {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(8000),
      headers: {
        "content-type": "application/json",
        apikey: serviceKey,
        authorization: "Bearer " + serviceKey,
      },
      body: JSON.stringify({ p_key: workerKey, p_action: action, p_data: data }),
    });
    if (!upstream.ok) return reply({ error: "Conversation unavailable" }, 503);
    const result = await upstream.json();
    return result ? reply(result) : reply({ error: "Unauthorized" }, 401);
  } catch {
    return reply({ error: "Conversation unavailable" }, 503);
  }
});
