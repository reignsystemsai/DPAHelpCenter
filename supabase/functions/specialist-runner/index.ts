const headers = { "Cache-Control": "private, no-store" };

Deno.serve(async (request: Request) => {
  const reply = (body: unknown, status = 200) => Response.json(body, { status, headers });
  if (request.method !== "POST") return reply({ error: "Method not allowed" }, 405);

  const launcherKey = request.headers.get("x-worker-launcher-key") ?? "";
  if (!/^[A-Za-z0-9_-]{43}$/.test(launcherKey)) return reply({ error: "Unauthorized" }, 401);

  try {
    const raw = await request.text();
    if (raw.length > 105_000) return reply({ error: "Invalid request" }, 400);
    const { action, ...data } = JSON.parse(raw);
    const browser = ["browse_enqueue", "browse_claim", "browse_finish"].includes(action);
    const reign = action === "reign_stall_watch";
    const renderWatch = ["render_watch_observe", "render_watch_events", "render_watch_claim", "render_watch_finish"].includes(action);
    if ((raw.length > (action === "browse_finish" ? 105_000 : renderWatch ? 32_000 : 17_000)) || (!browser && !renderWatch && !reign && !["claim", "finish", "audit_claim", "audit_finish", "dispatch", "run_report", "atlas_claim", "cody_audit", "millie_audit", "route_pending", "route_assign", "route_split", "daisy_pending", "daisy_done", "cody_reset_test"].includes(action))) {
      return reply({ error: "Invalid request" }, 400);
    }
    const url = Deno.env.get("SUPABASE_URL");
    const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !key) return reply({ error: "Worker database unavailable" }, 503);
    const atlas = action === "atlas_claim";
    const reset = action === "cody_reset_test";
    const cody = action === "cody_audit";
    const millie = action === "millie_audit";
    const route = ["route_pending", "route_assign", "daisy_pending", "daisy_done"].includes(action);
    const split = action === "route_split";
    const rpc = reign ? "doug_reign_stall_watch" : renderWatch ? "doug_render_watch" : browser ? "doug_browser_runner" : reset ? "doug_cody_reset_test_thread" : atlas ? "doug_render_atlas_claim" : cody ? "doug_render_cody_hourly"
      : millie ? "doug_millie_audit" : split ? "doug_helix_split" : route ? "doug_helix_router" : "doug_specialist_runner";
    const parameters = atlas
      ? { p_key: launcherKey, p_id: data.ticket_id ?? null }
      : millie ? { p_key: launcherKey, p_end: data.window_end }
      : cody || reign ? { p_key: launcherKey } : split || reset ? { p_key: launcherKey, p_data: data }
      : { p_key: launcherKey, p_action: action, p_data: data };
    const response = await fetch(url + "/rest/v1/rpc/" + rpc, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(12000),
      headers: { "Content-Type": "application/json", apikey: key, authorization: "Bearer " + key },
      body: JSON.stringify(parameters),
    });
    if (!response.ok) return reply({ error: "Worker database unavailable" }, 503);
    const outcome = await response.json();
    return outcome ? reply(outcome) : reply({ error: "Unauthorized or expired lease" }, 409);
  } catch {
    return reply({ error: "Specialist runner unavailable" }, 503);
  }
});
