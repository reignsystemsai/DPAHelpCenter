import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { digest, generate, json, newReaderKey, rpc } from "../_shared/whatsapp-assistant.mjs";

Deno.serve(async (request) => {
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  if (Number(request.headers.get("content-length")) > 120000) return json({ error: "too_large" }, 413);
  const raw = await request.text();
  if (raw.length > 120000) return json({ error: "too_large" }, 413);
  let input;
  try { input = JSON.parse(raw); } catch { return json({ error: "invalid_request" }, 400); }
  try {
    if (input?.action === "pair") {
      if (!/^[A-Za-z0-9_-]{43}$/.test(input?.code ?? "")) return json({ error: "invalid_code" }, 400);
      const token = newReaderKey();
      const start = await rpc("wa_web_pair_exchange", { p_hash: await digest(input.code), p_token_hash: await digest(token) });
      return start ? json({ token, start_at: start }) : json({ error: "expired_code" }, 401);
    }
    const key = request.headers.get("x-wa-reader-key") ?? "";
    if (!/^[A-Za-z0-9_-]{43}$/.test(key)) return json({ error: "unauthorized" }, 401);
    if (input?.action !== "observe" || !Array.isArray(input.events) || input.events.length > 20) {
      return json({ error: "invalid_events" }, 400);
    }
    const events = input.events.filter((event: Record<string, unknown>) => event &&
      typeof event.chat === "string" && typeof event.name === "string" &&
      typeof event.group === "string" && typeof event.at === "string" &&
      /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(event.at) && Number.isFinite(Date.parse(event.at)) &&
      typeof event.text === "string" && event.text.length <= 12000 && !event.text.includes("\0") &&
      (event.direction === "in" || event.direction === "out"));
    const result = await rpc("wa_web_ingest", { p_hash: await digest(key), p_events: events });
    if (!result) return json({ error: "unauthorized" }, 401);
    EdgeRuntime.waitUntil(Promise.allSettled(result.pending.map((id: string) => generate(id))));
    return json({ start_at: result.start_at });
  } catch {
    return json({ error: "reader_unavailable" }, 503);
  }
});
