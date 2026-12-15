import { createStallWatchHandler } from "./handler.mjs";

async function rpc(name: string, body: Record<string, unknown>) {
  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) throw new Error("storage_not_configured");
  const response = await fetch(`${url}/rest/v1/rpc/${name}`, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(8000),
    headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error("storage_unavailable");
  return response.json();
}

Deno.serve(createStallWatchHandler({ rpc, getEnv: (name: string) => Deno.env.get(name) }));
