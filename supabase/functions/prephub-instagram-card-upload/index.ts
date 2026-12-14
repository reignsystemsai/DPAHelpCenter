import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.112.3";
import { isCardName, isExpectedPng, isSchedule } from "./validation.mjs";

const project = Deno.env.get("SUPABASE_URL")!;
const db = createClient(project, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const bucket = "prephub-instagram-cards";
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

async function allowed(key: string) {
  if (!/^[a-f0-9]{64}$/.test(key)) return false;
  const hashed = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
  const hex = [...new Uint8Array(hashed)].map(byte => byte.toString(16).padStart(2, "0")).join("");
  const response = await db.rpc("prephub_instagram_card_writer_allowed", { p_digest: hex });
  return !response.error && response.data === true;
}

async function consume(request: Request, limit: number) {
  const stream = request.body?.getReader();
  if (!stream) return null;
  const chunks = [];
  let total = 0;
  while (true) {
    const part = await stream.read();
    if (part.done) break;
    total += part.value.length;
    if (total > limit) {
      await stream.cancel();
      return null;
    }
    chunks.push(part.value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

Deno.serve(async (request) => {
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
  if (!await allowed(request.headers.get("X-PREPHUB-Card-Key") ?? "")) return json({ error: "Unauthorized" }, 401);
  const name = request.headers.get("X-PREPHUB-Card-Name") ?? "";
  const schedule = name === "live_card_schedule.csv";
  const alert = name === "render-alert";
  if (!schedule && !alert && !isCardName(name)) return json({ error: "Unknown asset" }, 400);

  const bytes = await consume(request, alert || schedule ? 7000 : 2_000_000);
  if (!bytes) return json({ error: "Invalid payload size" }, 413);
  if (alert) {
    let record;
    try { record = JSON.parse(new TextDecoder().decode(bytes)); } catch { return json({ error: "Invalid alert" }, 400); }
    const event = record?.event_key;
    const first = /First failure: (DPA_(?:Live_(?:FL|GA)_\d{4}-\d{2}-\d{2}|Card_(?:Florida|Georgia))\.png)\./.exec(record?.summary ?? "")?.[1];
    if (typeof event !== "string" || !/^prephub-live-card-render:\d{4}-\d{2}-\d{2}$/.test(event) || !first || !isCardName(first)) {
      return json({ error: "Invalid alert" }, 400);
    }
    const saved = await db.from("doug_business_alerts").upsert({
      event_key: event, kind: "failed", source: "PREPHUB Live cards",
      summary: `The PREPHUB Live card renderer failed twice for ${first}.`,
      next_step: "Check the card renderer in Render.", sms_status: "logged",
    }, { onConflict: "event_key", ignoreDuplicates: true });
    return saved.error ? json({ error: "Alert unavailable" }, 503) : json({ ok: true });
  }
  if (schedule ? !isSchedule(new TextDecoder().decode(bytes)) : !isExpectedPng(bytes)) {
    return json({ error: schedule ? "Invalid schedule" : "Expected a 1200×628 PNG" }, 400);
  }
  const saved = await db.storage.from(bucket).upload(name, bytes, {
    contentType: schedule ? "text/csv" : "image/png",
    cacheControl: schedule ? "0" : "3600",
    upsert: schedule,
  });
  if (saved.error && !schedule) {
    const existing = await fetch(`${project}/storage/v1/object/public/${bucket}/${name}`,
      { method: "HEAD", signal: AbortSignal.timeout(4000) }).catch(() => null);
    if (existing?.ok && /^image\/png(?:;|$)/i.test(existing.headers.get("Content-Type") ?? "")) {
      return json({ ok: true, existing: true });
    }
  }
  return saved.error ? json({ error: "Storage unavailable" }, 503) : json({ ok: true });
});
