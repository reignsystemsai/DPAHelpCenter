import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.4";
import { sendWebinarMail, signedOptOut, verifyResend } from "../_shared/webinar-email.ts";

const origin = "https://www.dpahelpcenter.com";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const clean = (value: unknown, max = 320) => typeof value === "string" ? value.trim().slice(0, max) : "";
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const publicSettings = (settings: any) => ({
  nmls: settings?.nmls || "", business_name: settings?.business_name || "DPA Help Center", social_links: settings?.social_links || [],
});
async function suppress(db: any, email: string, reason: string) {
  const { error } = await db.from("prephub_email_suppressions").upsert({ email, reason }, { ignoreDuplicates: true });
  if (error) throw error;
}
function equal(left: string, right: string) {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let i = 0; i < left.length; i++) difference |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return difference === 0;
}
Deno.serve(async (request) => {
  const url = new URL(request.url);
  const visitor = request.headers.get("origin") || "";
  const headers = {
    "Access-Control-Allow-Origin": /^(https:\/\/(www\.)?dpahelpcenter\.com|https:\/\/dpahelpcenter(-pr-\d+)?\.onrender\.com)$/.test(visitor) ? visitor : origin,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", Vary: "Origin",
  };
  const json = (body: unknown, status = 200) => Response.json(body, { status, headers });
  if (request.method === "OPTIONS") return new Response(null, { headers });
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const db = createClient(Deno.env.get("SUPABASE_URL")!, key, { auth: { persistSession: false } });
  const action = url.searchParams.get("action");
  try {
    if (action === "worker" && request.method === "POST") {
      const { data: secret, error } = await db.rpc("prephub_webinar_worker_secret");
      if (error) throw error;
      if (!secret || !equal(request.headers.get("x-worker-secret") || "", secret)) return json({ error: "Unauthorized" }, 401);
      await sendWebinarMail(db, url, key);
      return json({ ok: true });
    }
    if (action === "resend" && request.method === "POST") {
      const raw = await request.text();
      if (!await verifyResend(request.headers, raw)) return json({ error: "Unauthorized" }, 401);
      const event = JSON.parse(raw);
      const tracked: Record<string, string> = { sent: "sent", delivered: "delivered", opened: "opened", clicked: "clicked", bounced: "failed", complained: "failed", failed: "failed" };
      const kind = clean(event.type).split(".")[1];
      if (kind === "bounced" || kind === "complained") {
        for (const email of event.data?.to || []) {
          const normalized = clean(email).toLowerCase();
          if (emailPattern.test(normalized)) await suppress(db, normalized, kind);
        }
      }
      if (tracked[kind] && event.data?.email_id) {
        const { error } = await db.rpc("record_prephub_resend_event", { p_provider_id: event.data.email_id, p_status: tracked[kind], p_kind: kind });
        if (error) throw error;
      }
      return json({ ok: true });
    }
    if (action === "unsubscribe") {
      const email = clean(url.searchParams.get("email")).toLowerCase();
      if (!emailPattern.test(email) || !equal(url.searchParams.get("sig") || "", await signedOptOut(email, key))) return json({ error: "Invalid link" }, 400);
      if (request.method === "POST") {
        await suppress(db, email, "unsubscribe");
        if ((request.headers.get("content-type") || "").includes("urlencoded")) return new Response("You have been unsubscribed.", { headers });
        return json({ ok: true });
      }
      if (request.method === "GET") return new Response('<!doctype html><meta charset="utf-8"><title>Unsubscribe from PrepHub</title><h1>Unsubscribe from PrepHub emails</h1><form method="post"><button>Unsubscribe</button></form>', { headers: { ...headers, "Content-Type": "text/html; charset=utf-8" } });
    }
    if (action === "recording-progress" && request.method === "POST") {
      const raw = await request.text();
      if (raw.length > 2048) return json({error:"Invalid watch progress."},413);
      const progress = (() => { try { return JSON.parse(raw); } catch { return null; } })();
      if (!progress || !uuid.test(progress.webinar_id) || !uuid.test(progress.watch_id)) {
        return json({error:"Invalid watch progress."},400);
      }
      const accessToken = request.headers.get("authorization")?.match(/^Bearer (.+)$/i)?.[1];
      const user = accessToken ? (await db.auth.getUser(accessToken)).data.user : null;
      const {data,error} = await db.rpc("record_webinar_recording_progress",{
        p_webinar:progress.webinar_id,
        p_watch:progress.watch_id,
        p_seconds:Math.min(86400,Math.max(0,Math.floor(Number(progress.seconds)||0))),
        p_user:user?.id ?? null,
        p_cta:clean(progress.cta_id,40)||null,
        p_position:Math.min(86400,Math.max(0,Math.floor(Number(progress.position)||0))),
        p_token:typeof progress.token==="string"&&uuid.test(progress.token)?progress.token:null,
      });
      if (error) throw error;
      return json({ok:data},data ? 200 : 404);
    }
    if (action === "watch-session" && request.method === "POST") {
      if (Number(request.headers.get("content-length")) > 2048) return json({error:"Invalid watch session."},413);
      const visit = await request.json().catch(() => null);
      if (!visit || typeof visit.webinar_id !== "string" || !uuid.test(visit.webinar_id) ||
          typeof visit.watch_id !== "string" || !uuid.test(visit.watch_id) ||
          !["on_demand","live"].includes(visit.kind)) return json({error:"Invalid watch session."},400);
      const live = visit.kind === "live";
      if (live && (typeof visit.session !== "string" || !uuid.test(visit.session) ||
                   typeof visit.invite !== "string" || !uuid.test(visit.invite))) return json({error:"Invalid live room."},400);
      const { data, error } = await db.rpc("record_webinar_watch_session", {
        p_webinar:visit.webinar_id,p_kind:visit.kind,p_watch:visit.watch_id,
        p_room:live ? visit.session : null,p_invite:live ? visit.invite : null,
      });
      if(error)throw error;
      return json({ok:data},data ? 200 : 404);
    }
    const { data: settings, error: settingsError } = await db.from("prephub_publisher_settings").select("*").eq("id", true).single();
    if (settingsError) throw settingsError;
    if (action === "settings" && request.method === "GET") return json({ settings: publicSettings(settings) });

    const body = request.method === "POST" ? await request.json() : null;
    const token = clean(body?.token || url.searchParams.get("room"), 36);
    if (action === "instant-progress" && request.method === "POST") {
      if (!uuid.test(token)) return json({ error: "Invalid room" }, 400);
      const { data, error } = await db.rpc("record_webinar_instant", {
        p_token: token,
        p_seconds: Math.min(86400, Math.max(0, Math.floor(Number(body.seconds) || 0))),
        p_cta: clean(body.cta_id, 40) || null,
        p_position: Math.min(86400, Math.max(0, Math.floor(Number(body.position) || 0))),
      });
      if (error) throw error;
      return json({ ok: data }, data ? 200 : 404);
    }
    if (action === "progress" && request.method === "POST") {
      if (!uuid.test(token)) return json({ error: "Invalid room" }, 400);
      const { data, error } = await db.rpc("record_prephub_webinar", {
        p_token: token, p_seconds: Math.min(86400, Math.max(0, Math.floor(Number(body.seconds) || 0))), p_cta: body.cta === true,
      });
      if (error) throw error;
      return json({ ok: data }, data ? 200 : 404);
    }
    let registration: any = null;
    if (token && uuid.test(token)) {
      const result = await db.from("webinar_registrations").select("webinar_id, session_at, watched_seconds").eq("access_token", token).maybeSingle();
      if (result.error) throw result.error;
      registration = result.data;
    }
    let id = clean(body?.webinar_id || url.searchParams.get("id"), 36);
    if (token && (!registration || (uuid.test(id) && id !== registration.webinar_id))) return json({ error: "This webinar link is invalid." }, 404);
    if (registration) id = registration.webinar_id;
    let query = db.from("webinars").select("*").eq("status", "active");
    query = uuid.test(id) ? query.eq("id", id) : query.eq("registration_path", id === "" ? "/webinar" : "/" + id);
    const { data: webinar, error } = await query.maybeSingle();
    if (error) throw error;
    if (!webinar || !(webinar.video_path || webinar.video_url)) return json({ error: "This webinar is not currently available." }, 404);
    const instant = webinar.settings?.playback === "instant";
    const durationSeconds = webinar.duration_seconds ?? webinar.duration_minutes * 60;
    const duration = durationSeconds * 1000;
    const now = Date.now();
    const start = registration ? Date.parse(registration.session_at) : NaN;
    const end = start + duration;
    const canWatch = instant || Boolean(registration && now >= start && now < end + webinar.replay_hours * 3600000);
    if (request.method === "GET") {
      let video = "";
      if (canWatch) {
        video = webinar.video_url || "";
        if (webinar.video_path) {
          const signed = await db.storage.from("webinar-videos").createSignedUrl(webinar.video_path, 3600);
          if (signed.error) throw signed.error;
          video = signed.data.signedUrl;
        }
      }
      const avatar = webinar.avatar_path ? await db.storage.from("manager-avatars").createSignedUrl(webinar.avatar_path, 3600) : null;
      return json({
        settings: publicSettings(settings),
        webinar: { id: webinar.id, title: webinar.title, description: webinar.description, host_name: webinar.host_name,
          host_title: webinar.host_title, start_minute: webinar.start_minute, duration_minutes: webinar.duration_minutes,
          on_demand: instant, duration_seconds: durationSeconds,
          timed_buttons: instant && Array.isArray(webinar.settings?.timed_buttons) ? webinar.settings.timed_buttons.slice(0, 12) : [],
          late_join: webinar.settings?.lateJoin !== false, phone_required: Boolean(webinar.settings?.phoneRequired),
          cta_minute: webinar.cta_minute, cta_text: webinar.cta_text, cta_url: "/prephub",
          video_url: video, avatar_url: avatar?.data?.signedUrl || "" },
        room: registration ? { start, end, expired: !canWatch && now >= end, watched_seconds: registration.watched_seconds } : null,
      });
    }
    if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
    if (instant) return json({ error: "This webinar is available on demand." }, 405);
    const email = clean(body.email).toLowerCase();
    const firstName = clean(body.first_name, 100);
    const phone = clean(body.phone, 30).replace(/\D/g, "");
    const when = Date.parse(clean(body.session_at, 50));
    const offset = Number(body.local_offset_minutes);
    const allowedLive = webinar.settings?.lateJoin !== false;
    if (!emailPattern.test(email) || !firstName || (webinar.settings?.phoneRequired && phone.length < 10) ||
        !Number.isInteger(offset) || Math.abs(offset) > 840 || offset % 15 !== 0 ||
        !Number.isFinite(when) || ((when / 60000 - offset) % 60 + 60) % 60 !== webinar.start_minute ||
        when > now + 7 * 86400000 || when < (allowedLive ? now - duration + 1000 : now))
      return json({ error: "Choose an available session and complete the registration form." }, 400);
    const tracking = Object.fromEntries(["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content"].map(k => [k, clean(body.tracking?.[k], 200)]).filter(([,v]) => v));
    const { data, error: registrationError } = await db.rpc("register_prephub_webinar", { p_webinar: webinar.id, p_email: email,
      p_first_name: firstName, p_phone: phone, p_session: new Date(when).toISOString(), p_source: clean(body.source, 250), p_tracking: tracking });
    if (registrationError) throw registrationError;
    if (data.error) return json({ error: "Webinar unavailable." }, 409);
    if (data.registration_id) EdgeRuntime.waitUntil(sendWebinarMail(db, url, key, data.registration_id).catch(() => console.error("Webinar confirmation remains queued")));
    return json({ ok: true, room: data.token || null, duplicate: Boolean(data.duplicate) });
  } catch {
    return json({ error: "The webinar service could not complete that request." }, 503);
  }
});
