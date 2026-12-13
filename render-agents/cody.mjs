import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import { runSpecialist } from "./specialists.mjs";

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
      throw new Error("Cody could not verify the audit receipt.");
    }
    receipt = result;
  } finally {
    await request({
      ...run, ticket_id: receipt?.ticket_id, status: receipt ? "completed" : "blocked",
      blocked_reason: receipt ? undefined : "Cody could not verify the audit receipt.",
      finished_at: new Date().toISOString(), render_runtime_ms: Date.now() - started,
      usage: { model: "gpt-4.1-mini", input_tokens: 0, output_tokens: 0, cached_input_tokens: 0 },
    });
  }
  return receipt;
}

// Always-on mode: check the 45-second sweep every minute; report once per 10-minute window.
export async function watchCody() {
  const gateway = process.env.WORKER_LAUNCHER_GATEWAY_JWT?.trim();
  const key = process.env.WORKER_LAUNCHER_RENDER_KEY?.trim();
  if (!gateway || !key) throw new Error("Cody's queue credentials are unavailable.");
  let stop = false;
  process.on("SIGTERM", () => { stop = true; });
  let lastWindow = "";
  let jobRunning = false;
  console.log("Cody is on: runs the ManyChat sweep every 45s, ManyChat report every 10 minutes.");
  while (!stop) {
    try {
      const response = await fetch(endpoint, {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(30000),
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + gateway, "x-worker-launcher-key": key },
        body: JSON.stringify({ action: "cody_audit" }),
      });
      if (!response.ok) throw new Error("Cody's audit endpoint returned HTTP " + response.status + ".");
      const result = await response.json();
      const sweep = result.sweep ?? {};
      if (sweep.sweep_ok === false) {
        console.error(JSON.stringify({ agent_id: "cody", alert: "45-second sweep stalled", last_success: sweep.last_success }));
      }
      if (result.window_ending && result.window_ending !== lastWindow) {
        lastWindow = result.window_ending;
        await runCody({ metadata: {} }).catch((error) => console.error(error.message));
        console.log(JSON.stringify({ agent_id: "cody", window_ending: result.window_ending, score: result.score,
          sweep_ok: sweep.sweep_ok, report: result.report }));
      }
    } catch (error) {
      console.error(error.message);
    }
    // Jobs Helix assigned to Cody: claim and do them here, on Cody's own worker.
    // Jobs run alongside the sweep (a coding job can take many minutes), one job at a time.
    if (process.env.OPENAI_API_KEY && !jobRunning) {
      jobRunning = true;
      runSpecialist({ metadata: { taskRunId: "cody-" + randomUUID() } }, "cody")
        .then((job) => {
          if (job.status !== "idle" && job.status !== "off") {
            console.log(JSON.stringify({ agent_id: "cody", job: job.ticket_id, status: job.status }));
          }
        })
        .catch((error) => console.error("Cody job: " + error.message))
        .finally(() => { jobRunning = false; });
    }
    await new Promise((resolve) => setTimeout(resolve, 45000));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href && process.argv[2] === "watch") {
  await watchCody();
} else if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const result = await runCody();
    console.log(JSON.stringify({ agent_id: "cody", ...result }));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
