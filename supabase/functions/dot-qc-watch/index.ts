import { createClient } from "npm:@supabase/supabase-js@2.49.4";
import { draftDotReply, privateText, safeDotReply } from "../instagram-dm-backbone/dot-model.mjs";

const env = (name: string) => Deno.env.get(name)?.trim() ?? "";
const url = env("SUPABASE_URL");
const db = createClient(url, env("SUPABASE_SERVICE_ROLE_KEY"));
const reply = (value: unknown, status = 200) => Response.json(value, {
  status, headers: { "cache-control": "no-store" },
});

async function rpc(name: string, args: Record<string, unknown> = {}) {
  const { data, error } = await db.rpc(name, args);
  if (error) throw Error(name + ":" + error.code);
  return data;
}

async function sha256(key: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
  return Array.from(new Uint8Array(bytes), (value) => value.toString(16).padStart(2, "0")).join("");
}

type HistoryItem = { direction: string; body: string; occurred_at: string };
type Work = { id: string; contact_id: string; issue: string; step: string | null; tagged_at: string | null;
  draft: string | null; posted_at: string | null; approval_id: string | null;
  send_status: string | null; send_started_at: string | null; history: HistoryItem[] };

const API = "https://api.manychat.com";
const holdTag = "QC hold";

async function manychat(token: string, path: string, body?: Record<string, unknown>) {
  const response = await fetch(API + path, {
    method: body ? "POST" : "GET",
    redirect: "error",
    headers: { authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(5000),
  });
  const data = await response.json().catch(() => null);
  return { status: response.status, data, accepted: response.ok && data?.status === "success" };
}

async function tagExists(token: string) {
  const result = await manychat(token, "/fb/page/getTags");
  if (!result.accepted || !Array.isArray(result.data.data)) return false;
  if (result.data.data.some((tag: { name?: string }) => tag.name === holdTag)) return true;
  const created = await manychat(token, "/fb/page/createTag", { name: holdTag });
  return created.accepted;
}

async function hold(token: string, contact: string, release = false) {
  const path = release ? "/fb/subscriber/removeTagByName" : "/fb/subscriber/addTagByName";
  const result = await manychat(token, path, { subscriber_id: Number(contact), tag_name: holdTag });
  return result.accepted;
}

async function sendApproved(token: string, contact: string, text: string) {
  try {
    const result = await manychat(token, "/fb/sending/sendContent", {
      subscriber_id: Number(contact),
      data: { version: "v2", content: { type: "instagram", messages: [{ type: "text", text }] } },
    });
    if (result.accepted) return "sent";
    return result.status >= 500 || result.status === 429 || result.status < 300 ? "uncertain" : "failed";
  } catch {
    // The provider may have accepted a timed-out request. Never repeat it automatically.
    return "uncertain";
  }
}

async function draftFor(work: Work) {
  const latestInbound = work.history.findLast((item) => item.direction === "inbound");
  if (latestInbound) {
    const value = await draftDotReply({
      apiKey: env("OPENAI_API_KEY"),
      stage: "QC recovery from " + (work.step || "the current step"),
      message: privateText(latestInbound.body),
      history: work.history,
    }).catch(() => "");
    const safe = safeDotReply(value);
    if (safe && safe.length <= 92) return safe;
  }
  // The full draft fits on the approval card and never commits to eligibility or a next step.
  return work.issue === "no_answer"
    ? "Thanks for your patience. I’m here and can help with your question."
    : "Sorry for the repeat. I can pick up where we left off and help with your question.";
}

async function runAlarm() {
  const contacts: string[] = await rpc("dot_qc_alarm_poll") ?? [];
  if (!contacts.length) return { pending: 0, tagged: 0 };
  const config = await rpc("instagram_dm_backbone_pilot_config");
  const token = config?.manychatKey || env("INSTAGRAM_DM_MANYCHAT_API_KEY") || env("MANYCHAT_API_KEY");
  if (!token) return { pending: contacts.length, tagged: 0 };
  const results = await Promise.allSettled(contacts.map(async contact => {
    if (!await hold(token, contact)) return false;
    await rpc("dot_qc_alarm_tagged", { p_contact: contact });
    return true;
  }));
  return { pending: contacts.length, tagged: results.filter(result => result.status === "fulfilled" && result.value).length };
}

async function run() {
  const flagged = await rpc("dot_qc_scan");
  const work: Work[] = await rpc("dot_qc_next_work") ?? [];
  const config = work.length ? await rpc("instagram_dm_backbone_pilot_config") : null;
  const token = env("MANYCHAT_API_KEY") || env("MANYCHAT_API_TOKEN") || config?.manychatKey || "";
  const result = { flagged, holds: 0, drafts: 0, sent: 0, failures: 0, summary: false };

  // Only the provider's accepted response counts as a ManyChat hold. A failed tag
  // leaves the local hold active and the provider action retriable.
  const pendingTag = work.some((item) => !item.tagged_at);
  const tagReady = Boolean(token) && (!pendingTag || await tagExists(token).catch(() => false));
  for (const item of work) {
    try {
      if (!item.tagged_at && tagReady && await hold(token, item.contact_id)) {
        if (await rpc("dot_qc_mark_tag", { p_id: item.id })) result.holds++;
      }
      if (!item.draft) {
        const draft = await draftFor(item);
        const context = item.history.at(-1)?.occurred_at ?? null;
        if (await rpc("dot_qc_save_draft", { p_id: item.id, p_draft: draft, p_context_at: context })) result.drafts++;
      }
      if (!token) continue;
      let sent = item.send_status === "sent";
      if (!sent && item.approval_id && !item.send_status && !item.send_started_at) {
        const approved = await rpc("dot_qc_claim_send", { p_id: item.id });
        if (approved) {
          const status = await sendApproved(token, approved.contact_id, approved.draft);
          const recorded = await rpc("dot_qc_finish_send", { p_id: item.id, p_result: status });
          sent = recorded && status === "sent";
          if (sent) result.sent++;
          else result.failures++;
        }
      }
      if (sent && await hold(token, item.contact_id, true)) {
        await rpc("dot_qc_mark_tag", { p_id: item.id, p_released: true });
      }
    } catch {
      result.failures++;
    }
  }
  await rpc("dot_qc_approve_queue");
  result.summary = await rpc("dot_qc_daily");
  return result;
}

Deno.serve(async (request) => {
  if (request.method !== "POST") return reply({ error: "Method not allowed" }, 405);
  const key = request.headers.get("x-dot-qc-key") ?? "";
  if (!/^[a-f0-9]{64}$/.test(key)) return reply({ error: "Unauthorized" }, 401);
  try {
    if (!await rpc("dot_qc_worker_auth", { p_digest: await sha256(key) })) {
      return reply({ error: "Unauthorized" }, 401);
    }
    return reply(new URL(request.url).searchParams.get("task") === "alarm" ? await runAlarm() : await run());
  } catch {
    return reply({ error: "Dot QC Watch failed" }, 503);
  }
});
