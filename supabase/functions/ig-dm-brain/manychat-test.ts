import { assessmentOpener, createHandler } from "./index.ts";

const TEST_CONTACT = "1410084545";
const TEST_USERNAME = "lavidaricobrownie";

const STATE_TIMER_TAG = "Dot State Timer - 294";
type State = "FL" | "GA";
type Transition = { action: "ask_state" | "assessment" | "none" | "follow_up"; state?: State };

function instagram(messages: unknown[], actions: unknown[] = []) {
  return Response.json({ version: "v2", content: { type: "instagram", messages, actions } });
}

function statedLocation(text: string): State | null {
  if (/\b(?:not|except|never|no)\s+(?:in\s+)?(?:florida|georgia|fl|ga)\b/i.test(text)) return null;
  const florida = /\b(?:florida|fl)\b/i.test(text);
  const georgia = /\b(?:georgia|ga)\b/i.test(text);
  return florida === georgia ? null : florida ? "FL" : "GA";
}

async function advanceOpener(event: "inbound" | "timeout", messageText: string): Promise<Transition | null> {
  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return null;
  const hash = event === "inbound"
    ? Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(messageText))),
      (byte) => byte.toString(16).padStart(2, "0")).join("")
    : null;
  try {
    const response = await fetch(`${url}/rest/v1/rpc/prephub_advance_dot_test_opener`, {
      method: "POST",
      headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}`, "content-type": "application/json" },
      body: JSON.stringify({
        p_contact: TEST_CONTACT, p_event: event, p_message_hash: hash, p_state: statedLocation(messageText),
      }),
      signal: AbortSignal.timeout(2_500),
    });
    if (!response.ok) return null;
    const data = await response.json();
    if (!["ask_state", "assessment", "none", "follow_up"].includes(data?.action)) return null;
    return { action: data.action, state: data.state === "FL" || data.state === "GA" ? data.state : undefined };
  } catch {
    return null;
  }
}

async function readOpenerExists(): Promise<boolean | null> {
  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return null;
  try {
    const response = await fetch(`${url}/rest/v1/prephub_dot_ig_test_opener?select=contact_id&contact_id=eq.${TEST_CONTACT}`, {
      headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}` },
      signal: AbortSignal.timeout(2_500),
    });
    if (!response.ok) return null;
    const data = await response.json();
    return Array.isArray(data) ? data.length > 0 : null;
  } catch {
    return null;
  }
}

function draftReply(
  url: string,
  secret: string,
  firstName: string,
  messageText: string,
  playbook: string,
  stage: "opener" | "agrees",
  state?: State,
) {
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
  return dot(new Request(url, {
    method: "POST",
    headers: { "x-ig-dm-secret": secret, "content-type": "application/json" },
    body: JSON.stringify({
      contact_id: TEST_CONTACT,
      ig_username: TEST_USERNAME,
      first_name: firstName,
      message_text: messageText,
      conversation_stage: stage,
      conversation_state: state ? { preferred_location: state === "FL" ? "Florida" : "Georgia" } : {},
      last_10_messages: [],
      last_dm_at: new Date(now).toISOString(),
      agent_owns_thread: false,
    }),
  }));
}

export function manychatTestHandler(expectedDigest: string, playbook: string) {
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
    const event = input.event ?? "inbound";
    if (event !== "inbound" && event !== "timeout") {
      return Response.json({ error: "invalid_event" }, { status: 400 });
    }
    const messageText = typeof input.message_text === "string" ? input.message_text.trim() : "";
    const firstName = typeof input.first_name === "string" ? input.first_name.trim() : "";
    if (event === "inbound" && !messageText) {
      return Response.json({ error: "invalid_input" }, { status: 400 });
    }

    let firstReplyText: string | undefined;
    if (event === "inbound") {
      const openerExists = await readOpenerExists();
      if (openerExists === null) return Response.json({ error: "opener_state_unavailable" }, { status: 503 });
      if (!openerExists) {
        // Draft before claiming the opening state so a model failure can be retried.
        const output = await draftReply(request.url, secret, firstName, messageText, playbook, "opener");
        if (!output.ok) return output;
        const reply = await output.json();
        if (reply.handoff) return instagram([]);
        if (typeof reply.reply_text !== "string" || !/\bFlorida\b/i.test(reply.reply_text) ||
            !/\bGeorgia\b/i.test(reply.reply_text) || !reply.reply_text.trimEnd().endsWith("?")) {
          return Response.json({ error: "state_question_unavailable" }, { status: 502 });
        }
        firstReplyText = reply.reply_text;
      }
    }

    const transition = await advanceOpener(event, messageText);
    if (!transition) return Response.json({ error: "opener_state_unavailable" }, { status: 503 });
    if (transition.action === "ask_state") {
      if (!firstReplyText) return Response.json({ error: "opener_state_changed" }, { status: 409 });
      return instagram([{ type: "text", text: firstReplyText }],
        [{ action: "add_tag", tag_name: STATE_TIMER_TAG }]);
    }
    if (transition.action === "assessment") {
      return instagram([{
        type: "text", text: assessmentOpener(firstName, transition.state),
        buttons: [{ type: "url", caption: "Start assessment", url: "https://www.dpahelpcenter.com/" }],
      }]);
    }
    if (transition.action === "none") return instagram([]);

    const output = await draftReply(request.url, secret, firstName, messageText, playbook, "agrees", transition.state);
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
    return instagram(messages);
  };
}
