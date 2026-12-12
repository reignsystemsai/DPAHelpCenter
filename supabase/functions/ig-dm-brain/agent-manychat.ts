import { inMessagingWindow, redact, runDotAgent, type Thread, type PrephubStatus } from "./agent.ts";

const DEFAULT_TEST_CONTACT = "1410084545";
const CONTACT_ID = /^[0-9]{1,30}$/;
const EVENT_ID = /^[A-Za-z0-9:_-]{1,200}$/;
const PROVIDER_TIME = /^\d{4}-\d{2}-\d{2}T.+(?:Z|[+-]\d{2}:?\d{2})$/i;
const TIMER_TAG = "Dot State Timer - 294";
const HANDOFF_TAG = "Dot needs Doug - 294";
type AgentThread = Thread & { revision: number };

function instagram(messages: unknown[], actions: unknown[] = []) {
  return Response.json({ version: "v2", content: { type: "instagram", messages, actions } });
}

export function manychatAgentHandler(expectedDigest: string, playbook: string) {
  const expected = Uint8Array.from(expectedDigest.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16));
  return async (request: Request): Promise<Response> => {
    if (request.method !== "POST") return Response.json({ error: "method_not_allowed" }, { status: 405 });
    const auth = request.headers.get("x-ig-dm-secret") ?? "";
    if (!/^[a-f0-9]{64}$/.test(auth)) return Response.json({ error: "unauthorized" }, { status: 401 });
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(auth)));
    if (expected.length !== digest.length ||
        digest.reduce((difference, byte, i) => difference | (byte ^ expected[i]), 0) !== 0) {
      return Response.json({ error: "unauthorized" }, { status: 401 });
    }

    let input;
    try {
      const raw = await request.text();
      if (new TextEncoder().encode(raw).length > 8_000) throw new Error("invalid_size");
      input = JSON.parse(raw);
    } catch {
      return Response.json({ error: "invalid_input" }, { status: 400 });
    }
    const contact = String(input?.contact_id ?? "");
    const pilotIds = (Deno.env.get("DOT_IG_PILOT_CONTACTS") ?? DEFAULT_TEST_CONTACT).split(",").map((id) => id.trim());
    if (!CONTACT_ID.test(contact) || (Deno.env.get("DOT_IG_ROUTE_MODE") !== "live" && !pilotIds.includes(contact))) {
      return Response.json({ error: "test_contact_required" }, { status: 403 });
    }
    const readStatus = Deno.env.get("DOT_IG_PREPHUB_STATUS") === "enabled";
    const isTest = pilotIds.includes(contact);
    const event = input.event ?? "inbound";
    if (event !== "inbound" && event !== "timeout") return Response.json({ error: "invalid_event" }, { status: 400 });
    const message = typeof input.message_text === "string" ? redact(input.message_text.trim()) : "";
    if (event === "inbound" && !message) return Response.json({ error: "invalid_input" }, { status: 400 });
    const receivedAt = new Date().toISOString();
    const providerTime = typeof input.inbound_at === "string" && PROVIDER_TIME.test(input.inbound_at) && Number.isFinite(Date.parse(input.inbound_at))
      ? new Date(input.inbound_at).toISOString() : null;
    const inboundAt = providerTime ?? receivedAt;
    let inboundKey = null;
    if (event === "inbound" && providerTime) {
      if (typeof input.event_id === "string" && EVENT_ID.test(input.event_id)) {
        inboundKey = input.event_id;
      } else {
        const eventData = new TextEncoder().encode(JSON.stringify([providerTime, input.message_text]));
        const eventDigest = new Uint8Array(await crypto.subtle.digest("SHA-256", eventData));
        inboundKey = Array.from(eventDigest, (byte) => byte.toString(16).padStart(2, "0")).join("");
      }
    }
    if (event === "inbound" && !inMessagingWindow(inboundAt, Date.now())) return instagram([]);

    const url = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const apiKey = Deno.env.get("OPENAI_API_KEY");
    if (!url || !serviceKey || !apiKey) return Response.json({ error: "dot_unconfigured" }, { status: 503 });

    async function rpc(name: string, args: Record<string, unknown>) {
      const response = await fetch(`${url}/rest/v1/rpc/${name}`, {
        method: "POST",
        headers: { apikey: serviceKey!, authorization: `Bearer ${serviceKey}`, "content-type": "application/json" },
        body: JSON.stringify(args),
        signal: AbortSignal.timeout(2_500),
      });
      if (!response.ok) throw new Error("conversation_rpc_failed");
      return response.json();
    }

    try {
      for (let attempt = 0; attempt < 2; attempt++) {
        const [thread, smsContext] = await Promise.all([
          rpc("prephub_read_dot_ig_agent", { p_contact: contact }) as Promise<AgentThread>,
          inboundKey ? rpc("prephub_dot_sms_context", { p_contact: contact }) : Promise.resolve("unavailable"),
        ]);
        thread.smsContext = smsContext;
        let storedMessage = message;
        if (readStatus && event === "inbound" && !thread.handoff) {
          thread.prephubStatus = await rpc("get_prephub_status", { p_contact: contact, p_is_test: isTest }) as PrephubStatus | null;
          const email = !thread.prephubStatus && thread.fields.dot_email_asked
            ? message.match(/(?:^|\s)([a-z0-9.!#$%&'*+\/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+)\b/i)?.[1] : null;
          if (email) {
            const token = await rpc("dot_request_prephub_link", { p_contact: contact, p_is_test: isTest, p_email: email });
            storedMessage = "[email provided]";
            if (typeof token === "string") {
              thread.verificationUrl = new URL("/prephub/connect-instagram.html#link=" + encodeURIComponent(token),
                "https://www.dpahelpcenter.com").href;
            }
          }
        }
        const explicitConsentReply = smsContext === "pending" && /^YES$/i.test(message);
        // Consent is evaluated by the database before Dot acknowledges it.
        const decision = explicitConsentReply
          ? { text: "", fields: {}, opener: false, handoff: false, buttons: [], waitForState: false, toolsUsed: [], requestSms: false, stage: thread.conversation_stage ?? "new" }
          : await runDotAgent({
          firstName: typeof input.first_name === "string" ? input.first_name : "", thread, event, message: storedMessage,
        }, { apiKey, model: Deno.env.get("DOT_RESPONSES_MODEL") || "gpt-4.1", playbook, fetch });
        if (event === "timeout" && !decision.text && !decision.toolsUsed.length) return instagram([]);

        const committed = await rpc("prephub_commit_dot_ig_agent", {
          p_contact: contact, p_revision: thread.revision, p_event: event,
          p_inbound_at: event === "inbound" ? inboundAt : null, p_inbound: event === "inbound" ? storedMessage : null,
          p_reply: decision.text, p_fields: { ...decision.fields, __dot_stage: decision.stage,
            ...(readStatus && event === "inbound" ? { dot_status_test_mode: isTest,
              dot_status_note: decision.fields.dot_status_note ?? "reply" } : {}) }, p_opener: decision.opener,
          p_handoff: decision.handoff, p_start_timer: decision.waitForState,
          p_inbound_key: inboundKey, p_request_sms: decision.requestSms === true,
        });
        if (committed.status === "conflict") continue;
        if (committed.status !== "committed") return instagram([]);

        const reply = committed.reply;
        const messages = reply
          ? [{ type: "text", text: reply, ...(!committed.sms_status && decision.buttons.length ? { buttons: decision.buttons } : {}) }]
          : [];
        const actions = [];
        if (committed.start_timer) actions.push({ action: "add_tag", tag_name: TIMER_TAG });
        if (decision.handoff) actions.push({ action: "add_tag", tag_name: HANDOFF_TAG });
        return instagram(messages, actions);
      }
      return Response.json({ error: "conversation_conflict" }, { status: 409 });
    } catch (error) {
      console.warn("Dot agent failed", { reason: error instanceof Error ? error.message : "unexpected" });
      return Response.json({ error: "dot_unavailable" }, { status: 502 });
    }
  };
}
