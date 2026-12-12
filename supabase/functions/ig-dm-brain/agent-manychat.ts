import { formatDotMessage, inMessagingWindow, redact, runDotAgent, type Thread, type PrephubStatus } from "./agent.ts";

const PILOT_CONTACTS = new Set(["1410084545", "391446899"]);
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
    if (!CONTACT_ID.test(contact) || !PILOT_CONTACTS.has(contact)) {
      return Response.json({ error: "test_contact_required" }, { status: 403 });
    }
    const event = input.event ?? "inbound";
    if (event !== "inbound" && event !== "timeout") return Response.json({ error: "invalid_event" }, { status: 400 });
    const rawMessage = typeof input.message_text === "string" ? input.message_text.trim() : "";
    const message = redact(rawMessage);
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
    if (!url || !serviceKey) {
      console.error("Dot conversation storage is unconfigured");
      return instagram([]);
    }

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
          Promise.resolve("unavailable"),
        ]);
        thread.smsContext = smsContext;
        let storedMessage = message;
        if (event === "inbound" && !thread.handoff) {
          const emailPattern = /[a-z0-9.!#$%&'*+\/=?^_{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+\b/gi;
          const phonePattern = /(?<!\w)(?:\+?1[\s.-]*)?(?:\(\d{3}\)|\d{3})[\s.-]*\d{3}[\s.-]*\d{4}(?!\w)/g;
          const leadIdPattern = /\bDPA-(?:[A-Z0-9]+-)+[A-Z0-9]+\b/gi;
          const emails = rawMessage.match(emailPattern) ?? [];
          const withoutEmail = rawMessage.replace(emailPattern, "[email omitted]");
          const leadIds = withoutEmail.match(leadIdPattern) ?? [];
          const withoutIds = withoutEmail.replace(leadIdPattern, "[lead ID omitted]");
          const phones = withoutIds.match(phonePattern) ?? [];
          const identifiers = emails.length ? { kind: "email", values: emails.map((value) => value.toLowerCase()) }
            : phones.length ? { kind: "phone", values: phones.map((value) => value.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "")) }
            : { kind: "lead_id", values: leadIds.map((value) => value.toUpperCase()) };
          const values = [...new Set(identifiers.values)];
          if (values.length) {
            storedMessage = redact(withoutIds.replace(phonePattern, "[phone omitted]"));
            thread.prephubLookupAttempted = true;
            thread.prephubStatus = null;
            if (values.length === 1) {
              try {
                thread.prephubStatus = await rpc("dot_lookup_linked_pilot_prephub", {
                  p_contact: contact, p_kind: identifiers.kind, p_value: values[0],
                }) as PrephubStatus | null;
                console.info("Dot PREPHUB lookup", { id: inboundKey ?? String(thread.revision + 1), kind: identifiers.kind, matched: Boolean(thread.prephubStatus) });
              } catch {
                thread.prephubLookupUnavailable = true;
                console.warn("Dot PREPHUB lookup unavailable", { id: inboundKey ?? String(thread.revision + 1), kind: identifiers.kind });
              }
            }
          }
        }

        const explicitConsentReply = smsContext === "pending" && /^YES$/i.test(message);
        // Consent is evaluated by the database before Dot acknowledges it.
        const decision = explicitConsentReply
          ? { text: "", cardText: "", afterCard: "", fields: {}, opener: false, handoff: false, buttons: [], waitForState: false, toolsUsed: [], requestSms: false, stage: thread.conversation_stage ?? "new", fallback: null }
          : await runDotAgent({
          firstName: typeof input.first_name === "string" ? input.first_name : "", thread, event, message: storedMessage,
        }, { apiKey: apiKey ?? "", model: Deno.env.get("DOT_RESPONSES_MODEL") || "gpt-4.1", playbook, fetch });
        if (event === "timeout" && !decision.text && !decision.toolsUsed.length) return instagram([]);

        const fallback = "dot_reply_fallback" in decision.fields ? decision.fields.dot_reply_fallback : null;
        if (fallback) fallback.id = "dot-reply-fallback:" + contact + ":" + (inboundKey ?? String(thread.revision + 1));
        const canSendCard = Boolean(decision.text && decision.cardText && decision.buttons.length);
        const opensAssessment = canSendCard && decision.opener &&
          decision.buttons.some((button) => button.caption === "Start assessment");
        const stage = opensAssessment ? "opener_sent" :
          decision.stage === "opener_sent" && !thread.opener_sent ? (thread.fields.state ? "state_known" : "state_asked") : decision.stage;
        const recordedReply = formatDotMessage([decision.text, canSendCard ? decision.cardText : "", decision.afterCard].filter(Boolean).join("\n\n"));
        const committed = await rpc("prephub_commit_dot_ig_agent", {
          p_contact: contact, p_revision: thread.revision, p_event: event,
          p_inbound_at: event === "inbound" ? inboundAt : null, p_inbound: event === "inbound" ? storedMessage : null,
          p_reply: recordedReply, p_fields: { ...decision.fields, __dot_stage: stage,
            ...(event === "inbound" ? { dot_status_test_mode: true, dot_status_note: decision.fields.dot_status_note ?? "reply" } : {}) }, p_opener: opensAssessment,
          p_handoff: decision.handoff, p_start_timer: decision.waitForState,
          p_inbound_key: inboundKey, p_request_sms: false,
        });
        if (committed.status === "conflict") continue;
        if (committed.status !== "committed") return instagram([]);

        if (fallback) console.warn("Dot fallback committed", fallback);
        const reply = typeof committed.reply === "string" ? formatDotMessage(committed.reply) : "";
        const plainMessages = (text: string) =>
          text.split("\n\n").filter(Boolean).map((bubble) => ({ type: "text", text: bubble }));
        const messages = opensAssessment || (reply && !committed.sms_status && reply === recordedReply && canSendCard)
          ? [
            ...plainMessages(decision.text),
            { type: "text", text: decision.cardText, buttons: decision.buttons },
            ...plainMessages(decision.afterCard),
          ]
          : plainMessages(reply);
        const actions = [];
        if (committed.start_timer) actions.push({ action: "add_tag", tag_name: TIMER_TAG });
        if (decision.handoff) actions.push({ action: "add_tag", tag_name: HANDOFF_TAG });
        return instagram(messages, actions);
      }
      console.error("Dot conversation could not be committed after revision retry");
      return instagram([]);
    } catch (error) {
      console.warn("Dot agent failed", { reason: error instanceof Error ? error.message : "unexpected" });
      return instagram([]);
    }
  };
}
