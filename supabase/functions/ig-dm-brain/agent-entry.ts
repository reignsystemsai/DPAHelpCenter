import { manychatAgentHandler } from "./agent-manychat.ts";

const digest = Deno.env.get("DOT_IG_CALLBACK_SHA256") ?? "";
if (!/^[a-f0-9]{64}$/.test(digest)) {
  throw new Error("Missing or invalid Dot callback digest");
}

const playbook = await Deno.readTextFile(new URL("./agent-playbook.md", import.meta.url));
Deno.serve(manychatAgentHandler(digest, playbook));
