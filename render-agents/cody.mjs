import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { runSpecialist } from "./specialists.mjs";

const watch = process.argv[2] === "watch";
const stop = new AbortController();
process.on("SIGTERM", () => stop.abort());

do {
  try {
    const result = await runSpecialist({ metadata: { taskRunId: "cody-" + randomUUID() } }, "cody");
    console.log(JSON.stringify({ agent_id: "cody", ...result }));
  } catch (error) {
    console.error(error.message);
    if (!watch) process.exitCode = 1;
  }
  if (watch && !stop.signal.aborted) {
    await sleep(45000, undefined, { signal: stop.signal }).catch((error) => {
      if (error.name !== "AbortError") throw error;
    });
  }
} while (watch && !stop.signal.aborted);
