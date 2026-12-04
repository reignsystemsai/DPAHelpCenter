import {createClient} from "npm:@supabase/supabase-js@2.112.3";

const origins = new Set(["https://www.dpahelpcenter.com", "https://dpahelpcenter.com"]);
const client = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: {persistSession: false}
});
const headers = {
  "Access-Control-Allow-Headers": "content-type",
  "Access-Control-Allow-Methods": "POST,OPTIONS",
  "Cache-Control": "private, no-store, max-age=0",
  "Content-Type": "application/json; charset=utf-8",
  "Referrer-Policy": "no-referrer",
  "Vary": "Origin",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow, noarchive"
};
const tokenPattern = /^[A-Za-z0-9_-]{22}$/;
const challengePattern = /^[0-9a-f]{32}[.][0-9]{10}[.][0-9a-f]{64}$/;
const allowedActions = new Set(["workshop", "application", "reel"]);
const limit = 512;

async function input(req: Request) {
  const reader = req.body?.getReader();
  if (!reader) throw Error("Empty body");
  const buffer = new Uint8Array(limit);
  let length = 0;
  try {
    while (true) {
      const {done, value} = await reader.read();
      if (done) return JSON.parse(new TextDecoder("utf-8", {fatal: true}).decode(buffer.subarray(0, length)));
      if (length + value.length > limit) {
        await reader.cancel();
        throw Error("Oversized body");
      }
      buffer.set(value, length);
      length += value.length;
    }
  } finally {
    reader.releaseLock();
  }
}

Deno.serve(async req => {
  const origin = req.headers.get("Origin");
  if (!origin || !origins.has(origin))
    return new Response(JSON.stringify({error: "Unavailable"}), {status: 403, headers});
  const cors = {...headers, "Access-Control-Allow-Origin": origin};
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), {status, headers: cors});
  if (req.method === "OPTIONS") return new Response(null, {status: 204, headers: cors});
  if (req.method !== "POST") return reply({error: "Unavailable"}, 405);
  if (req.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/json" ||
    Number(req.headers.get("Content-Length")) > limit) return reply({error: "Invalid request"}, 400);

  let message: unknown;
  try { message = await input(req); } catch { return reply({error: "Invalid request"}, 400); }
  if (!message || typeof message !== "object" || Array.isArray(message)) return reply({error: "Invalid request"}, 400);
  const {operation, token, action, challenge} = message as Record<string, unknown>;
  if (typeof token !== "string" || !tokenPattern.test(token)) return reply({error: "Invalid request"}, 400);

  try {
    if (operation === "resolve" && Object.keys(message).length === 2) {
      const {data, error} = await client.rpc("prephub_resolve_journey_link", {p_token: token});
      if (error) return reply({error: "Temporarily unavailable"}, 503);
      if (!data) return reply({error: "Link unavailable"}, 404);
      return reply({actions: data.actions, challenge: data.challenge});
    }
    if (operation === "click" && Object.keys(message).length === 4 &&
      typeof action === "string" && allowedActions.has(action) &&
      typeof challenge === "string" && challengePattern.test(challenge)) {
      const {data, error} = await client.rpc("prephub_click_journey_link", {
        p_token: token, p_action: action, p_challenge: challenge
      });
      if (error) return reply({error: "Temporarily unavailable"}, 503);
      if (typeof data !== "string") return reply({error: "Link unavailable"}, 404);
      return reply({url: data});
    }
    return reply({error: "Invalid request"}, 400);
  } catch {
    return reply({error: "Temporarily unavailable"}, 503);
  }
});
