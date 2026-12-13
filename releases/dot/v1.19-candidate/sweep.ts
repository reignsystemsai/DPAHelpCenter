import { answerBatch, finished, type PendingTurn, inboundEventKey, recordReply, replyMessages } from "./funnel.ts";
import { reportDeliveryFailure } from "./agent-manychat.ts";
import { assessmentSignInReply, easternCalendar, inMessagingWindow, runDotAgent, type Thread, type PrephubStatus } from "./agent.ts";

type PilotThread = Thread & {
  contact_id: string;
  revision: number;
  fields: Thread["fields"] & {
    dot_quality_reviewed?: boolean;
    dot_quality_needs_check?: boolean;
    dot_quality_delivery?: "sending" | "review" | null;
    dot_last_inbound_context?: { firstName: string; eventId: string; lookup?: { status: PrephubStatus | null; unavailable: boolean } };
    dot_pending_inbound?: {
      signInRequired?: boolean;
      batch?: PendingTurn[];
      firstName: string;
      eventId: string;
      lookup?: { status: PrephubStatus | null; unavailable: boolean };
      delivery?: "sending" | "review";
    } | null;
  };
};

const pilots = new Set((Deno.env.get("DOT_OWNER_FIXTURE_CONTACT_IDS") ?? "").split(",").map(id => id.trim()).filter(Boolean));

const cronDigest = Deno.env.get("DOT_SWEEP_SHA256") ?? "";

export async function sweep(request: Request, playbook: string) {
  const raw = request.headers.get("x-worker-secret") ?? "";
  if (!/^[a-f0-9]{64}$/.test(cronDigest)) return Response.json({ error: "missing_configuration" }, { status: 503 });
  if (!raw || raw.length > 512) return Response.json({ error: "unauthorized" }, { status: 401 });
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw)));
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
  let difference = 0;
  for (let i = 0; i < hex.length; i++) difference |= hex.charCodeAt(i) ^ cronDigest.charCodeAt(i);
  if (difference) return Response.json({ error: "unauthorized" }, { status: 401 });

  const key = Deno.env.get("MANYCHAT_API_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const dbUrl = Deno.env.get("SUPABASE_URL");
  const modelKey = Deno.env.get("OPENAI_API_KEY");
  if (!key || !service || !dbUrl || !modelKey) return Response.json({ error: "missing_configuration",
    manychat_configured: Boolean(key), storage_configured: Boolean(service && dbUrl), model_configured: Boolean(modelKey) }, { status: 503 });
  const dbHeaders = { apikey: service, authorization: "Bearer " + service, "content-type": "application/json", prefer: "return=representation" };
  const table = dbUrl + "/rest/v1/prephub_dot_ig_agent_thread?";

  async function send(contact: string, messages: unknown[]) {
    try {
      const result = await fetch("https://api.manychat.com/fb/sending/sendContent", {
        method: "POST",
        headers: { authorization: "Bearer " + key, "content-type": "application/json" },
        body: JSON.stringify({ subscriber_id: Number(contact), data: { version: "v2",
          content: { type: "instagram", messages, actions: [] } } }),
        signal: AbortSignal.timeout(6_000),
      });
      const body = await result.json().catch(() => null);
      return { accepted: result.ok && body?.status === "success", status: result.status };
    } catch {
      return { accepted: false, status: null };
    }
  }

  async function update(thread: PilotThread, revision: number, changes: Record<string, unknown>) {
    const params = new URLSearchParams({ contact_id: "eq." + thread.contact_id, revision: "eq." + revision, select: "revision" });
    const result = await fetch(table + params, {
      method: "PATCH", headers: dbHeaders, body: JSON.stringify({ ...changes, revision: revision + 1 }),
      signal: AbortSignal.timeout(2_500),
    });
    return result.ok && (await result.json()).length === 1;
  }

  const input = await request.json().catch(() => null);
  if (input?.mode === "monthly_live_check") {
    const { liveEvent } = easternCalendar(new Date());
    const checks = await Promise.allSettled([
      fetch("https://www.dpahelpcenter.com/webinar/prephub-live/", { signal: AbortSignal.timeout(5_000) }),
      fetch(dbUrl + "/functions/v1/prephub-live-registration", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "public_details" }), signal: AbortSignal.timeout(5_000),
      }),
    ]);
    const page = checks[0].status === "fulfilled" ? checks[0].value : null;
    const endpoint = checks[1].status === "fulfilled" ? checks[1].value : null;
    const [html, details] = await Promise.all([
      page?.text().catch(() => "") ?? "", endpoint?.json().catch(() => null) ?? null,
    ]);
    const ready = Boolean(page?.ok && /id=["']live-registration["']/.test(html) && endpoint?.ok && Number(details?.event) === liveEvent);
    if (!ready) console.warn("PREPHUB Live registration not ready", { event: liveEvent, page: page?.status, registration: endpoint?.status });
    return Response.json({ ready, event: liveEvent }, { status: ready ? 200 : 503 });
  }
  if (input?.mode !== "sweep") return Response.json({ error: "invalid_mode" }, { status: 400 });

  const cutoff = new Date(Date.now() - 86_400_000).toISOString();
  const params = new URLSearchParams({
    and: "(last_inbound_at.gt." + cutoff + ",last_inbound_at.lte." + new Date(Date.now() - 30_000).toISOString() + ")",
    handoff: "is.false",
    or: "(fields->dot_pending_inbound->>eventId.not.is.null,fields->>dot_quality_needs_check.eq.true)",
    order: "last_inbound_at.desc",
    limit: "20",
    select: "contact_id,revision,history,fields,opener_sent,handoff,timer_started_at,last_inbound_at,conversation_stage",
  });
  const result = await fetch(table + params, { headers: dbHeaders, signal: AbortSignal.timeout(2_500) });
  if (!result.ok) return Response.json({ error: "read_failed" }, { status: 503 });
  const threads: PilotThread[] = await result.json();
  const settle = (status: "finished" | "waiting on lead" | "waiting on Dot" | "fixed", reason: string) => ({ status, reason });
  const outcomes = await Promise.allSettled(threads.map(async (thread) => {
    if (finished(thread)) return settle("finished", "handoff, opt-out, or finished journey");
    const tail = thread.history.at(-1);
    const qualityCheck = tail?.role === "assistant";
    const latest = qualityCheck ? thread.history.findLast(turn => turn.role === "user") : tail;
    const savedContext = qualityCheck ? thread.fields.dot_last_inbound_context : thread.fields.dot_pending_inbound;
    const flagged = Boolean(thread.fields.dot_quality_needs_check);
    const waiting = qualityCheck && !flagged ? "waiting on lead" : "waiting on Dot";
    if (!inMessagingWindow(thread.last_inbound_at, Date.now())) return settle("waiting on lead", "outside the 24-hour reply window");
    if (thread.fields.dot_pending_inbound?.delivery || thread.fields.dot_quality_delivery) return settle(waiting, "delivery already claimed or awaiting review");
    if (latest?.role !== "user" || !latest.content.trim()) return settle(waiting, "no unanswered inbound message saved");
    if (qualityCheck && !savedContext?.eventId) return settle("waiting on lead", "no reply event to review");
    if (Date.now() - Date.parse(thread.last_inbound_at ?? "") < 30_000) return settle(waiting, "inside the 30-second reply period");

    const eventId = savedContext?.eventId ?? latest.event_id ??
      await inboundEventKey(thread.contact_id, latest.content, thread.last_inbound_at!);
    const active = thread.fields.dot_pending_inbound;
    const batch = !qualityCheck && active?.batch?.length ? active.batch : [{eventId,content:latest.content,at:thread.last_inbound_at!}];
    const pending = { firstName: savedContext?.firstName ?? "", lookup: savedContext?.lookup, batch, eventId };
    let preceding = thread.history.length;
    while (preceding > 0 && thread.history[preceding - 1].role === "user") preceding--;
    const previous = thread.fields.dot_funnel_replies?.find(record => record.event_id === eventId);
    if (qualityCheck && (!previous || previous.corrected || previous.step === 9 ||
      (thread.fields.dot_quality_reviewed && !flagged))) return settle("waiting on lead", "reply already settled");
    if (!qualityCheck && previous) return settle("waiting on lead", "event already has a reply record");

    const pilot = pilots.has(thread.contact_id);
    const decision = !qualityCheck && thread.fields.dot_pending_inbound?.signInRequired
      ? assessmentSignInReply(thread)
      : await runDotAgent({
      thread: {
        ...thread, portalLookupOnly: !pilot && !pending.lookup?.status, history: qualityCheck ? thread.history : thread.history.slice(0, preceding),
        prephubLookupAttempted: Boolean(pending.lookup),
        prephubStatus: pending.lookup?.status,
        prephubLookupUnavailable: pending.lookup?.unavailable,
      }, firstName: pending.firstName, event: "inbound", message: answerBatch(batch),
      recoveryCheck: !qualityCheck, qualityCheck, reviewStep: qualityCheck ? previous?.expected_step : undefined,
    }, { apiKey: modelKey, model: "gpt-5.4-mini", backupModel: "gpt-6.2-sol", playbook, fetch });
    if (qualityCheck && "qualityClear" in decision && decision.qualityClear) {
      const cleared = await update(thread, thread.revision, { fields: {
        ...thread.fields, dot_quality_reviewed: true, dot_quality_needs_check: false,
      } });
      return cleared ? settle("waiting on lead", flagged ? "flagged backup matched the sheet" : "last reply matched the sheet")
        : settle(waiting, "newer conversation turn superseded review");
    }
    if (!decision.text || decision.handoff) {
      await reportDeliveryFailure(dbUrl,service,thread.contact_id,eventId);
      return settle(waiting, "no safe reply; inbox alert recorded for review");
    }
    const messages = replyMessages(decision);
    const recorded = messages.map(message => message.text).join("\n\n");
    if (tail?.role === "assistant" && tail.content === recorded) return settle("waiting on lead", "same reply already saved");
    const replyRecord = { step: decision.step, event_id: pending.eventId, answered_event_ids: batch.map(turn => turn.eventId),
      advanced: previous?.advanced || decision.advanced, expected_step: previous?.expected_step ?? decision.expectedStep, credit_phase: decision.creditPhase ?? previous?.credit_phase,
      corrected: qualityCheck };
    const claimedFields = qualityCheck
      ? { ...thread.fields, dot_quality_delivery: "sending" }
      : { ...thread.fields, dot_pending_inbound: { ...pending, delivery: "sending" } };
    if (!inMessagingWindow(thread.last_inbound_at, Date.now()) ||
        !await update(thread, thread.revision, { fields: claimedFields })) return settle(waiting, "conversation changed or reply window closed before delivery");
    const claimedRevision = thread.revision + 1;
    const current = await fetch(table + new URLSearchParams({
      contact_id: "eq." + thread.contact_id, revision: "eq." + claimedRevision, handoff: "is.false", select: "revision",
    }), { headers: dbHeaders, signal: AbortSignal.timeout(2_500) });
    if (!current.ok || !(await current.json()).length || !inMessagingWindow(thread.last_inbound_at, Date.now())) return settle(waiting, "conversation changed or reply window closed before delivery");
    const delivery = await send(thread.contact_id, messages);

    if (!delivery.accepted) {
      await update(thread, claimedRevision, { fields: qualityCheck
        ? { ...thread.fields, dot_quality_delivery: "review" }
        : { ...thread.fields, dot_pending_inbound: { ...pending, delivery: "review" } } });
      await reportDeliveryFailure(dbUrl,service,thread.contact_id,eventId);
      return settle(waiting, "ManyChat did not confirm delivery; held for review");
    }
    const saved = await update(thread, claimedRevision, {
      history: [...thread.history, { role: "assistant", content: recorded, messages, ...replyRecord }],
      fields: { ...thread.fields, dot_follow_up_v118: null, dot_reply_fallback: null, ...decision.fields, dot_pending_inbound: null,
        dot_last_inbound_context: pending, dot_funnel_replies: recordReply(thread, replyRecord),
        dot_quality_reviewed: qualityCheck && !decision.fields.dot_reply_fallback,
        dot_quality_needs_check: pilot && Boolean(decision.fields.dot_reply_fallback), dot_quality_delivery: null,
        __dot_stage: decision.stage, dot_status_test_mode: pilot },
      opener_sent: thread.opener_sent || (Boolean(decision.cardText) && decision.opener),
    });
    return settle("fixed", saved ? "ManyChat accepted corrected reply" : "ManyChat accepted reply before state advanced");
  }));
  const results = threads.map(({ contact_id: contact }, index) => {
    const outcome = outcomes[index];
    const decision = outcome.status === "fulfilled" ? outcome.value
      : settle("waiting on Dot", "sweep error; no automatic resend");
    console.info("Dot sweep decision", { contact, ...decision });
    return { contact, ...decision };
  });
  return Response.json({ results });
}
