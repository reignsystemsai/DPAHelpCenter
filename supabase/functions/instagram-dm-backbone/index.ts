import { completedLead, returningWelcome, returningOffer, acceptsDoug, pressingForHelp, restartLanguage } from "./returning-lead.mjs";
import { draftDotReply, privateText } from "./dot-model.mjs";
import { addPathTags } from "./manychat-paths.mjs";
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.112.3";
import { classify, cleanEmail, firstName, links, nextLiveEvent, states, areas, timelines } from "./flow.mjs";
import { cardsForState } from "./cards.mjs";
import { offScript } from "./overseer.mjs";
import { instagramCardBlock } from "./manychat.mjs";
import { askEmail, greeting, prompts, liveInvite, manual, miss, planReply, program, readiness, readinessReply, resumeBubble, wrap } from "./copy.mjs";
import { conversationState, nextFromSavedStep } from "./follow-up.mjs";
import { personalReadinessCard } from "./personal-card.mjs";
import { pilotReply } from "./pilot-reply.mjs";
import { lastMessageEmoji, presentBubble } from "./presentation.mjs";

const project = Deno.env.get("SUPABASE_URL")!;
const db = createClient(project, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const encoder = new TextEncoder();
const allowedStages = new Set(["hello", "greeting_reply", "state", "interest", "first_live", "timeline_live", "readiness", "email", "manual_score", "area", "timeline", "wrap", "closed", "handoff"]);
const eventId = /^[A-Za-z0-9:._-]{1,180}$/;

const text = (value: unknown, max: number) => typeof value === "string" ? value.trim().slice(0, max) : "";

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

type PilotConfig = {
  contact: string;
  callbackDigest: string;
  rendererOrigin: string;
  rendererKey: string;
  readinessFlow: string;
  wrapFlow: string;
  manychatKey?: string;
  handoffFlow?: string;
};

async function pilotConfig() {
  const result = await db.rpc("instagram_dm_backbone_pilot_config");
  return result.error ? null : result.data as PilotConfig | null;
}

async function authorized(request: Request, nightly: boolean, pilot: PilotConfig | null) {
  const secret = Deno.env.get(nightly ? "INSTAGRAM_DM_SWEEP_KEY" : "INSTAGRAM_DM_BACKBONE_KEY");
  const supplied = request.headers.get(nightly ? "X-Instagram-Sweep-Key" : "X-Instagram-Backbone-Key");
  if (!supplied || supplied.length < 32 || supplied.length > 200) return false;
  const digest = async (value: string) => new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
  const actual = await digest(supplied);
  const expected = !nightly && pilot && /^[a-f0-9]{64}$/.test(pilot.callbackDigest)
    ? Uint8Array.from(pilot.callbackDigest.match(/../g)!, byte => parseInt(byte, 16))
    : secret && secret.length >= 32 ? await digest(secret) : null;
  return !!expected && expected.reduce((difference, byte, index) => difference | (byte ^ actual[index]), 0) === 0;
}

type ReadinessStatus = { name: string; score: number; areaKeys: string[] };
type Input = { stage: string; message: string; previousEmail: string; sharedAd: boolean; history: unknown[];
  late?: boolean; storedHistoryLoaded?: boolean; status?: Pick<ReadinessStatus, "score" | "areaKeys"> };

async function storedConversation(contact: string, pilot: boolean, since = "") {
  const { data, error } = await db.from("ig_dm_conversations")
    .select("id,lead_id,email,conversation_stage,handoff").eq("contact_id", contact).eq("is_test", pilot).maybeSingle();
  if (error) throw new Error("PREPHUB conversation unavailable");
  const thread: { direction: string; body: string; occurred_at: string }[] = [];
  if (data) {
    const pageSize = 500;
    for (let offset = 0; ; offset += pageSize) {
      let messages = db.from("ig_dm_messages").select("direction,body,occurred_at").eq("conversation_id", data.id);
      if (since) messages = messages.gte("occurred_at", since);
      const page = await messages.order("occurred_at").order("id").range(offset, offset + pageSize - 1);
      if (page.error) throw new Error("PREPHUB conversation history unavailable");
      thread.push(...page.data);
      if (page.data.length < pageSize) break;
    }
  }
  return { conversation: data, thread };
}

async function dotAnswer(input: Input, contact: string, pilot: boolean) {
  const saved = input.storedHistoryLoaded ? null : await storedConversation(contact, pilot).catch(() => {
    console.error("instagram_dot_history_unavailable");
    return null;
  });
  const history = [...(saved?.thread ?? []), ...input.history];
  const unique = new Map(history.map((turn: any) => [JSON.stringify([
    turn?.direction ?? turn?.role, turn?.body ?? turn?.text ?? turn?.content, turn?.occurred_at ?? turn?.at,
  ]), turn]));
  return await draftDotReply({
    apiKey: Deno.env.get("OPENAI_API_KEY"), stage: (input.late ? "late reply; resume after " : "") + input.stage,
    message: input.message, history: [...unique.values()], readinessStatus: input.status ?? null,
  });
}

function check(result: { data: unknown; error: unknown }) {
  if (result.error) throw new Error("PREPHUB operation failed");
  return result.data;
}

async function privateReadinessImage(record: { name: string; score: number; areaKeys: string[] }, pilot: PilotConfig | null) {
  const origin = pilot?.rendererOrigin ?? Deno.env.get("PREPHUB_READINESS_RENDER_ORIGIN");
  const secret = pilot?.rendererKey ?? Deno.env.get("PREPHUB_READINESS_RENDER_KEY");
  if (!origin || !secret) return null;
  const endpoint = new URL("/readiness-card", origin);
  if (endpoint.protocol !== "https:" || endpoint.username || endpoint.password) return null;
  const image = await fetch(endpoint, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(6000),
    headers: { "X-PREPHUB-Render-Key": secret, "Content-Type": "application/json" },
    body: JSON.stringify({ name: firstName(record.name), score: record.score, areaKeys: record.areaKeys }),
  });
  if (!image.ok || image.headers.get("Content-Type") !== "image/png") return null;
  const bytes = await image.arrayBuffer();
  if (bytes.byteLength < 33 || bytes.byteLength > 2_000_000) return null;
  const png = new DataView(bytes);
  if (png.getUint32(0) !== 0x89504e47 || png.getUint32(4) !== 0x0d0a1a0a
    || png.getUint32(12) !== 0x49484452 || png.getUint32(16) !== 1170 || png.getUint32(20) !== 2532) return null;
  const bucket = db.storage.from("prephub-personal-readiness");
  const object = crypto.randomUUID() + ".png";
  const upload = await bucket.upload(object, bytes, { contentType: "image/png", cacheControl: "0", upsert: false });
  if (upload.error) return null;
  const result = await bucket.createSignedUrl(object, 1800);
  if (result.error || !result.data?.signedUrl) {
    await bucket.remove([object]);
    return null;
  }
  return result.data.signedUrl;
}

type InviteClaim = { token: string; contact_id: string; first_invite: boolean };

function inviteDelivery(pilot: PilotConfig | null) {
  const apiKey = pilot?.manychatKey || Deno.env.get("INSTAGRAM_DM_MANYCHAT_API_KEY")
    || (pilot && (Deno.env.get("MANYCHAT_API_KEY") || Deno.env.get("MANYCHAT_API_TOKEN")));
  const readiness = pilot?.readinessFlow ?? Deno.env.get("INSTAGRAM_DM_READINESS_FLOW_NS");
  const wrap = pilot?.wrapFlow ?? Deno.env.get("INSTAGRAM_DM_WRAP_FLOW_NS");
  const valid = (target: string | undefined) => /^content[0-9A-Za-z_]+$/.test(target ?? "");
  return apiKey && valid(readiness) && valid(wrap) ? { apiKey, readiness, wrap } : null;
}

const emailHelperFlow = "content20261214044124_601239";

async function releaseStage(contact: string, pilot: boolean, patch: object | null = null, event: string | null = null) {
  return check(await db.rpc("instagram_dm_release_stage", {
    p_contact: contact, p_pilot: pilot, p_patch: patch, p_event: event,
  })) as Record<string, unknown> | null;
}

async function sendHelper(contact: string, apiKey: string, flow: string) {
  const subscriberId = Number(contact);
  if (!Number.isSafeInteger(subscriberId) || subscriberId <= 0) return "rejected";
  try {
    const receipt = await fetch("https://api.manychat.com/fb/sending/sendFlow", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ subscriber_id: subscriberId, flow_ns: flow }),
      signal: AbortSignal.timeout(5500),
    });
    const result = await receipt.json().catch(() => null);
    return receipt.ok && result?.status === "success" ? "accepted" : receipt.status >= 500 || receipt.ok ? "uncertain" : "rejected";
  } catch {
    return "uncertain";
  }
}

async function deliverInvite(claim: InviteClaim, delivery: NonNullable<ReturnType<typeof inviteDelivery>>, pilot: boolean) {
  const status = await sendHelper(claim.contact_id, delivery.apiKey, claim.first_invite ? delivery.readiness : delivery.wrap);
  if (status !== "rejected") await releaseStage(claim.contact_id, pilot, { stage: claim.first_invite ? "awaiting_score" : "wrap" });
  check(await db.rpc("instagram_dm_backbone_finish_invite", { p_token: claim.token, p_status: status }));
  return status;
}

const emptyPilot = () => ({ version: "v2", content: { type: "instagram", messages: [] } });

async function handleInbound(contact: string, payload: Record<string, unknown>, draft: PilotConfig, pilot: boolean) {
  const message = text(payload.message, 2500);
  const event = text(payload.event_id, 180);
  if (!message || !eventId.test(event)) return json({ error: "Invalid pilot event" }, 400);
  let fields = await releaseStage(contact, pilot, null, event);
  if (!fields || fields.duplicate || fields.stage === "handoff") return json(emptyPilot());
  const reportedStage = text(payload.stage, 40);
  const history = Array.isArray(payload.history) ? payload.history : [];
  const returning = { stage: reportedStage, history, message, previousEmail: "", sharedAd: false };
  if (completedLead(fields, null, returning, payload) || payload.late === true || reportedStage === "closed") {
    const since = text(fields.reset_at, 40);
    const saved = await storedConversation(contact, pilot, since);
    const turn = { ...returning, history: [...saved.thread, ...(since ? [] : history)] };
    if (completedLead(fields, saved.conversation, turn, payload)) {
      return json(await returningReply(contact, pilot, draft, payload, fields, saved, turn));
    }
  }
  const late = payload.action === "late_reply" || payload.late === true ||
    ["closed", "wrap", "paused"].includes(String(fields.stage));
  const incomingEmail = message.includes("@") || Boolean(cleanEmail(message, String(fields.previous_email ?? "")));
  if (incomingEmail) fields = { ...fields, stage: "awaiting_email" };
  if (late && !incomingEmail) {
    const claimedStage = text(payload.stage, 24);
    const savedStage = String(fields.stage ?? "");
    const stage = !["hello","closed","paused","wrap"].includes(claimedStage) && allowedStages.has(claimedStage)
      ? claimedStage : !["hello","closed","paused","wrap",""].includes(savedStage) ? savedStage : "returning";
    const turn: Input = { stage, message, late: true, history: Array.isArray(payload.history) ? payload.history : [],
      previousEmail: String(fields.previous_email ?? ""), sharedAd: false };
    const result = await offScript(turn, input => dotAnswer(input, contact, pilot));
    if (result.action === "pause" || result.action === "close") {
      await releaseStage(contact, pilot, { stage: result.action === "pause" ? "paused" : "closed" });
    }
    if (result.action === "handoff") {
      const delivery = inviteDelivery(draft);
      const assigned = delivery && draft.handoffFlow ? await sendHelper(contact, delivery.apiKey, draft.handoffFlow) : "rejected";
      if (assigned === "accepted") {
        await releaseStage(contact, pilot, { stage: "handoff" });
        return json(instagramCardBlock({ text: "Absolutely! I'll have Doug reach out to you 😊" }));
      }
    }
    const response = resumeBubble(result);
    const body = response.text || "I'm a little confused, can you tell me a bit more?";
    return json(instagramCardBlock({ text: body }));
  }

  const getImages = (state: string) => cardsForState(state, {
    now: Date.now(), storageBaseUrl: project + "/storage/v1/object/public/prephub-instagram-cards/",
  });
  const response = await pilotReply({ fields, message, firstName: text(payload.first_name, 100), contact }, {
    offScript: (input: Input) => offScript({ ...input, history: Array.isArray(payload.history) ? payload.history : [] }, turn => dotAnswer(turn, contact, pilot)),
    booking: async (id: string, email: string) => {
      if (!email) return null;
      const booking = check(await db.rpc("instagram_dm_release_booking", {
        p_contact: id, p_pilot: pilot, p_email: email,
      }));
      if (typeof booking !== "string" || !/^https:\/\/www\.dpahelpcenter\.com\/booking\/#[a-f0-9]{48}$/.test(booking)) return null;
      const handle = crypto.randomUUID();
      await releaseStage(contact, pilot, {
        booking_url: booking, booking_handle: handle,
        booking_expires: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      });
      const redirect = new URL("/functions/v1/instagram-dm-backbone/booking-tap", project);
      redirect.searchParams.set("tap", handle);
      return redirect.href;
    },
    program: async (state: string) => program(state, (await getImages(state)).program_image_url),
    lookup: async (email: string) => {
      const found = check(await db.rpc("instagram_dm_backbone_status", { p_email: email })) as { areaKeys: string[] } | null;
      if (found && !await addPathTags(contact, found.areaKeys, draft.manychatKey ?? Deno.env.get("INSTAGRAM_DM_MANYCHAT_API_KEY"))) {
        console.error("instagram_path_tags_not_applied");
      }
      return found;
    },
    render: async (record: { name: string; score: number; areaKeys: string[] }) => {
      const image = await privateReadinessImage(record, draft);
      if (!image) console.error("instagram_readiness_portrait_unavailable");
      return personalReadinessCard(record, image);
    },
  }).catch(() => {
    console.error("instagram_stage_reply_unavailable");
    const stage = String(fields.stage ?? "hello");
    const active = ({ awaiting_email: "email", awaiting_score: "readiness", awaiting_area: "area" } as Record<string,string>)[stage] ?? stage;
    return { bubble: Object.hasOwn(prompts, active) && prompts[active as keyof typeof prompts].text
      ? prompts[active as keyof typeof prompts] : { text: "Could you try that once more?" } };
  });
  if ("handoff" in response && response.handoff) {
    const delivery = inviteDelivery(draft);
    if (delivery && draft.handoffFlow && /^content[0-9A-Za-z_]+$/.test(draft.handoffFlow)) {
      const assigned = await sendHelper(contact, delivery.apiKey, draft.handoffFlow);
      if (assigned === "accepted") await releaseStage(contact, pilot, { stage: "handoff" });
      if (assigned !== "rejected") {
        return json(instagramCardBlock({ text: "Absolutely! I'll have Doug reach out to you 😊", useApprovedEmoji: true }));
      }
    }
    console.error("instagram_handoff_not_accepted");
    return json(instagramCardBlock({ text: "Could you tell me a little more about what you need help with?" }));
  }
  if ("blocked" in response && response.blocked) return json(instagramCardBlock({ text: "Could you try opening the booking page again in a moment?" }));
  if (response.patch) await releaseStage(contact, pilot, response.patch);
  if (response.emailHelper) {
    if (payload.inline === true) return json(instagramCardBlock(askEmail));
    const delivery = inviteDelivery(draft);
    if (!delivery) return json(instagramCardBlock(askEmail));
    const sent = await sendHelper(contact, delivery.apiKey, emailHelperFlow);
    if (sent === "rejected") return json(instagramCardBlock(askEmail));
    return json(emptyPilot());
  }
  if (response.nextInvite) {
    const state = String(fields.state ?? "");
    if (!Object.hasOwn(states, state)) return json({ error: "State not selected" }, 409);
    const first = response.firstInvite === true;
    const event = nextLiveEvent(Date.now());
    const token = check(await db.rpc("instagram_dm_backbone_issue_invite", {
      p_contact: contact, p_pilot: pilot, p_first: first,
    }));
    if (typeof token !== "string") return json({ error: "Live invite unavailable" }, 503);
    const target = new URL("/functions/v1/instagram-dm-backbone/live-tap", project);
    target.searchParams.set("tap", token);
    const invite = liveInvite(state, event, (await getImages(state)).live_image_url, first, target.href);
    if (!invite) return json({ error: "Live invite unavailable" }, 503);
    if (["awaiting_booking", "booking_opened"].includes(String(fields.stage))) invite.title = `Outstanding! 😊 Also, I go live ${event.date}, 7 PM ET. Bring your questions!`;
    if (["awaiting_booking", "booking_opened"].includes(String(fields.stage))) invite.line = "";
    await releaseStage(contact, pilot, { stage: first ? "first_live" : "timeline_live" });
    return json(instagramCardBlock(invite));
  }
  return json(response.bubble ? instagramCardBlock(response.bubble) : emptyPilot());
}

async function redirectInvite(request: Request, url: URL) {
  const redirect = () => new Response(null, {
    status: 303,
    headers: { Location: links.live, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
  });
  const token = url.searchParams.get("tap") ?? "";
  const draft = await pilotConfig();
  const delivery = inviteDelivery(draft);
  const navigated = request.headers.get("sec-fetch-user") === "?1" || request.headers.get("sec-fetch-mode") === "navigate";
  const prefetch = /prefetch|preview/i.test([request.headers.get("purpose"), request.headers.get("sec-purpose")].join(" "));
  if (!delivery || !navigated || prefetch
    || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(token)) return redirect();
  try {
    const claimFor = async (pilot: boolean) => check(await db.rpc("instagram_dm_backbone_claim_invite", {
      p_token: token, p_contact: pilot ? draft?.contact : null, p_pilot: pilot, p_reason: "tap",
    })) as InviteClaim | null;
    const production = await claimFor(false);
    if (production) await deliverInvite(production, delivery, false);
    else if (draft?.contact) {
      const pilot = await claimFor(true);
      if (pilot) await deliverInvite(pilot, delivery, true);
    }
  } catch {
    console.error("Instagram invite tap could not be reconciled");
  }
  return redirect();
}

async function redirectBooking(request: Request, url: URL) {
  const handle = url.searchParams.get("tap") ?? "";
  const validHandle = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(handle);
  let destination = "https://www.dpahelpcenter.com/booking/";
  if (validHandle) {
    try {
      const draft = await pilotConfig();
      const delivery = inviteDelivery(draft);
      const navigated = request.headers.get("sec-fetch-user") === "?1" || request.headers.get("sec-fetch-mode") === "navigate";
      const prefetch = /prefetch|preview/i.test([request.headers.get("purpose"), request.headers.get("sec-purpose")].join(" "));
      const result = check(await db.rpc("instagram_dm_release_booking_tap", {
        p_handle: handle, p_claim: Boolean(draft && delivery && navigated && !prefetch),
      })) as { url: string; claimed: boolean; contact: string; pilot: boolean } | null;
      if (result?.url && /^https:\/\/www\.dpahelpcenter\.com\/booking\/#[a-f0-9]{48}$/.test(result.url)) {
        destination = result.url;
        if (result.claimed && draft && delivery) {
          const syntheticTurn = await handleInbound(result.contact, {
            event_id: "booking-tap:" + handle, message: "Booking link opened",
          }, draft, result.pilot);
          if (syntheticTurn.ok) {
            const data = await syntheticTurn.json();
            await fetch("https://api.manychat.com/fb/sending/sendContent", {
              method: "POST",
              headers: { Authorization: `Bearer ${delivery.apiKey}`, "Content-Type": "application/json" },
              body: JSON.stringify({ subscriber_id: Number(result.contact), data }),
              signal: AbortSignal.timeout(5500),
            });
          }
        }
      }
    } catch {
      console.error("Instagram booking transition unavailable");
    }
  }
  return new Response(null, {
    status: 303, headers: { Location: destination, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
  });
}


type DotRoute = "found_area" | "found_100" | "found_manual" | "email_retry" | "manual_score" | "late";
function withDotRoute(response: ReturnType<typeof instagramCardBlock>, value: DotRoute) {
  return { ...response, content: { ...response.content, actions: [
    { action: "set_field_value", field_name: "Dot Route", value },
  ] } };
}

function declinesEmail(message: string) {
  return /(?:rather not|prefer not|don't want|do not want|won't|can't|cannot).{0,48}(?:email|share|give)/i.test(message);
}

async function lookupStatus(email: string) {
  const normalized = cleanEmail(email);
  return normalized ? check(await db.rpc("instagram_dm_backbone_status", { p_email: normalized })) as ReadinessStatus | null : null;
}

function parseManualScore(message: string) {
  const match = message.match(/^\s*(?:(?:my\s+(?:readiness\s+)?score\s+(?:is|was)|i got)\s+)?(100|[1-9]?[0-9])\s*(?:%|percent|\/\s*100)?[.!]?\s*$/i);
  return match ? Number(match[1]) : null;
}

async function manualScoreReply(contact: string, pilot: boolean, score: number, payload: Record<string, unknown>) {
  await releaseStage(contact, pilot, { stage: "awaiting_area", manual_readiness_score: score });
  const name = firstName(text(payload.first_name, 100));
  const reply = instagramCardBlock({ text: name ? `Got it, ${name}! 😊` : "Got it! 😊" });
  return json(withDotRoute(reply, "found_manual"));
}

async function lookupReply(contact: string, pilot: boolean, draft: PilotConfig | null, payload: Record<string, unknown>, input: Input, savedFields?: Record<string, unknown> | null) {
  const dynamic = payload.dynamic_block === true;
  const priorEmoji = lastMessageEmoji(input.history);
  const fields = dynamic ? savedFields ?? await releaseStage(contact, pilot) : null;
  const manualScore = fields?.stage === "manual_score" ? parseManualScore(input.message) : null;
  if (manualScore !== null) return await manualScoreReply(contact, pilot, manualScore, payload);
  const previousEmail = text(fields?.previous_email, 254) || input.previousEmail;
  const email = cleanEmail(input.message, previousEmail);
  const readinessStatus = await lookupStatus(email);
  const result = readinessStatus ? { ...readinessStatus, name: text(payload.first_name, 100) } : null;
  const proposed = result && personalReadinessCard(result, null);
  if (!result || !proposed) {
    const attempt = Math.min(2, (typeof fields?.email_misses === "number" ? fields.email_misses : 0) + 1);
    const manualRoute = payload.second_miss === true || (dynamic && (attempt > 1 || declinesEmail(input.message)));
    const fallback = manualRoute ? manual : miss;
    if (dynamic) {
      await releaseStage(contact, pilot, {
        stage: manualRoute ? "manual_score" : "awaiting_email",
        email_misses: attempt,
        previous_email: email || (input.message.includes("@") ? text(input.message, 254) : previousEmail),
      });
      console.info(manualRoute ? "instagram_email_lookup_manual" : "instagram_email_lookup_miss");
      return json(withDotRoute(instagramCardBlock(fallback, priorEmoji), manualRoute ? "manual_score" : "email_retry"));
    }
    return json({ route: payload.second_miss === true ? "manual_score" : "email_retry",
      bubble: presentBubble(fallback, priorEmoji) });
  }
  const tagged = await addPathTags(contact, result.areaKeys,
    draft?.manychatKey ?? Deno.env.get("INSTAGRAM_DM_MANYCHAT_API_KEY"));
  if (!tagged) console.error("instagram_path_tags_not_applied");
  if (dynamic || draft) await releaseStage(contact, pilot, {
    stage: result.score === 100 ? "awaiting_application" : "awaiting_area",
    lookup_email: email, previous_email: email, email_misses: 0,
  });

  if (result.score < 100) {
    const scoreReply = readinessReply(result);
    if (!scoreReply) return json({ error: "Readiness reply unavailable" }, 503);
    if (!dynamic) return verifiedQcReply(json({ route: "area", score: result.score, areas: result.areaKeys,
      path_tags_applied: tagged, next_area: result.areaKeys.includes("credit") ? "credit" : result.areaKeys[0] ?? null, bubble: scoreReply }), result);
    const reply = instagramCardBlock(scoreReply, priorEmoji);
    console.info("instagram_email_lookup_areas");
    return verifiedQcReply(json(withDotRoute(reply, "found_area")), result);
  }

  const image = dynamic
    ? await privateReadinessImage(result, draft).catch(() => null)
    : await privateReadinessImage(result, draft);
  if (!image && !dynamic) return json({ error: "Personal readiness card temporarily unavailable" }, 503);
  const bubble = personalReadinessCard(result, image) ?? proposed;
  if (dynamic) {
    console.info("instagram_email_lookup_application");
    if (!image) console.warn("instagram_readiness_portrait_unavailable");
    return verifiedQcReply(json(withDotRoute(instagramCardBlock(bubble, priorEmoji), "found_100")), result);
  }
  return verifiedQcReply(json({ route: "application", score: result.score,
    areas: result.areaKeys, path_tags_applied: tagged, bubble: presentBubble(bubble, priorEmoji) }), result);
}

async function returningReply(
  contact: string, pilot: boolean, draft: PilotConfig | null, payload: Record<string, unknown>,
  fields: Record<string, unknown> | null, saved: Awaited<ReturnType<typeof storedConversation>>, input: Input,
) {
  const phase = text(fields?.returning_phase, 20);
  const linked = saved.conversation?.lead_id
    ? check(await db.from("prephub_leads").select("first_name,email")
      .eq("id", saved.conversation.lead_id).maybeSingle()) as { first_name?: string; email?: string } | null
    : null;
  const name = firstName(text(linked?.first_name, 100) || text(payload.first_name, 100));
  const addressed = (value: string) => name ? `${name}, ${value}` : value;
  const plain = (value: string) => withDotRoute(instagramCardBlock({ text: value }), "late");
  const status = await lookupStatus(text(linked?.email, 254) || text(fields?.lookup_email, 254) ||
    text(saved.conversation?.email, 254) || text(fields?.previous_email, 254));
  if (classify({ ...input, stage: "returning_completed" }).route === "handoff" ||
      (phase === "offered" && acceptsDoug(input.message))) {
    const token = draft?.manychatKey || Deno.env.get("INSTAGRAM_DM_MANYCHAT_API_KEY");
    const handoffFlow = draft?.handoffFlow || Deno.env.get("INSTAGRAM_DM_HANDOFF_FLOW_NS");
    if (token && handoffFlow && /^content[0-9A-Za-z_]+$/.test(handoffFlow) &&
        await sendHelper(contact, token, handoffFlow) === "accepted") {
      await releaseStage(contact, pilot, { stage: "handoff", returning_phase: "assigned" });
      return plain("Absolutely! I'll have Doug reach out to you 😊");
    }
    return plain(addressed("You can keep working through your next steps in PREPHUB while we get you help."));
  }
  if (!phase) {
    await releaseStage(contact, pilot, { stage: "returning_completed", returning_phase: "asked" });
    return plain(addressed(returningWelcome));
  }

  const answer = await draftDotReply({
    apiKey: Deno.env.get("OPENAI_API_KEY"), stage: "returning_completed", message: input.message,
    history: input.history, readinessStatus: status ? { score: status.score, areaKeys: status.areaKeys } : null,
    returningGuided: phase === "guided",
  }).catch(() => null);
  if (phase === "guided" && (answer?.disposition === "needs_doug" || pressingForHelp(input.message))) {
    await releaseStage(contact, pilot, { returning_phase: "offered" });
    return plain(addressed(returningOffer));
  }
  const guidance = "Open PREPHUB to see your readiness score, the areas left to work on, and the plans available to you.";
  const drafted = answer?.reply && !restartLanguage.test(answer.reply) ? answer.reply : "";
  await releaseStage(contact, pilot, { returning_phase: "guided" });
  return plain(addressed(drafted ? `${drafted}\n\n${guidance}` : guidance));
}

async function lateDynamicReply(contact: string, pilot: boolean, draft: PilotConfig | null, payload: Record<string, unknown>, input: Input) {
  const lateReply = (reply: ReturnType<typeof instagramCardBlock>) => json(withDotRoute(reply, "late"));
  if (!input.message) return lateReply(emptyPilot());
  const fields = await releaseStage(contact, pilot);
  const since = text(fields?.reset_at, 40);
  const saved = await storedConversation(contact, pilot, since);
  if (fields?.stage === "handoff" || saved.conversation?.handoff) return lateReply(emptyPilot());
  const previousEmail = text(fields?.previous_email, 254) || input.previousEmail;
  const aliases: Record<string, string> = { awaiting_score: "readiness", awaiting_email: "email", awaiting_area: "area" };
  const savedStage = text(fields?.stage, 40) || text(saved.conversation?.conversation_stage, 40) || input.stage;
  const stage = aliases[savedStage] ?? savedStage;
  const history = [...saved.thread, ...(since ? [] : input.history)];
  const turn = { ...input, stage, history, previousEmail, late: true, storedHistoryLoaded: true };
  const emailTurn = Boolean(cleanEmail(input.message, previousEmail)) || /[^\s@]+@[a-z0-9]/i.test(input.message)
    || (stage === "email" && declinesEmail(input.message));
  const suppliedId = text(payload.event_id, 150);
  const event = eventId.test(suppliedId) ? suppliedId : crypto.randomUUID();
  const handle = text(payload.ig_handle, 31).replace(/^@/, "");
  const stored = await db.rpc("ig_dm_record_event", { p_event: {
    contact_id: contact, event_id: "dot-late:" + event, direction: "inbound",
    is_test: pilot, occurred_at: new Date().toISOString(), body: privateText(input.message),
    ig_username: /^[a-z0-9._]{1,30}$/i.test(handle) ? handle : null,
  }, p_fields: {} });
  if (stored.error) console.warn("instagram_dot_inbound_history_unavailable");
  if (completedLead(fields, saved.conversation, { ...turn, stage: input.stage || turn.stage }, payload)) {
    return json(await returningReply(contact, pilot, draft, payload, fields, saved, turn));
  }
  const manualScore = stage === "manual_score" ? parseManualScore(input.message) : null;
  if (manualScore !== null) return await manualScoreReply(contact, pilot, manualScore, payload);
  if (emailTurn) return await lookupReply(contact, pilot, draft, payload, turn, fields);

  const status = await lookupStatus(cleanEmail(text(fields?.lookup_email, 254) || saved.conversation?.email || ""));
  const current = stage && stage !== "hello" ? stage : status ? status.score === 100 ? "awaiting_application" : "area" : "returning";
  const choice = classify({ ...turn, stage: current });
  const priorEmoji = lastMessageEmoji(history);
  if (choice.route === "ask_email") {
    await releaseStage(contact, pilot, { stage: "awaiting_email", email_misses: 0 });
    return lateReply(instagramCardBlock(askEmail, priorEmoji));
  }
  const answer = await offScript({ ...turn, stage: current }, next => dotAnswer({
    ...next, status: status ? { score: status.score, areaKeys: status.areaKeys } : undefined,
  }, contact, pilot));
  if (answer.action === "handoff") {
    const delivery = inviteDelivery(draft);
    if (delivery && draft?.handoffFlow && await sendHelper(contact, delivery.apiKey, draft.handoffFlow) === "accepted") {
      await releaseStage(contact, pilot, { stage: "handoff" });
      return lateReply(instagramCardBlock({ text: "Absolutely! I'll have Doug reach out to you 😊" }, priorEmoji));
    }
  }
  if (answer.action === "pause" || answer.action === "close") {
    await releaseStage(contact, pilot, { stage: answer.action === "pause" ? "paused" : "closed" });
  }
  const reply = answer.bubble?.text || answer.reply || "I’m here if you have a question.";
  return lateReply(instagramCardBlock({ text: reply }, priorEmoji));
}


const verifiedQcReplies = new WeakMap<Response, Pick<ReadinessStatus, "score" | "areaKeys">>();

function qcMetadata(payload: Record<string, unknown>, pilot: boolean) {
  const handle = text(payload.ig_handle, 31).replace(/^@/, "");
  return {
    first_name: firstName(text(payload.first_name, 100)),
    ig_handle: /^[a-z0-9._]{1,30}$/i.test(handle) ? handle : null,
    pilot,
  };
}

async function qcEventId(prefix: string, contact: string, pilot: boolean, event: string, supplied: string) {
  if (!supplied) return crypto.randomUUID();
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256",
    encoder.encode(JSON.stringify([prefix, contact, pilot, event, supplied]))));
  return prefix + ":" + Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

async function recordQcEvent(event: Record<string, unknown>, timeout: number) {
  const result = await db.rpc("dot_qc_record_event", { p_event: event })
    .abortSignal(AbortSignal.timeout(timeout));
  if (result.error) throw new Error("QC event storage failed");
  return result.data;
}

async function qcInboundContact(contact: string, token?: string) {
  if (!token) return {};
  try {
    const response = await fetch("https://api.manychat.com/fb/subscriber/getInfo?subscriber_id=" + contact, {
      headers: { authorization: "Bearer " + token },
      redirect: "error",
      signal: AbortSignal.timeout(2000),
    });
    if (!response.ok) return {};
    const result = await response.json();
    const subscriber = result?.data;
    if (result?.status !== "success" || String(subscriber?.id) !== contact ||
      !Array.isArray(subscriber.tags) ||
      !subscriber.tags.every((tag: { name?: string } | null) => typeof tag?.name === "string")) return {};

    const subscribedAt = typeof subscriber.subscribed === "string" ? Date.parse(subscriber.subscribed) : NaN;
    return {
      started_flow: subscriber.tags.some((tag: { name: string }) => tag.name === "Started flow"),
      subscribed_at: Number.isFinite(subscribedAt) ? new Date(subscribedAt).toISOString() : null,
    };
  } catch {
    console.warn("instagram_dot_qc_contact_snapshot_unavailable");
    return {};
  }
}

async function captureQcEvent(contact: string, pilot: boolean, payload: Record<string, unknown>, token?: string) {
  const event = text(payload.event, 24);
  const message = text(payload.message, 2500);
  const step = event === "step1_sent" ? "step1" : text(payload.step, 80);
  if (!["inbound", "step1_sent", "step_sent"].includes(event) ||
    (event === "step_sent" && !step)) {
    return json({ error: "Invalid QC event" }, 400);
  }
  const supplied = text(payload.event_id, 150);
  if (supplied && !eventId.test(supplied)) return json({ error: "Invalid QC event ID" }, 400);
  const occurredAt = new Date().toISOString();
  const inboundContact = event === "inbound" && !pilot ? await qcInboundContact(contact, token) : {};
  const entry = await recordQcEvent({
    event_id: await qcEventId("manychat", contact, pilot, event, supplied),
    contact_id: contact,
    event_kind: event === "inbound" ? "inbound" : "step",
    occurred_at: occurredAt,
    step: step || null,
    body: privateText(message),
    meta: { ...qcMetadata(payload, pilot), ...inboundContact,
      actor: event === "inbound" ? "lead" : "manychat", source_event: event },
  }, 2500);
  return entry === false ? json({ error: "QC event rejected" }, 400) : json({ ok: true });
}

async function watchDotCallback(
  callback: () => Promise<Response>, contact: string, pilot: boolean, payload: Record<string, unknown>,
) {
  const response = await callback().catch(() => {
    console.warn("instagram_dot_callback_failed");
    return json({ error: "Temporarily unavailable" }, 503);
  });
  if (response.status !== 200) {
    if (!pilot) {
      try {
        await recordQcEvent({
          event_id: crypto.randomUUID(),
          contact_id: contact,
          event_kind: "tag",
          occurred_at: new Date().toISOString(),
          meta: { ...qcMetadata(payload, pilot), actor: "dot", source_event: text(payload.action, 40),
            callback_error: true, status: response.status },
        }, 1000);
      } catch {
        console.warn("instagram_dot_qc_failure_observation_failed");
      }
    }
    return response;
  }
  return await observeDotReply(response, contact, pilot, payload);
}

async function observeDotReply(response: Response, contact: string, pilot: boolean, payload: Record<string, unknown>) {
  try {
    const data = await response.clone().json();
    const messages = data.version === "v2" && Array.isArray(data.content?.messages)
      ? data.content.messages
      : data.bubble?.text || data.bubble?.title ? [{
        type: "text", text: data.bubble.text || [data.bubble.title, data.bubble.line].filter(Boolean).join("\n\n"),
        buttons: data.bubble.buttons ?? (data.bubble.link ? [data.bubble.link] : []),
      }] : [];
    const sentText = messages.filter((message: Record<string, unknown>) => message?.type === "text" && typeof message.text === "string")
      .map((message: { text: string }) => message.text).join("\n\n");
    if (!sentText) return response;
    const route = data.content?.actions?.find((action: { field_name?: string }) => action.field_name === "Dot Route")?.value ?? data.route;
    const verified = verifiedQcReplies.get(response);
    const supplied = text(payload.event_id, 150);
    await recordQcEvent({
      event_id: await qcEventId("dot", contact, pilot, text(payload.action, 40), eventId.test(supplied) ? supplied : ""),
      contact_id: contact,
      event_kind: "outbound",
      occurred_at: new Date().toISOString(),
      step: text(payload.stage, 80) || null,
      body: privateText(sentText),
      meta: {
        ...qcMetadata(payload, pilot), actor: "dot", source_event: text(payload.action, 40),
        route, verified_score: verified?.score, verified_areas: verified?.areaKeys,
        text_messages: messages.filter((message: { type?: string }) => message?.type === "text").length,
        buttons: messages.reduce((count: number, message: { buttons?: unknown[] }) =>
          count + (Array.isArray(message?.buttons) ? message.buttons.length : 0), 0),
        quick_replies: Array.isArray(data.content?.quick_replies) ? data.content.quick_replies.length : 0,
        card: messages.some((message: { type?: string }) => ["cards", "card"].includes(message?.type ?? "")),
      },
    }, 900);
  } catch {
    console.warn("instagram_dot_qc_reply_observation_failed");
  }
  return response;
}

function verifiedQcReply(response: Response, value: ReadinessStatus) {
  verifiedQcReplies.set(response, { score: value.score, areaKeys: value.areaKeys });
  return response;
}

Deno.serve(async (request) => {
  const url = new URL(request.url);
  if (request.method === "GET" && url.pathname.endsWith("/live-tap")) return redirectInvite(request, url);
  if (request.method === "GET" && url.pathname.endsWith("/booking-tap")) return redirectBooking(request, url);
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const nightly = url.pathname.endsWith("/nightly");
  const inboundBridge = url.pathname.endsWith("/pilot-inbound");
  if (inboundBridge) {
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!serviceKey || request.headers.get("authorization") !== `Bearer ${serviceKey}`) return json({ error: "Unauthorized" }, 401);
    try {
      const draft = await pilotConfig();
      const payload = await request.json();
      if (!draft || payload?.contact_id !== draft.contact) return json({ handled: false }, 404);
      return await handleInbound(draft.contact, payload, draft, true);
    } catch {
      return json({ error: "Pilot reply temporarily unavailable" }, 503);
    }
  }

  const candidate = request.headers.get("X-Instagram-Backbone-Key");
  const draft = !nightly && /^[a-f0-9]{64}$/.test(candidate ?? "") ? await pilotConfig() : null;
  if (!await authorized(request, nightly, draft)) return json({ error: "Unauthorized" }, 401);
  const mode = draft ? (request.headers.get("X-Instagram-Backbone-Scope") === "pilot" ? "pilot" : "live")
    : Deno.env.get("INSTAGRAM_DM_BACKBONE_MODE");
  if (mode !== "pilot" && mode !== "live") return json({ error: "Unavailable" }, 503);

  try {
    if (nightly) return json({ status: "manychat_owns_timing" });
    const raw = await request.text();
    if (raw.length > 64_000) return json({ error: "Request too large" }, 413);
    let payload;
    try { payload = JSON.parse(raw); } catch { return json({ error: "Invalid JSON" }, 400); }
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) return json({ error: "Invalid request" }, 400);

    const action = text(payload.action, 40);
    if (action !== "get_prephub_status") return json({ ok: true, dot_disabled: true });
    const rawContact = payload.contact_id;
    // ManyChat can render its Contact ID variable as either a JSON number or string.
    const contact = typeof rawContact === "number" && Number.isSafeInteger(rawContact)
      ? String(rawContact)
      : text(rawContact, 32);
    const validContact = /^\d{1,16}$/.test(contact) && Number.isSafeInteger(Number(contact)) && Number(contact) > 0;
    const pilotContact = draft?.contact ?? Deno.env.get("INSTAGRAM_DM_PILOT_CONTACT");
    const liveCallback = action === "qc_event" || action === "get_prephub_status" || action === "late_reply";
    if (!validContact || (mode === "pilot" && contact !== pilotContact && !liveCallback)) {
      if (liveCallback) console.warn("instagram_live_callback_contact_id_invalid");
      return json({ error: "Contact unavailable" }, 403);
    }
    // A callback for a real subscriber uses live data even if ManyChat sends the pilot scope header.
    const pilot = mode === "pilot" && contact === pilotContact;
    if (action === "qc_event") {
      const token = draft?.manychatKey || Deno.env.get("INSTAGRAM_DM_MANYCHAT_API_KEY") || Deno.env.get("MANYCHAT_API_KEY");
      return await captureQcEvent(contact, pilot, payload, token);
    }
    const state = text(payload.state, 4);
    const input: Input = {
      stage: text(payload.stage, 24), message: text(payload.message, 2500),
      previousEmail: text(payload.previous_email, 254), sharedAd: payload.shared_ad === true,
      history: Array.isArray(payload.history) ? payload.history : [],
    };
    const stageRequired = action === "classify" || action === "off_script" || action === "save_fields";
    if (stageRequired && !allowedStages.has(input.stage)) return json({ error: "Invalid stage" }, 400);

    const priorEmoji = lastMessageEmoji(input.history);
    if (action === "late_reply") {
      return await watchDotCallback(
        () => lateDynamicReply(contact, pilot, draft, { ...payload, dynamic_block: true }, input), contact, pilot, payload,
      );
    }
    if (action === "route_message" && draft) {
      const event = text(payload.event_id, 180) ||
        Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",
          encoder.encode(contact + "\0" + input.message + "\0" + Math.floor(Date.now() / 30000)))),
          byte => byte.toString(16).padStart(2, "0")).join("");
      return await handleInbound(contact, { ...payload, event_id: event, inline: true }, draft, pilot);
    }
    if (action === "mark_program_stage" && draft && Object.hasOwn(states, state)) {
      await releaseStage(contact, pilot, { stage: "interest", state });
      return json({ status: "saved" });
    }
    if (action === "mark_awaiting_score" && draft) {
      await releaseStage(contact, pilot, { stage: "awaiting_score" });
      return json({ status: "saved" });
    }
    if (action === "classify") return json(classify(input));
    if (action === "off_script") {
      const answer = await offScript(input, turn => dotAnswer(turn, contact, pilot));
      if (answer.action === "none" || answer.action === "handoff") return json(answer);
      const firstQuestion = input.stage === "hello" && answer.action === "resume";
      return json({
        ...answer,
        bubble: presentBubble(firstQuestion ? greeting(text(payload.first_name, 100), answer.reply || "It starts with where you’re buying.") : resumeBubble(answer), priorEmoji),
      });
    }
    if (action === "first_invite_timeout") {
      const delivery = inviteDelivery(draft);
      if (!delivery) return json({ status: "awaiting_wiring" }, 503);
      const claim = check(await db.rpc("instagram_dm_backbone_claim_invite", {
        p_token: null, p_contact: contact, p_pilot: pilot, p_reason: "timeout",
      })) as InviteClaim | null;
      return json({ status: claim ? await deliverInvite(claim, delivery, pilot) : "already_handled" });
    }
    if (action === "next_live_event" || action === "program_card") {
      const isLive = action === "next_live_event";
      const selectedState = isLive
        ? check(await db.rpc("instagram_dm_backbone_invite_state", {
          p_contact: contact, p_pilot: pilot, p_state: payload.first === true ? state : null,
        }))
        : state;
      if (typeof selectedState !== "string" || !Object.hasOwn(states, selectedState)) {
        return json({ error: "Invalid state" }, 400);
      }
      const now = Date.now();
      const images = await cardsForState(selectedState, {
        now,
        storageBaseUrl: Deno.env.get("INSTAGRAM_DM_CARD_STORAGE_BASE_URL") ??
          project + "/storage/v1/object/public/prephub-instagram-cards/",
      });
      const event = isLive ? nextLiveEvent(now) : null;
      let tapUrl = links.live;
      if (event && inviteDelivery(draft)) {
        const token = check(await db.rpc("instagram_dm_backbone_issue_invite", {
          p_contact: contact, p_pilot: pilot, p_first: payload.first === true,
        }));
        if (typeof token !== "string") return json({ error: "Invite unavailable" }, 503);
        const relay = new URL("/functions/v1/instagram-dm-backbone/live-tap", project);
        relay.searchParams.set("tap", token);
        tapUrl = relay.href;
      }
      const bubble = event
        ? liveInvite(selectedState, event, images.live_image_url, payload.first === true, tapUrl)
        : program(selectedState, images.program_image_url);
      if (!bubble) return json({ error: "Card unavailable" }, 503);
      if (draft) await releaseStage(contact, pilot, { state: selectedState,
        stage: !isLive ? "interest" : payload.first === true ? "first_live" : "timeline_live" });

      return payload.dynamic_block === true
        ? json(instagramCardBlock(bubble, priorEmoji))
        : json({ ...event, ...images, bubble: presentBubble(bubble, priorEmoji) });
    }
    if (action === "plan_request") {
      const name = text(payload.name, 120);
      const handle = text(payload.ig_handle, 31).replace(/^@/, "").toLowerCase();
      const plan = text(payload.plan_name, 100).toLowerCase();
      const plans = new Map([
        ["instant credit prep plan", "self"], ["credit review + plan", "review"],
        ["instant prep plan", "self"], ["agent review + plan", "review"],
        ["first-time homebuyer credit pathway", "full"], ["credit sweep + tradeline assessment", "sweep"],
      ]);
      const key = plans.get(plan);
      if (!name || !/^[a-z0-9._]{1,30}$/.test(handle) || !key) return json({ error: "Invalid plan request" }, 400);
      const testContact = String(check(await db.rpc("instagram_dm_pilot_contact")) ?? "");
      const status = check(await db.rpc("instagram_dm_request_credit_plan", {
        p_contact: contact, p_pilot: contact === testContact,
        p_name: name, p_handle: handle, p_plan: key,
      }));
      if (status === "saved" || status === "already_requested") {
        const planUrl = new URL("/prephub/", "https://www.dpahelpcenter.com");
        planUrl.searchParams.set("view", "credit");
        planUrl.searchParams.set("credit_plan", key);
        return json({ saved: true, status, plan_url: planUrl.href });
      }
      return json({ saved: false, status }, 409);
    }
    if (action === "get_prephub_status") {
      return await watchDotCallback(() => lookupReply(contact, pilot, draft, payload, input), contact, pilot, payload);
    }

    if (action === "record_message") {
      const providerId = text(payload.event_id, 181);
      const direction = payload.direction;
      const body = text(payload.body, 4000);
      const occurred = Date.parse(text(payload.occurred_at, 40));
      if (!eventId.test(providerId) || (direction !== "inbound" && direction !== "outbound")
        || !body || !Number.isFinite(occurred) || occurred > Date.now()) {
        return json({ error: "Invalid provider message" }, 400);
      }
      const occurredAt = new Date(occurred).toISOString();
      const saved = check(await db.rpc("ig_dm_record_event", {
        p_event: { contact_id: contact, event_id: providerId, direction, is_test: pilot,
          occurred_at: occurredAt, body },
        p_fields: {},
      })) as { duplicate?: boolean };
      return json({ recorded: true, duplicate: saved.duplicate === true });
    }
    if (action === "returning_lead") {
      const id = text(payload.event_id, 181);
      if (!eventId.test(id)) return json({ error: "Event ID required" }, 400);
      const context = check(await db.rpc("instagram_dm_backbone_context", { p_contact: contact, p_pilot: pilot }));
      if (!context) return json({ action: "none" });
      const snapshot = conversationState(context, Date.now());
      if (!snapshot.inbound || snapshot.inbound.event_id !== id || !snapshot.returning) return json({ action: "none" });
      const saved = check(await db.rpc("instagram_dm_backbone_summary", {
        p_contact: contact, p_pilot: pilot, p_inbound: snapshot.inbound.id, p_summary: snapshot.summary,
      }));
      return json(saved ? await nextFromSavedStep(snapshot, turn => dotAnswer(turn, contact, pilot)) : { action: "none" });
    }
    if (action === "advance_live_card") {
      const cardEvent = text(payload.card_event, 181);
      const clickEvent = text(payload.click_event, 181);
      if (!eventId.test(cardEvent) || (clickEvent && !eventId.test(clickEvent))) {
        return json({ error: "Invalid Live card event" }, 400);
      }
      const stage = check(await db.rpc("instagram_dm_backbone_advance_live", {
        p_contact: contact, p_pilot: pilot, p_card_event: cardEvent, p_click_event: clickEvent || null,
      }));
      if (stage !== "readiness" && stage !== "wrap") return json({ action: "none" });
      return json({ action: "advance", stage, bubble: presentBubble(stage === "readiness" ? readiness : wrap, priorEmoji) });
    }
    if (action === "plan") {
      const bubble = planReply(text(payload.plan, 20));
      return bubble ? json({ bubble: presentBubble(bubble, priorEmoji) }) : json({ error: "Invalid plan" }, 400);
    }
    if (action === "save_fields" || action === "handoff_to_doug") {
      const id = text(payload.event_id, 181);
      if (!eventId.test(id)) return json({ error: "Event ID required" }, 400);
      const fields: Record<string, unknown> = { stage: action === "handoff_to_doug" ? "handoff" : input.stage };
      if (input.stage === "first_live" || input.stage === "timeline_live") {
        const cardEvent = text(payload.card_event, 181);
        if (!eventId.test(cardEvent)) return json({ error: "Live card event ID required" }, 400);
        fields.live_card_event = cardEvent;
      }
      const plan = text(payload.plan, 20);
      const timeline = text(payload.timeline, 20);
      const score = typeof payload.score === "number" ? payload.score : Number.NaN;
      if (Object.hasOwn(states, state)) fields.state = state;
      if (Object.hasOwn(areas, plan)) fields.plan = plan;
      if (Number.isInteger(score) && score >= 0 && score <= 100) fields.score = score;
      if (Array.isArray(payload.areas)) fields.areas = Object.keys(areas).filter(area => payload.areas.includes(area));
      if (Object.hasOwn(timelines, timeline)) fields.timeline = timeline;
      const saved = check(await db.rpc("instagram_dm_backbone_save", {
        p_contact: contact, p_pilot: pilot, p_event: id, p_fields: fields,
        p_timeline_days: action === "save_fields" && input.stage === "timeline" && Object.hasOwn(timelines, timeline)
          ? timelines[timeline as keyof typeof timelines] : null,
      })) as { status: string };
      return json({ ...saved, assign_to_doug: action === "handoff_to_doug" && saved.status === "saved" });
    }

    return json({ error: "Unknown action" }, 400);
  } catch {
    console.error("Instagram DM backbone request unavailable");
    return json({ error: "Temporarily unavailable" }, 503);
  }
});
