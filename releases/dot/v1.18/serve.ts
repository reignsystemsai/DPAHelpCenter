import { sweep } from "./sweep.ts";
import { manychatAgentHandler } from "./agent-manychat.ts";
import playbook from "./playbook.generated.ts";

const callbackDigest = Deno.env.get("DOT_CALLBACK_SHA256") ?? "";
if (!/^[a-f0-9]{64}$/.test(callbackDigest)) {
  throw new Error("Missing or invalid IG_DM_CALLBACK_SHA256");
}

const inbound = /^[a-f0-9]{64}$/.test(callbackDigest)
  ? manychatAgentHandler(callbackDigest, playbook)
  : () => Response.json({ error: "missing_configuration" }, { status: 503 });
Deno.serve((request) => {
  if (new URL(request.url).pathname.endsWith("/sweep")) {
    if (request.method !== "POST") return Response.json({ error: "method_not_allowed" }, { status: 405 });
    return sweep(request, playbook);
  }
  return inbound(request);
});
