import "jsr:@supabase/functions-js/edge-runtime.d.ts";

function reply(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

Deno.serve(async (request) => {
  if (request.method !== "GET") return reply({ error: "Method not allowed." }, 405);
  const key = request.headers.get("x-lifestyle-daisy-key") ?? "";
  const proof = request.headers.get("x-lifestyle-session-proof") ?? "";
  const verification = request.headers.get("x-agents-verification") ?? "";
  const credential = /^[A-Za-z0-9_-]{43}$/;
  if (verification ? !/^[0-9a-f]{64}$/.test(verification) : !credential.test(key) || !credential.test(proof)) return reply({ error: "Sign in required." }, 401);

  try {
    if (!verification) {
      const verified = await fetch("https://lifestylesix.com/api/internal/daisy-session", {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(4000),
        headers: { "x-lifestyle-daisy-key": key, "x-lifestyle-session-proof": proof },
      });
      if (verified.status !== 204) return reply({ error: "Sign in required." }, 401);
    }

    const base = Deno.env.get("SUPABASE_URL");
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!base || !service) return reply({ error: "Agent status is unavailable." }, 503);

    const rpc = verification ? "lifestyle_agents_verification_feed" : "lifestyle_agents_owner_feed";
    const upstream = await fetch(base + "/rest/v1/rpc/" + rpc, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(5000),
      headers: { apikey: service, Authorization: "Bearer " + service, "Content-Type": "application/json" },
      body: JSON.stringify(verification ? { p_token: verification } : {}),
    });
    if (!upstream.ok) {
      console.warn("Agents status database HTTP", upstream.status);
      return reply({ error: "Agent status is unavailable." }, 503);
    }
    const payload = await upstream.json();
    if (!Array.isArray(payload?.agents)) return reply({ error: "Sign in required." }, 401);
    return reply(payload);
  } catch (error) {
    console.warn("Agents status request failed", error instanceof Error ? error.name : "UnknownError");
    return reply({ error: "Agent status is unavailable." }, 503);
  }
});
