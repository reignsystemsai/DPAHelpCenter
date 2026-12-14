import { draftDotReply } from "./dot-model.mjs";
import { addPathTags } from "./manychat-paths.mjs";
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.112.3";
import { classify, cleanEmail, firstName, links, nextLiveEvent, states, areas, timelines } from "./flow.mjs";
import { cardsForState } from "./cards.mjs";
import { offScript } from "./overseer.mjs";
import { instagramCardBlock } from "./manychat.mjs";
import { askEmail, greeting, prompts, liveInvite, manual, miss, planReply, program, readiness, resumeBubble, wrap } from "./copy.mjs";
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

type Input = { stage: string; message: string; previousEmail: string; sharedAd: boolean; history: unknown[]; late?: boolean };

async function dotAnswer(input: Input, contact: string, pilot: boolean) {
  const context = await db.rpc("instagram_dm_backbone_context", { p_contact: contact, p_pilot: pilot });
  if (context.error) console.error("instagram_dot_history_unavailable");
  const history = [...(Array.isArray(context.data?.thread) ? context.data.thread : []), ...(input.history ?? [])];
  const unique = new Map(history.map(turn => [JSON.stringify([
    turn?.direction ?? turn?.role, turn?.body ?? turn?.text ?? turn?.content, turn?.occurred_at ?? turn?.at,
  ]), turn]));
  return await draftDotReply({
    apiKey: Deno.env.get("OPENAI_API_KEY"), stage: (input.late ? "late reply; resume after " : "") + input.stage,
    message: input.message, history: [...unique.values()],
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
      if (assigned !== "rejected") return json(emptyPilot());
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

    const contact = text(payload.contact_id, 32);
    const pilot = mode === "pilot";
    if (!/^\d{1,16}$/.test(contact) || !Number.isSafeInteger(Number(contact)) || Number(contact) <= 0
      || (pilot && contact !== (draft?.contact ?? Deno.env.get("INSTAGRAM_DM_PILOT_CONTACT")))) {
      return json({ error: "Contact unavailable" }, 403);
    }
    const action = text(payload.action, 40);
    const state = text(payload.state, 4);
    const input: Input = {
      stage: text(payload.stage, 24), message: text(payload.message, 2500),
      previousEmail: text(payload.previous_email, 254), sharedAd: payload.shared_ad === true,
      history: Array.isArray(payload.history) ? payload.history : [],
    };
    const stageRequired = action === "classify" || action === "off_script" || action === "save_fields";
    if (stageRequired && !allowedStages.has(input.stage)) return json({ error: "Invalid stage" }, 400);

    const priorEmoji = lastMessageEmoji(input.history);
    if ((action === "route_message" || action === "late_reply") && draft) {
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
      if (status === "saved" || status === "already_requested") return json({ saved: true, status });
      return json({ saved: false, status }, 409);
    }
    if (action === "get_prephub_status") {
      const email = cleanEmail(input.message, input.previousEmail);
      const result = email ? check(await db.rpc("instagram_dm_backbone_status", {
        p_email: email,
      })) as { name: string; score: number; areaKeys: string[] } | null : null;
      const proposed = result && personalReadinessCard(result, null);
      if (!result || !proposed) {
        const fallback = payload.second_miss === true ? manual : miss;
        return payload.dynamic_block === true
          ? json(instagramCardBlock(fallback, priorEmoji))
          : json({ route: payload.second_miss === true ? "manual_score" : "email_retry",
            bubble: presentBubble(fallback, priorEmoji) });
      }
      const tagged = await addPathTags(contact, result.areaKeys,
        draft?.manychatKey ?? Deno.env.get("INSTAGRAM_DM_MANYCHAT_API_KEY"));
      if (!tagged) console.error("instagram_path_tags_not_applied");
      const image = await privateReadinessImage(result, draft);
      if (!image) return json({ error: "Personal readiness card temporarily unavailable" }, 503);
      if (draft) await releaseStage(contact, pilot, {
        stage: result.score === 100 ? "awaiting_application" : "awaiting_area",
        lookup_email: email, previous_email: email, email_misses: 0,
      });
      const bubble = { ...proposed, image };
      return payload.dynamic_block === true
        ? json(instagramCardBlock(bubble, priorEmoji))
        : json({ route: result.score === 100 ? "application" : "area", score: result.score,
          areas: result.areaKeys, path_tags_applied: tagged, bubble: presentBubble(bubble, priorEmoji) });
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
