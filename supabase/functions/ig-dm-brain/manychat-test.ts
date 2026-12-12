import { createHandler } from "./index.ts";
import playbook from "./playbook.generated.ts";

const TEST_CONTACT = "1410084545";
const TEST_USERNAME = "lavidaricobrownie";

export function manychatTestHandler(expectedDigest: string) {
  return async (request: Request): Promise<Response> => {
    if (request.method !== "POST") {
      return Response.json({ error: "method_not_allowed" }, { status: 405 });
    }

    const secret = request.headers.get("x-ig-dm-secret") ?? "";
    if (!/^[a-f0-9]{64}$/.test(secret)) {
      return Response.json({ error: "unauthorized" }, { status: 401 });
    }
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret)));
    const expected = Uint8Array.from(expectedDigest.match(/../g) ?? [], (pair) => parseInt(pair, 16));
    if (expected.length !== digest.length ||
        digest.reduce((difference, byte, i) => difference | (byte ^ expected[i]), 0) !== 0) {
      return Response.json({ error: "unauthorized" }, { status: 401 });
    }

    const raw = await request.text();
    if (new TextEncoder().encode(raw).length > 8_000) {
      return Response.json({ error: "invalid_input" }, { status: 400 });
    }

    let input;
    try {
      input = JSON.parse(raw);
    } catch {
      return Response.json({ error: "invalid_input" }, { status: 400 });
    }
    if (String(input?.contact_id) !== TEST_CONTACT) {
      return Response.json({ error: "test_contact_required" }, { status: 403 });
    }
    if (typeof input.message_text !== "string" || !input.message_text.trim()) {
      return Response.json({ error: "invalid_input" }, { status: 400 });
    }

    const now = Date.now();
    const dot = createHandler({
      secret,
      testContact: TEST_CONTACT,
      model: Deno.env.get("DOT_RESPONSES_MODEL") || "gpt-4.1-mini",
      apiKey: Deno.env.get("OPENAI_API_KEY") ?? "",
      playbook: async () => playbook,
      fetch,
      now: Date.now,
    });
    const output = await dot(new Request(request.url, {
      method: "POST",
      headers: { "x-ig-dm-secret": secret, "content-type": "application/json" },
      body: JSON.stringify({
        contact_id: TEST_CONTACT,
        ig_username: TEST_USERNAME,
        first_name: input.first_name,
        message_text: input.message_text,
        conversation_stage: "opener",
        conversation_state: {},
        last_10_messages: [],
        last_dm_at: new Date(now).toISOString(),
        agent_owns_thread: false,
      }),
    }));
    if (!output.ok) return output;

    const reply = await output.json();
    const buttons = Array.isArray(reply.buttons)
      ? reply.buttons.slice(0, 3).map((button: { title: string; url: string }) => ({
          type: "url", caption: button.title, url: button.url,
        }))
      : [];
    const messages = reply.reply_text && !reply.handoff
      ? [{ type: "text", text: reply.reply_text, ...(buttons.length ? { buttons } : {}) }]
      : [];
    console.info("ig-dm-brain approved contact response", { hasReply: messages.length > 0 });
    return Response.json({ version: "v2", content: { type: "instagram", messages } });
  };
}
