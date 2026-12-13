import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";

const endpoint = "https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/specialist-runner";

export async function runCody(context) {
  const gateway = process.env.WORKER_LAUNCHER_GATEWAY_JWT?.trim();
  const key = process.env.WORKER_LAUNCHER_RENDER_KEY?.trim();
  if (!gateway || !key) throw new Error("Cody's queue credentials are unavailable.");

  async function request(body) {
    const response = await fetch(endpoint, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(18000),
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + gateway, "x-worker-launcher-key": key },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error("Cody's audit endpoint returned HTTP " + response.status + ".");
    return response.json();
  }

  const started = Date.now();
  const run = {
    action: "run_report", run_id: randomUUID(), agent_id: "cody", started_at: new Date(started).toISOString(),
    render_run_id: context?.metadata?.taskRunId,
  };
  await request({ ...run, status: "working" });
  let receipt;
  try {
    const result = await request({ action: "cody_audit" });
    if (result.status !== "completed" || typeof result.ticket_id !== "string" || !Number.isInteger(result.score)) {
      throw new Error("Cody could not verify the hourly audit receipt.");
    }
    receipt = result;
  } finally {
    await request({
      ...run, ticket_id: receipt?.ticket_id, status: receipt ? "completed" : "blocked",
      blocked_reason: receipt ? undefined : "Cody could not verify the hourly audit receipt.",
      finished_at: new Date().toISOString(), render_runtime_ms: Date.now() - started,
      usage: { model: "gpt-4.1-mini", input_tokens: 0, output_tokens: 0, cached_input_tokens: 0 },
    });
  }
  return receipt;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const result = await runCody();
    console.log(JSON.stringify({ agent_id: "cody", ...result }));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
