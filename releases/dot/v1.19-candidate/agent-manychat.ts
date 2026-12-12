import { answerBatch, batchPending, cleanFirstName, contactPaused, inboundEventKey, recordReply, replyMessages, type PendingTurn } from "./funnel.ts";
import { assessmentSignInReply, inMessagingWindow, redact, runDotAgent, type Thread, type PrephubStatus } from "./agent.ts";

const PILOT_CONTACTS = new Set((Deno.env.get("DOT_OWNER_FIXTURE_CONTACT_IDS") ?? "").split(",").map(id => id.trim()).filter(Boolean));
const CONTACT_ID = /^[0-9]{1,30}$/;
const EVENT_ID = /^[A-Za-z0-9:_-]{1,200}$/;
const PROVIDER_TIME = /^\d{4}-\d{2}-\d{2}T.+(?:Z|[+-]\d{2}:?\d{2})$/i;
const TIMER_TAG = "Dot State Timer - 294";
const HANDOFF_TAG = "Dot needs Doug - 294";
type PendingInbound = {
  firstName: string;
  eventId: string;
  batch?: PendingTurn[];
  delivery?: "sending" | "review";
  signInRequired?: boolean;
  lookup?: { status: PrephubStatus | null; unavailable: boolean };
};
type AgentThread = Thread & { revision: number; sms_offered_at?: string | null; fields: Thread["fields"] & {
  dot_pending_inbound?: PendingInbound | null;
  dot_last_inbound_context?: PendingInbound;
  dot_quality_delivery?: "sending" | "review" | null;
} };

function instagram(messages: unknown[], actions: unknown[] = []) {
  return Response.json({ version: "v2", content: { type: "instagram", messages, actions } });
}

export async function reportDeliveryFailure(url: string, key: string, contact: string, eventId: string) {
  const stableKey = await inboundEventKey(contact, eventId, "dot-reply-failed");
  try {
    const r = await fetch(url + "/rest/v1/doug_business_alerts?on_conflict=event_key", {
      method: "POST", headers: { apikey:key, authorization:"Bearer " + key, "content-type":"application/json", prefer:"resolution=ignore-duplicates" },
      body: JSON.stringify({ event_key:"dot-reply-failed:" + stableKey, kind:"failed", source:"Dot",
        summary:"A Dot Instagram reply needs review for contact " + contact,
        next_step:"Review the latest unanswered message in the ManyChat inbox.", sms_status:"logged" }),
      signal:AbortSignal.timeout(2500),
    });
    if (!r.ok) console.error("Dot could not record the inbox alert", { contact, status:r.status });
  } catch {
    console.error("Dot could not record the inbox alert", { contact });
  }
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
    if (!CONTACT_ID.test(contact) || !Number.isSafeInteger(Number(contact))) {
      return Response.json({ error: "invalid_contact" }, { status: 400 });
    }
    const pilot = PILOT_CONTACTS.has(contact);
    const event = input.event ?? "inbound";
    if (event !== "inbound" && event !== "timeout") return Response.json({ error: "invalid_event" }, { status: 400 });
    const rawMessage = typeof input.message_text === "string" ? input.message_text.trim() : "";
    const message = redact(rawMessage);
    if (event === "inbound" && !message) return Response.json({ error: "invalid_input" }, { status: 400 });
    const receivedAt = new Date().toISOString();
    const providerTime = typeof input.inbound_at === "string" && PROVIDER_TIME.test(input.inbound_at) && Number.isFinite(Date.parse(input.inbound_at))
      ? new Date(input.inbound_at).toISOString() : null;
    const inboundAt = providerTime ?? receivedAt;
    if (event === "inbound" && !inMessagingWindow(inboundAt, Date.now())) return instagram([]);
    const inboundKey = event !== "inbound" ? null
      : typeof input.event_id === "string" && EVENT_ID.test(input.event_id) ? input.event_id
      : await inboundEventKey(contact, rawMessage, inboundAt);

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

    async function updateThread(revision: number, values: Record<string, unknown>) {
      const query = new URLSearchParams({ contact_id: "eq." + contact, revision: "eq." + revision, select: "revision" });
      const result = await fetch(`${url}/rest/v1/prephub_dot_ig_agent_thread?${query}`, {
        method: "PATCH",
        headers: { apikey: serviceKey!, authorization: `Bearer ${serviceKey}`, "content-type": "application/json", prefer: "return=representation" },
        body: JSON.stringify({ ...values, revision: revision + 1 }),
        signal: AbortSignal.timeout(2_500),
      });
      if (!result.ok) throw new Error("conversation_update_failed");
      return (await result.json()).length === 1;
    }

    try {
      for (let attempt = 0; attempt < 2; attempt++) {
        let [thread, smsContext] = await Promise.all([
          rpc("prephub_read_dot_ig_agent", { p_contact: contact }) as Promise<AgentThread>,
          Promise.resolve("unavailable"),
        ]);
        thread.smsContext = smsContext;
        if (contactPaused(thread) || thread.fields.dot_quality_delivery || thread.fields.dot_pending_inbound?.delivery) return instagram([]);
        // A legacy pending SMS offer must not turn an assessment-link Yes into an opt-in.
        if (thread.sms_offered_at && /^yes$/i.test(message)) return instagram([]);
        const eventId = inboundKey ?? "timer:" + (thread.timer_started_at ?? "unset").replace(/[^0-9TZ]/g, "");
        if (thread.fields.dot_funnel_replies?.some(reply => reply.event_id === eventId || reply.answered_event_ids?.includes(eventId))) return instagram([]);
        let storedMessage = message;
        let lookup: { kind: string; values: string[] } | null = null;
        const firstName = cleanFirstName(typeof input.first_name === "string" ? input.first_name.slice(0, 100) : "");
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
            lookup = { kind: identifiers.kind, values };
          }
        }

        const existing = thread.fields.dot_pending_inbound;
        let pending: PendingInbound = { firstName, eventId, signInRequired: Boolean((lookup && !pilot) || existing?.signInRequired),
          lookup: existing?.lookup,
          batch: batchPending(existing?.batch ?? [],{eventId,content:storedMessage,at:inboundAt}) };
        if (event === "inbound") {
          const saved = await rpc("prephub_commit_dot_ig_agent", {
            p_contact: contact, p_revision: thread.revision, p_event: event,
            p_inbound_at: inboundAt, p_inbound: storedMessage, p_reply: "",
            p_fields: { dot_pending_inbound: pending, dot_quality_reviewed: false, dot_quality_delivery: null, dot_quality_needs_check: false }, p_opener: false, p_handoff: false,
            p_start_timer: false, p_inbound_key: inboundKey, p_request_sms: false,
          });
          if (saved.status === "conflict") continue;
          if (saved.status !== "committed") return instagram([]);
          if (saved.reply) return instagram([]); // Responses owned by the separate consent route are outside the pilot funnel.
          thread.revision++;

          if (lookup) {
            thread.prephubLookupAttempted = true;
            thread.prephubStatus = null;
            if (lookup.values.length === 1) {
              try {
                thread.prephubStatus = await (pilot && lookup.kind === "email"
                  ? rpc("dot_link_email_owner_pilot", { p_contact: contact, p_email: lookup.values[0],
                    p_handle: input.ig_username ?? input.instagram_username ?? null })
                  : rpc(pilot ? "dot_lookup_linked_pilot_prephub" : "dot_lookup_verified_prephub_v119", {
                    p_contact: contact, p_kind: lookup.kind, p_value: lookup.values[0],
                  })) as PrephubStatus | null;
              } catch {
                thread.prephubLookupUnavailable = true;
              }
            }
            pending.lookup = { status: thread.prephubStatus ?? null, unavailable: Boolean(thread.prephubLookupUnavailable) };
            pending.signInRequired = !pilot && !thread.prephubStatus;
            if (!await updateThread(thread.revision, { fields: { ...thread.fields, dot_pending_inbound: pending, dot_quality_reviewed: false, dot_quality_delivery: null } })) return instagram([]);
            thread.revision++;
          }
        }

        if (event === "inbound") {
          await new Promise(resolve => setTimeout(resolve, 850));
          thread = await rpc("prephub_read_dot_ig_agent", { p_contact: contact }) as AgentThread;
          const active = thread.fields.dot_pending_inbound;
          if (!active || active.eventId !== eventId || active.delivery || contactPaused(thread)) return instagram([]);
          pending = active;
          if (pending.lookup) {
            thread.prephubLookupAttempted = true;
            thread.prephubStatus = pending.lookup.status;
            thread.prephubLookupUnavailable = pending.lookup.unavailable;
          }
        }

        const batch = pending.batch ?? [{eventId,content:storedMessage,at:inboundAt}];
        let preceding = thread.history.length;
        while (preceding > 0 && thread.history[preceding - 1].role === "user") preceding--;
        const decision = pending.signInRequired
          ? assessmentSignInReply(thread)
          : await runDotAgent({
          firstName, thread: { ...thread, history: event === "inbound" ? thread.history.slice(0,preceding) : thread.history, portalLookupOnly: !pilot && !pending.lookup?.status }, event, message: answerBatch(batch),
        }, { apiKey: apiKey ?? "", model: "gpt-5.4-mini", backupModel: "gpt-6.2-sol", playbook, fetch });
        if (!decision.text.trim()) {
          console.warn("Dot draft unavailable", { id: inboundKey ?? String(thread.revision + 1) });
          await reportDeliveryFailure(url,serviceKey,contact,eventId);
          return instagram([]);
        }

        const fallback = "dot_reply_fallback" in decision.fields ? decision.fields.dot_reply_fallback : null;
        if (fallback) fallback.id = "dot-reply-fallback:" + contact + ":" + (inboundKey ?? String(thread.revision + 1));
        const canSendCard = Boolean(decision.text && decision.cardText && decision.buttons.length);
        const opensAssessment = canSendCard && decision.opener &&
          decision.buttons.some((button) => button.caption === "Start assessment");
        const stage = opensAssessment ? "opener_sent" :
          decision.stage === "opener_sent" && !thread.opener_sent ? (thread.fields.state ? "state_known" : "state_asked") : decision.stage;
        const sentLinks = thread.fields.dot_links_sent ?? [];
        const captionKeys: Record<string,string> = { "Start assessment":"assessment","Log in to PREPHUB":"portal","Start application":"application","Save my live spot":"live" };
        const buttons = decision.buttons.filter(button => !sentLinks.includes(captionKeys[button.caption]));
        const messages = replyMessages({ ...decision, buttons });
        const recordedReply = messages.map(message => message.text).join("\n\n");
        const replyRecord = { step: decision.step, event_id: eventId, answered_event_ids: batch.map(turn => turn.eventId), advanced: decision.advanced, credit_phase: decision.creditPhase, expected_step: decision.expectedStep };
        const replyFields = { ...decision.fields, dot_funnel_replies: recordReply(thread, replyRecord), __dot_stage: stage };
        const startTimer = event === "inbound" && decision.waitForState && !thread.opener_sent &&
          !opensAssessment && !decision.handoff && !thread.timer_started_at;
        const committed = event === "inbound"
          ? await updateThread(thread.revision, {
            history: [...thread.history.slice(0,preceding), ...thread.history.slice(preceding).map((turn,i) => ({...turn, event_id:turn.event_id ?? batch[batch.length-(thread.history.length-preceding)+i]?.eventId})), { role: "assistant", content: recordedReply, messages, ...replyRecord }],
            fields: { ...thread.fields, dot_follow_up_v118: null, dot_reply_fallback: null, ...replyFields, dot_pending_inbound: null,
              dot_last_inbound_context: pending, dot_quality_reviewed: false, dot_quality_delivery: null, dot_quality_needs_check: pilot && Boolean(fallback),
              dot_status_test_mode: pilot, dot_status_note: decision.fields.dot_status_note ?? "reply" },
            opener_sent: thread.opener_sent || opensAssessment,
            handoff: Boolean(thread.handoff || decision.handoff),
            ...(startTimer ? { timer_started_at: inboundAt } : {}),
          }) ? { status: "committed", reply: recordedReply, start_timer: startTimer, sms_status: null }
            : { status: "superseded" }
          : await rpc("prephub_commit_dot_ig_agent", {
          p_contact: contact, p_revision: thread.revision, p_event: event,
          p_inbound_at: null, p_inbound: null,
          p_reply: recordedReply, p_fields: replyFields, p_opener: opensAssessment,
          p_handoff: decision.handoff, p_start_timer: decision.waitForState,
          p_inbound_key: inboundKey, p_request_sms: false,
        });
        if (committed.status === "conflict") continue;
        if (committed.status !== "committed") return instagram([]);

        if (fallback) console.warn("Dot fallback committed", fallback);
        if (committed.reply !== recordedReply || committed.sms_status) return instagram([]);
        const actions = [];
        if (committed.start_timer) actions.push({ action: "add_tag", tag_name: TIMER_TAG });
        if (decision.handoff) actions.push({ action: "add_tag", tag_name: HANDOFF_TAG });
        return instagram(messages, actions);
      }
      console.error("Dot conversation could not be committed after revision retry");
      if (inboundKey) await reportDeliveryFailure(url,serviceKey,contact,inboundKey);
      return instagram([]);
    } catch (error) {
      console.warn("Dot agent failed", { reason: error instanceof Error ? error.message : "unexpected" });
      if (inboundKey) await reportDeliveryFailure(url,serviceKey,contact,inboundKey);
      return instagram([]);
    }
  };
}
