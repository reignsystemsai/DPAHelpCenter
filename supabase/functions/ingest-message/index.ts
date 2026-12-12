import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { activeWhatsAppNumber, eventItems, generate, json, rpc, verifyYCloud } from "../_shared/whatsapp-assistant.mjs";

Deno.serve(async (request) => {
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const header = request.headers.get("ycloud-signature");
  const secret = Deno.env.get("YCLOUD_WEBHOOK_SECRET");
  if (!header || !secret) return json({ error: "unauthorized" }, 401);
  const sizeLimit = 1024 * 1024;
  if (Number(request.headers.get("content-length")) > sizeLimit) return json({ error: "too_large" }, 413);
  const raw = new Uint8Array(await request.arrayBuffer());
  if (raw.length > sizeLimit) return json({ error: "too_large" }, 413);
  if (!await verifyYCloud(raw, header, secret)) return json({ error: "unauthorized" }, 401);
  let event;
  try { event = JSON.parse(new TextDecoder().decode(raw)); }
  catch { return json({ error: "invalid_event" }, 400); }
  if (typeof event?.id !== "string" || typeof event.type !== "string") return json({ error: "invalid_event" }, 400);
  try {
    const items = eventItems(event, { waba: Deno.env.get("WA_WABA_ID"), number: await activeWhatsAppNumber() });
    const messages: string[] = [];
    for (const item of items) {
      const id = await rpc("wa_ingest", { p_event: item });
      if (id) messages.push(id);
    }
    const work = Promise.allSettled(messages.map((id) => generate(id)));
    EdgeRuntime.waitUntil(work);
    return new Response(null, { status: 204 });
  } catch {
    return json({ error: "retry_later" }, 503);
  }
});
