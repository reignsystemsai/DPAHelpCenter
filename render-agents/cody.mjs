import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { runSpecialist, specialist } from "./specialists.mjs";
import { reignAgentKey } from "./reign-routing.mjs";

const watch = process.argv[2] === "watch";
const stop = new AbortController();
process.on("SIGTERM", () => stop.abort());
process.on("SIGINT", () => stop.abort());

async function poll(event, operation) {
  do {
    const started = Date.now();
    try {
      const result = await operation();
      console.log(JSON.stringify({ agent_id: "reign", event, ...result }));
    } catch (error) {
      console.error(JSON.stringify({ agent_id: "reign", event, error: error.message }));
      if (!watch) process.exitCode = 1;
    }
    if (watch && !stop.signal.aborted) {
      await sleep(Math.max(0, 45_000 - (Date.now() - started)), undefined, { signal: stop.signal }).catch(error => {
        if (error.name !== "AbortError") throw error;
      });
    }
  } while (watch && !stop.signal.aborted);
}

console.log(JSON.stringify({ agent_id: "reign", event: "worker_started" }));
await Promise.all([
  poll("assigned_jobs", () => runSpecialist({ metadata: { taskRunId: "reign-" + randomUUID() } }, reignAgentKey)),
  poll("manychat_dot_sweep", () => specialist({ action: "cody_audit" })),
]);
