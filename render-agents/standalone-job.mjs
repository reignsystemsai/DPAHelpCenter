import { task } from "@renderinc/sdk/workflows";
import { runAtlas } from "./atlas.mjs";
import { runSpecialist } from "./specialists.mjs";

const agent = process.argv[2];
const specialists = ["forge", "quill", "aria", "sterling", "maverick", "echo", "reel", "barry-school"];
if (!["atlas", "mr-auditor", ...specialists].includes(agent)) {
  throw new Error("The selected agent has no standalone Render task.");
}

const timeoutSeconds = agent === "atlas" ? 480 : agent === "mr-auditor" ? 120 : 240;
task(
  { name: agent, retry: { maxRetries: 0 }, timeoutSeconds },
  agent === "atlas" ? runAtlas : (context, ticketId) => runSpecialist(context, agent, ticketId),
);
