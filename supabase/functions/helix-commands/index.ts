import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const reply = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
const commandId = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const agentsReport = /^agents\s+report[.!?]*$/i;

Deno.serve(async (request) => {
  if (!["GET", "POST"].includes(request.method)) return reply({ error: "Method not allowed." }, 405);
  const bridge = request.headers.get("x-lifestyle-helix-key") ?? "";
  const key = request.headers.get("x-lifestyle-daisy-key") ?? "";
  const proof = request.headers.get("x-lifestyle-session-proof") ?? "";
  const validKey = /^[A-Za-z0-9_-]{43}$/;
  if (bridge ? !validKey.test(bridge) : !validKey.test(key) || !validKey.test(proof))
    return reply({ error: "Sign in required." }, 401);

  try {
    if (!bridge) {
      const verified = await fetch("https://lifestylesix.com/api/internal/daisy-session", {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(5000),
        headers: { "x-lifestyle-daisy-key": key, "x-lifestyle-session-proof": proof },
      });
      if (verified.status !== 204) return reply({ error: "Sign in required." }, 401);
    }
    const runtimeUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!runtimeUrl || !serviceKey) return reply({ error: "Work queue unavailable." }, 503);

    const submit = request.method === "POST";
    let event: string | undefined;
    let message: string | undefined;
    if (submit) {
      const raw = await request.text();
      if (raw.length > 14000) return reply({ error: "Task is too long." }, 413);
      const body = JSON.parse(raw);
      if (typeof body?.id !== "string" || !commandId.test(body.id) || typeof body.message !== "string" ||
          !body.message.trim() || Array.from(body.message.trim()).length > 2000)
        return reply({ error: "Enter a work task of up to 2,000 characters." }, 400);
      event = "helix:" + body.id;
      message = body.message.trim();
    }
    const report = message !== undefined && agentsReport.test(message);
    const rpc = bridge ? "doug_helix_lifestyle_bridge"
      : report ? "doug_helix_agents_report"
      : submit ? "doug_helix_enqueue" : "doug_helix_commands";
    const args = bridge ? { p_key: bridge, p_event: event, p_request: report ? "agents report" : message }
      : submit && !report ? { p_source: "lifestyle", p_event: event, p_request: message } : {};
    const upstream = await fetch(runtimeUrl + "/rest/v1/rpc/" + rpc, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(8000),
      headers: { apikey: serviceKey, Authorization: "Bearer " + serviceKey, "Content-Type": "application/json" },
      body: JSON.stringify(args),
    });
    if (!upstream.ok) return reply({ error: "Work queue unavailable." }, 503);
    const payload = await upstream.json();
    if (bridge && payload?.allowed !== true) return reply({ error: "Sign in required." }, 401);
    const result = bridge ? payload.result : payload;
    if (report || (bridge && typeof result?.report === "string")) {
      const confirmation = bridge ? result?.report : result;
      if (typeof confirmation !== "string" || !confirmation.trim())
        return reply({ error: "Helix couldn’t read the agents report." }, 503);
      return reply({ confirmation });
    }
    return submit
      ? reply({ ticket: result, confirmation: "Got it, queued: " + result.request }, result.created ? 201 : 200)
      : reply({ tickets: result });
  } catch {
    return reply({ error: "Helix couldn’t reach the work queue." }, 503);
  }
});
