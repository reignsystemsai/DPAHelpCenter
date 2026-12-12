import { manychatAgentHandler } from "./agent-manychat.ts";
import playbook from "./playbook.generated.ts";

const callbackDigest = Deno.env.get("IG_DM_CALLBACK_SHA256") ?? "";
if (!/^[a-f0-9]{64}$/.test(callbackDigest)) {
  throw new Error("Missing or invalid IG_DM_CALLBACK_SHA256");
}

Deno.serve(manychatAgentHandler(callbackDigest, playbook));
