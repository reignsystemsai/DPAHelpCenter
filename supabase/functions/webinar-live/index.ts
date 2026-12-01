import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import { AccessToken, RoomServiceClient, TrackSource } from "npm:livekit-server-sdk@2.20.1";

const origins = new Set(["https://www.dpahelpcenter.com", "https://dpahelpcenter.com"]);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const attendeeActions = new Set(["status", "join"]);
const hostActions = new Set(["setup", "start", "go-live", "heartbeat", "end"]);
const fields = "invite_key,session_id,host_id,state,lease_until";
const leaseDeadline = () => new Date(Date.now() + 75_000).toISOString();
const service = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

function streamingService() {
  const url = Deno.env.get("LIVEKIT_URL");
  const key = Deno.env.get("LIVEKIT_API_KEY");
  const secret = Deno.env.get("LIVEKIT_API_SECRET");
  if (!url || !key || !secret || !url.startsWith("wss://")) return null;
  return { url, key, secret, rooms: new RoomServiceClient(url.replace(/^wss:/, "https:"), key, secret) };
}

async function roomToken(provider: NonNullable<ReturnType<typeof streamingService>>, room: string, identity: string, host: boolean) {
  const token = new AccessToken(provider.key, provider.secret, { identity, ttl: "2m" });
  token.addGrant({
    room,
    roomJoin: true,
    canPublish: host,
    canSubscribe: !host,
    canPublishData: false,
    ...(host ? { canPublishSources: [TrackSource.CAMERA, TrackSource.MICROPHONE, TrackSource.SCREEN_SHARE, TrackSource.SCREEN_SHARE_AUDIO] } : {}),
  });
  return { url: provider.url, token: await token.toJwt() };
}

Deno.serve(async (request) => {
  const origin = request.headers.get("origin");
  const headers = new Headers({ "Cache-Control": "no-store", Vary: "Origin", "Content-Type": "application/json" });
  if (origin && origins.has(origin)) headers.set("Access-Control-Allow-Origin", origin);
  headers.set("Access-Control-Allow-Headers", "authorization, apikey, content-type");
  headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
  const send = (data: object, status = 200) => new Response(JSON.stringify(data), { status, headers });
  const fail = (error: string, status: number) => send({ error }, status);
  if (origin && !origins.has(origin)) return fail("Origin unavailable.", 403);
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (request.method !== "POST") return fail("Method unavailable.", 405);
  if (Number(request.headers.get("content-length")) > 4096) return fail("Invalid request.", 413);

  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body.webinarId !== "string" || !uuid.test(body.webinarId)) {
      return fail("Invalid webinar link.", 400);
    }
    const { action, webinarId, invite, session } = body;
    if (!attendeeActions.has(action) && !hostActions.has(action)) return fail("Invalid action.", 400);

    let ownerId = "";
    if (hostActions.has(action)) {
      const bearer = request.headers.get("authorization")?.match(/^Bearer (.+)$/i)?.[1];
      if (!bearer) return fail("Sign in to the Manager first.", 401);
      const { data: auth, error: authError } = await service.auth.getUser(bearer);
      if (authError || !auth.user) return fail("Sign in to the Manager first.", 401);
      const { data: member, error } = await service.from("manager_members").select("user_id")
        .eq("user_id", auth.user.id).eq("active", true).eq("role", "owner").maybeSingle();
      if (error) throw error;
      if (!member) return fail("Only the Manager owner can host a broadcast.", 403);
      ownerId = member.user_id;
    } else if (typeof invite !== "string" || !uuid.test(invite)) {
      return fail("This attendee link is unavailable.", 404);
    }

    const rooms = () => service.from("webinar_live_rooms");
    const provider = streamingService();
    if (action === "setup") {
      const { data: webinar, error: webinarError } = await service.from("webinars").select("title,status")
        .eq("id", webinarId).maybeSingle();
      if (webinarError) throw webinarError;
      if (!webinar || webinar.status === "archived") return fail("This webinar is unavailable.", 404);
      const { error: insertError } = await rooms().upsert({ webinar_id: webinarId }, {
        onConflict: "webinar_id", ignoreDuplicates: true,
      });
      if (insertError) throw insertError;
      const { data, error } = await rooms().select(fields).eq("webinar_id", webinarId).single();
      if (error) throw error;
      return send({ title: webinar.title, invite: data.invite_key, configured: !!provider });
    }

    let lookup = rooms().select(fields).eq("webinar_id", webinarId);
    if (attendeeActions.has(action)) lookup = lookup.eq("invite_key", invite);
    const { data: room, error: loadError } = await lookup.maybeSingle();
    if (loadError) throw loadError;
    if (!room) return fail("This room is unavailable.", 404);
    const liveLease = Date.parse(room.lease_until) > Date.now();
    const roomName = `dpa-${room.session_id}`;

    if (attendeeActions.has(action)) {
      const state = room.state === "live" && liveLease && provider ? "live"
        : room.state === "ended" || (room.state === "live" && !liveLease) ? "ended" : "waiting";
      if (action === "status") {
        const { data: webinar, error } = await service.from("webinars").select("title,status")
          .eq("id", webinarId).maybeSingle();
        if (error) throw error;
        if (!webinar || webinar.status === "archived") return fail("This webinar is unavailable.", 404);
        return send({ title: webinar.title, state, session: state === "live" ? room.session_id : null });
      }
      if (state !== "live" || !provider) return fail("The broadcast is waiting for the host.", 409);
      const { data: webinar, error } = await service.from("webinars").select("status").eq("id", webinarId).maybeSingle();
      if (error) throw error;
      if (!webinar || webinar.status === "archived") return fail("This webinar is unavailable.", 404);
      return send({ ...await roomToken(provider, roomName, `viewer-${crypto.randomUUID()}`, false), session: room.session_id });
    }

    if (action === "end") {
      if (room.session_id !== session || room.host_id !== ownerId) return fail("This host session has ended.", 409);
      const { error } = await rooms().update({ state: "ended", lease_until: new Date().toISOString() })
        .eq("webinar_id", webinarId).eq("session_id", session).eq("host_id", ownerId);
      if (error) throw error;
      if (provider) await provider.rooms.deleteRoom(roomName).catch(() => {});
      return send({ state: "ended" });
    }

    if (!provider) return fail("Live streaming is awaiting its provider connection.", 503);
    const { data: webinar, error: webinarError } = await service.from("webinars").select("status")
      .eq("id", webinarId).maybeSingle();
    if (webinarError) throw webinarError;
    if (!webinar || webinar.status === "archived") return fail("This webinar is unavailable.", 404);

    if (action === "start") {
      const nextSession = crypto.randomUUID();
      const credentials = await roomToken(provider, `dpa-${nextSession}`, ownerId, true);
      const { data, error } = await rooms().update({
        state: "starting", session_id: nextSession, host_id: ownerId, lease_until: leaseDeadline(),
      }).eq("webinar_id", webinarId).lte("lease_until", new Date().toISOString()).select("session_id").maybeSingle();
      if (error) throw error;
      if (!data) return fail("A host is already setting up or broadcasting this webinar.", 409);
      if (room.session_id) await provider.rooms.deleteRoom(roomName).catch(() => {});
      return send({ ...credentials, session: nextSession });
    }

    if (!liveLease || room.session_id !== session || room.host_id !== ownerId) {
      return fail("This host session has ended.", 409);
    }
    if (action === "go-live") {
      const participant = await provider.rooms.getParticipant(roomName, ownerId);
      if (!participant.tracks.some((track) => !track.muted)) return fail("Turn on a camera, mic, or screen first.", 409);
    }
    const { data, error } = await rooms().update({
      lease_until: leaseDeadline(),
      ...(action === "go-live" ? { state: "live" } : {}),
    }).eq("webinar_id", webinarId).eq("session_id", session).eq("host_id", ownerId)
      .eq("state", action === "go-live" ? "starting" : "live").gt("lease_until", new Date().toISOString())
      .select("state").maybeSingle();
    if (error) throw error;
    if (!data) return fail("This host session has ended.", 409);
    return send(data);
  } catch {
    return fail("The live room could not complete that request. Try again.", 502);
  }
});
