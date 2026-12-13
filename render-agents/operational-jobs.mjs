import { randomUUID } from "node:crypto";
import { task } from "@renderinc/sdk/workflows";

const origin = "https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/";
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const usage = { model: "gpt-4.1-mini", input_tokens: 0, output_tokens: 0, cached_input_tokens: 0 };

async function callRunner(route, data) {
  const response = await fetch(origin + route, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(18000),
    headers: {
      "Content-Type": "application/json",
      authorization: "Bearer " + process.env.WORKER_LAUNCHER_GATEWAY_JWT,
      "x-worker-launcher-key": process.env.WORKER_LAUNCHER_RENDER_KEY,
    },
    body: JSON.stringify(data),
  });
  if (!response.ok) throw new Error("The worker queue returned HTTP " + response.status);
  return response.json();
}

async function runOperationalJob(context, agentId, ticketId) {
  if (ticketId != null && (typeof ticketId !== "string" || !uuid.test(ticketId))) {
    throw new Error("The ticket ID is invalid.");
  }
  if (!process.env.WORKER_LAUNCHER_GATEWAY_JWT || !process.env.WORKER_LAUNCHER_RENDER_KEY) {
    throw new Error("The worker queue credentials are unavailable.");
  }

  const startedAt = Date.now();
  const report = {
    action: "run_report",
    agent_id: agentId,
    ticket_id: ticketId,
    run_id: randomUUID(),
    render_run_id: context.metadata?.taskRunId,
    started_at: new Date(startedAt).toISOString(),
  };
  await callRunner("specialist-runner", { ...report, status: "working" });
  let outcome;
  let blockedReason;
  try {
    outcome = await callRunner("operational-runner", { agent_id: agentId, ticket_id: ticketId });
    if (!["completed", "blocked", "idle", "off"].includes(outcome.status)) {
      throw new Error("The worker queue returned an invalid result.");
    }
    if (outcome.status === "blocked") {
      blockedReason = outcome.summary || "The worker queue reported a blocker.";
    } else if (outcome.status === "off") {
      blockedReason = "The operational runner is disabled.";
    } else if (outcome.status === "idle" && ticketId) {
      blockedReason = "This Render run did not claim the assigned ticket.";
    }
  } catch (error) {
    blockedReason = "I could not verify the queue status.";
    throw error;
  } finally {
    const finishedAt = Date.now();
    await callRunner("specialist-runner", {
      ...report,
      ticket_id: outcome?.ticket_id ?? ticketId,
      status: blockedReason ? "blocked" : "completed",
      blocked_reason: blockedReason,
      finished_at: new Date(finishedAt).toISOString(),
      render_runtime_ms: finishedAt - startedAt,
      usage,
    });
  }
  return outcome;
}

const jobAgents = new Map([
  ["dot", "dot"],
  ["gatekeeper", "approvals"],
  ["daisy", "daisy"],
]);
const jobName = process.argv[2];
const agentId = jobAgents.get(jobName);
if (!agentId) throw new Error("The selected agent has no operational Render task.");

task(
  { name: jobName, retry: { maxRetries: 0 }, timeoutSeconds: 120 },
  (context, ticketId) => runOperationalJob(context, agentId, ticketId),
);
