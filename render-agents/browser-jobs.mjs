export function browserJobs({ url, agentKey, controlKey, queue, sms, request = fetch }) {
  const base = new URL(url);
  if (!["http:", "https:"].includes(base.protocol) || base.username || base.password ||
      base.pathname !== "/" || base.search || base.hash || agentKey.length < 32 || controlKey.length < 32) {
    throw new Error("Invalid private browser service configuration.");
  }
  const endpoint = new URL("/v1/helix/jobs", base);
  return async function browse() {
    const job = await queue({ action: "browse_claim" });
    if (job.status === "notify") {
      await sms(job.ticket_id);
      return;
    }
    if (job.status !== "ready") return;
    const { ticket_id, lease_id, step_id, goal, answer, action, proof, checkpoint } = job;
    const finish = (status, result, nextCheckpoint) => queue({
      action: "browse_finish", ticket_id, lease_id, status, result, checkpoint: nextCheckpoint,
    });
    let response;
    try {
      response = await request(endpoint, {
        method: "POST",
        redirect: "error",
        headers: {
          "Content-Type": "application/json",
          "X-Browser-Agent": "helix",
          authorization: "Bearer " + agentKey,
          "X-Browser-Control-Key": controlKey,
        },
        body: JSON.stringify({ jobId: ticket_id, stepId: step_id, lease: lease_id, goal, answer, action, proof, checkpoint }),
        signal: AbortSignal.timeout(145_000),
      });
    } catch {
      // The same step ID is reused so an uncertain HTTP result cannot submit twice.
      await finish("retry");
      return;
    }
    if (response.status === 429 || response.status === 503) {
      await finish("retry");
      return;
    }
    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      const message = response.status === 410 && typeof error.error === "string"
        ? error.error
        : action === "approve"
          ? "The browser could not confirm the submission. Check PrepHub before retrying."
          : "The private browser could not continue this job.";
      await finish("blocked", message);
      return;
    }
    const outcome = await response.json();
    if (!["complete","continue","question","approval","blocked","owner_review","cancelled"].includes(outcome.status) ||
        typeof outcome.result !== "string") {
      await finish("blocked", "The private browser returned an invalid job result.");
      return;
    }
    const recorded = await finish(outcome.status, outcome.result, outcome.checkpoint);
    if (recorded.status === "recorded") {
      console.log(JSON.stringify({ event: "helix_browser_job_result", ticket_id, status: outcome.status,
        action, checkpointSaved: Boolean(outcome.checkpoint) }));
    }
  };
}
