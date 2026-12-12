import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { digest, generate, getOtherSpecial, json, newReaderKey, rest, rpc, specialCheck, specialLabel, uuid } from "../_shared/whatsapp-assistant.mjs";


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
    if (data.action === "reader_pair") {
      const code = newReaderKey();
      if (!await rpc("wa_web_pair_issue", { p_hash: await digest(code) })) return json({ error: "pairing_unavailable" }, 503);
      return json({ code });
    }
    if (data.action === "approvals_list") {
      return json({ approvals: await rpc("wa_owner_approvals", {}) });
    }
    if (data.action === "approvals_decide") {
      if (!uuid(data.approval_id) || !["YES", "NO"].includes(data.decision)) return json({ error: "invalid_decision" }, 400);
      const approval = await rpc("wa_owner_approvals", { p_id: data.approval_id, p_decision: data.decision });
      return approval ? json({ approval }) : json({ error: "missing_approval" }, 404);
    }
    if (data.action === "list") {
      const [drafts, unknown, state] = await Promise.all([
        rest("wa_drafts?select=id,message_id,revision,draft_text,why,flags,opened_at,wa_contacts(name,phone,list_group),wa_messages(text,sent_at)&status=in.(pending,redo,edited)&order=created_at.desc&limit=40"),
        rest("wa_contacts?select=id,name,wa_messages!inner(id)&wa_messages.direction=eq.in&list_group=eq.Unknown&order=created_at.desc&limit=40"),
        rpc("wa_web_local_status", {}),
      ]);
      const waiting = drafts.filter((draft: { draft_text: string | null }) => !draft.draft_text).slice(0, 4);
      if (waiting.length) EdgeRuntime.waitUntil(Promise.allSettled(waiting.map((row: { message_id: string }) => generate(row.message_id))));
      return json({ drafts, unknown: unknown.map(({ id, name }: { id: string; name: string }) => ({ id, name })), state });
    }
    if (!uuid(data.id)) return json({ error: "invalid_id" }, 400);
    if (data.action === "classify") {
      if (!["Family", "Neighbors", "Business", "Notifications", "Miscellaneous", "Friends",
        "Cartagena Amigos", "Someone New", "Networking", "Services"].includes(data.group)) return json({ error: "invalid_group" }, 400);
      const id = await rpc("wa_classify", { p_contact: data.id, p_group: data.group });
      if (id) EdgeRuntime.waitUntil(generate(id).catch(() => false));
      return json({ ok: true });
    }
    if (data.action === "bind_phone") {
      const number = String(data.phone ?? "").replace(/[+ ()-]/g, "");
      if (!/^[1-9][0-9]{7,14}$/.test(number)) return json({ error: "invalid_phone" }, 400);
      const saved = await rpc("wa_web_bind_phone", { p_draft: data.id, p_phone: number });
      return saved ? json({ ok: true }) : json({ error: "phone_already_used" }, 409);
    }
    if (!Number.isInteger(data.revision) || data.revision < 0) return json({ error: "invalid_revision" }, 400);
    if (data.action === "send") {
      if (!uuid(data.tap_id) || typeof data.owner_actor !== "string") {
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
      const result = await rpc("wa_web_open", { p_id: data.id, p_revision: data.revision,
        p_tap: data.tap_id, p_actor: data.owner_actor, p_edit: data.text ?? null });
      return result ? json(result) : json({ status: "refresh" });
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
