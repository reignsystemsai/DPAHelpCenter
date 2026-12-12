const key = process.env.WORKER_LAUNCHER_RENDER_KEY ?? "";
const jwt = process.env.WORKER_LAUNCHER_GATEWAY_JWT ?? "";
if (!/^[A-Za-z0-9_-]{43}$/.test(key) || !/^eyJ[A-Za-z0-9._-]+$/.test(jwt))
  throw new Error("Worker Launcher credentials are unavailable");

const response = await fetch("https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/worker-launcher", {
  method: "POST", redirect: "error", signal: AbortSignal.timeout(22000),
  headers: { "Content-Type": "application/json", authorization: "Bearer " + jwt, "x-worker-launcher-key": key },
  body: JSON.stringify({ mode: "launcher" }),
});
const body = await response.json().catch(() => null);
if (!response.ok || !Number.isInteger(body?.run_id) || body.sent !== 0)
  throw new Error("Worker Launcher run could not be verified (HTTP " + response.status + ")");
console.log(JSON.stringify({ run_id: body.run_id, ticket_id: body.ticket_id, status: body.status }));
