import { createClient } from "npm:@supabase/supabase-js@2.112.3";
import { AccessToken, TrackSource } from "npm:livekit-server-sdk@2.20.1";
import { RoomAgentDispatch, RoomConfiguration } from "npm:@livekit/protocol@1.45.0";

const AGENT = "lifestyle-voice";
const MAX_SESSION_SECONDS = 600;

Deno.serve(async (request) => {
  const origin = request.headers.get("origin");
  const allowed = new Set(["https://lifestylesix.com", ...(Deno.env.get("LIFESTYLE_VOICE_PREVIEW_ORIGIN") ? [Deno.env.get("LIFESTYLE_VOICE_PREVIEW_ORIGIN")!] : [])]);
  const headers = {
    "cache-control": "private, no-store",
    ...(origin && allowed.has(origin) ? {"access-control-allow-origin": origin, "vary": "origin",
      "access-control-allow-headers": "authorization, apikey, content-type",
      "access-control-allow-methods": "POST, OPTIONS"} : {}),
  };
  const reply = (payload: unknown, status: number) => Response.json(payload, {status, headers});
  if (origin && !allowed.has(origin)) return reply({error:"origin_not_allowed"},403);
  if (request.method === "OPTIONS") return new Response(null,{status:204,headers});
  if (request.method !== "POST") return reply({error:"method_not_allowed"},405);
  if (Deno.env.get("LIFESTYLE_VOICE_ENABLED") !== "true") return reply({error:"voice_disabled"},503);

  const bearer = /^Bearer (\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!bearer) return reply({error:"sign_in_required"},401);
  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const livekitUrl = Deno.env.get("LIVEKIT_URL");
  const livekitKey = Deno.env.get("LIVEKIT_API_KEY");
  const livekitSecret = Deno.env.get("LIVEKIT_API_SECRET");
  if (!url || !serviceKey || !livekitUrl?.startsWith("wss://") || !livekitKey || !livekitSecret) {
    return reply({error:"voice_unavailable"},503);
  }
  const db = createClient(url,serviceKey,{auth:{persistSession:false}});
  const signedIn = await db.auth.getUser(bearer);
  if (signedIn.error || !signedIn.data.user) return reply({error:"sign_in_required"},401);
  const member = await db.from("manager_members").select("role")
    .eq("user_id",signedIn.data.user.id).eq("active",true).maybeSingle();
  if (member.error || member.data?.role !== "owner") return reply({error:"owner_required"},403);

  const id = crypto.randomUUID();
  const room = "lifestyle-voice-" + id;
  const ownerIdentity = "lifestyle-owner-" + id;
  const token = new AccessToken(livekitKey,livekitSecret,{identity:ownerIdentity,ttl:60});
  token.addGrant({roomJoin:true,room,canPublish:true,canPublishSources:[TrackSource.MICROPHONE],canSubscribe:true,
    canPublishData:true,canUpdateOwnMetadata:false});
  token.roomConfig = new RoomConfiguration({maxParticipants:2,emptyTimeout:30,departureTimeout:5,
    agents:[new RoomAgentDispatch({agentName:AGENT,metadata:JSON.stringify({ownerIdentity})})]});
  return reply({url:livekitUrl,token:await token.toJwt(),agentIdentity:AGENT,maxSessionSeconds:MAX_SESSION_SECONDS},200);
});
