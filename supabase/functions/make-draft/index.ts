import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { activeWhatsAppNumber, generate, getOtherSpecial, json, rest, rpc, specialCheck, uuid } from "../_shared/whatsapp-assistant.mjs";

import { sendOnOwnerTap, specialLabel } from "../_shared/whatsapp-owner-send.mjs";

Deno.serve(async (request) => {
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const key = request.headers.get("x-wa-lifestyle-key") ?? "";
  if (!/^[A-Za-z0-9_-]{43}$/.test(key)) return json({ error: "unauthorized" }, 401);
  try {
    if (!await rpc("wa_bridge_allowed", { p_key: key })) return json({ error: "unauthorized" }, 401);
    if (Number(request.headers.get("content-length")) > 5000) return json({ error: "too_large" }, 413);
    const raw = await request.text();
    if (raw.length > 5000) return json({ error: "too_large" }, 413);
    const data = JSON.parse(raw);
    if (data.action === "list") {
      const [drafts, unknown, state] = await Promise.all([
        rest("wa_drafts?select=id,message_id,revision,draft_text,why,flags,opened_at,wa_contacts(name,phone,list_group),wa_messages(text,sent_at)&status=in.(pending,redo,edited)&order=created_at.desc&limit=40"),
        rest("wa_contacts?select=id,name,wa_messages!inner(id)&wa_messages.direction=eq.in&list_group=eq.Unknown&order=created_at.desc&limit=40"),
        rest("wa_connection?select=status,event_at,business_phone&limit=1"),
      ]);
      const waiting = drafts.filter((draft: { draft_text: string | null }) => !draft.draft_text).slice(0, 4);
      if (waiting.length) EdgeRuntime.waitUntil(Promise.allSettled(waiting.map((row: { message_id: string }) => generate(row.message_id))));
      return json({ drafts, unknown: unknown.map(({ id, name }: { id: string; name: string }) => ({ id, name })), state: state[0] });
    }
    if (!uuid(data.id)) return json({ error: "invalid_id" }, 400);
    if (data.action === "classify") {
      if (!["Family", "Neighbors", "Business", "Notifications", "Miscellaneous", "Friends",
        "Cartagena Amigos", "Someone New", "Networking", "Services"].includes(data.group)) return json({ error: "invalid_group" }, 400);
      const id = await rpc("wa_classify", { p_contact: data.id, p_group: data.group });
      if (id) EdgeRuntime.waitUntil(generate(id).catch(() => false));
      return json({ ok: true });
    }
    if (!Number.isInteger(data.revision) || data.revision < 0) return json({ error: "invalid_revision" }, 400);
    if (data.action === "send") {
      if (!uuid(data.tap_id) || typeof data.owner_actor !== "string" ||
          typeof data.tapped_at !== "string" || !Number.isFinite(Date.parse(data.tapped_at))) {
        return json({ error: "invalid_tap" }, 400);
      }
      if (data.text !== undefined && (typeof data.text !== "string" || !data.text.trim() ||
          data.text.length > 1200 || specialLabel.test(data.text))) {
        return json({ error: "invalid_edit" }, 400);
      }
      if (typeof data.text === "string") {
        const [row] = await rest("wa_drafts?select=wa_contacts(id,name,list_group)&id=eq." + data.id);
        const person = row?.wa_contacts;
        if (!person) return json({ status: "refresh" });
        if (person.list_group === "Special 1" || person.list_group === "Special 2") {
          const others = await getOtherSpecial(person);
          if (!others || !specialCheck(data.text, person, others)) return json({ error: "special_check_failed" }, 422);
        }
      }
      const result = await sendOnOwnerTap(data.tap_id, {
        key: Deno.env.get("YCLOUD_API_KEY"), number: await activeWhatsAppNumber(),
        reserve: (ready: boolean) => rpc("wa_reserve_tap", { p_draft: data.id, p_revision: data.revision,
          p_tap: data.tap_id, p_actor: data.owner_actor, p_tapped_at: data.tapped_at, p_edit: data.text ?? null, p_api_ready: ready }),
        finish: (status: string, id: string | null) => rpc("wa_finish_tap", { p_tap: data.tap_id, p_status: status, p_provider: id }),
      });
      return json(result);
    }
    if (data.action === "redo" && typeof data.note === "string" && data.note.length <= 250) {
      const [row] = await rest("wa_drafts?select=message_id&id=eq." + data.id + "&limit=1");
      if (row && await generate(row.message_id, data.note, data.revision)) return json({ ok: true });
      return json({ error: "refresh_draft" }, 409);
    }
    return json({ error: "unknown_action" }, 400);
  } catch {
    return json({ error: "messages_unavailable" }, 502);
  }
});
