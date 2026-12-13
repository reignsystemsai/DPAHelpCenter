import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const pilot = new Set(["391446899", "1410084545"]);
const copy: Record<string, string> = {
  score: "Hey! Were you able to finish the free Readiness Assessment? Send me your score when you have it and I’ll help you with the next step. 😊",
  registered: "Thanks for saving your spot for PREPHUB Live! Looking forward to seeing you there. Bring any questions you have about your next step. 😊",
  "check-in": "Hey! Just checking in like we planned. How’s your next step going? Let me know where you’re at and I’ll help you from there. 😊",
};
const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

async function rpc(name: string, params: Record<string, unknown>) {
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const result = await fetch(Deno.env.get("SUPABASE_URL") + "/rest/v1/rpc/" + name, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(10000),
    headers: { "Content-Type": "application/json", apikey: key, authorization: "Bearer " + key },
    body: JSON.stringify(params),
  });
  if (!result.ok) throw new Error("Worker database unavailable");
  return await result.json();
}

Deno.serve(async (request) => {
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const key = request.headers.get("x-worker-launcher-key") ?? "";
  if (!/^[A-Za-z0-9_-]{43}$/.test(key)) return json({ error: "Unauthorized" }, 401);
  try {
    const raw = await request.text();
    if (raw.length > 1500) return json({ error: "Invalid request" }, 400);
    const { mode, action, id, lease, run_id: agentRunId, operation, detail, step, pr, head_sha, base_sha, merge_sha } = JSON.parse(raw);
    if (mode === "agent") {
      if (action === "claim") {
        const claim = await rpc("doug_render_agent_claim", { p_key: key });
        return claim ? json(claim) : json({ error: "Unauthorized" }, 401);
      }
      if (action === "github") {
        if (!["prepared", "prepared_lifestyle", "resume", "waiting", "merged", "checked"].includes(step) || !Number.isSafeInteger(agentRunId) ||
            ![id, lease].every((value) => typeof value === "string" && /^[0-9a-f-]{36}$/i.test(value)) ||
            (step !== "resume" && (!Number.isSafeInteger(pr) || pr < 1 ||
              ![head_sha, base_sha].every((value) => typeof value === "string" && /^[0-9a-f]{40}$/.test(value)))) ||
            (step === "merged" && (typeof merge_sha !== "string" || !/^[0-9a-f]{40}$/.test(merge_sha)))) {
          return json({ error: "Invalid GitHub operation" }, 400);
        }
        const result = await rpc("doug_render_agent_github_step", {
          p_key: key, p_id: id, p_lease: lease, p_run: agentRunId, p_step: step,
          p_pr: pr ?? null, p_head_sha: head_sha ?? null, p_base_sha: base_sha ?? null, p_merge_sha: merge_sha ?? null,
        });
        return result ? json(result) : json({ error: "GitHub operation has no valid lease or approval" }, 409);
      }
      if (action !== "work" || typeof operation !== "string" || operation.length > 48 ||
          typeof detail !== "string" || detail.length > 450 || !Number.isSafeInteger(agentRunId) ||
          ![id, lease].every((x) => typeof x === "string" && /^[0-9a-f-]{36}$/i.test(x)))
        return json({ error: "Invalid agent operation" }, 400);
      let providerStatus: number | null = null;
      if (operation === "manychat_health") {
        if (!await rpc("doug_render_agent_provider_allowed", { p_key: key, p_id: id, p_lease: lease, p_run: agentRunId }))
          return json({ error: "Expired or unauthorized ManyChat check" }, 409);
        const providerKey = Deno.env.get("MANYCHAT_API_KEY")?.trim() || Deno.env.get("MANYCHAT_API_TOKEN")?.trim();
        if (providerKey) {
          try {
            const response = await fetch("https://api.manychat.com/fb/page/getInfo", {
              method: "GET", redirect: "error", signal: AbortSignal.timeout(6500),
              headers: { Authorization: "Bearer " + providerKey },
            });
            providerStatus = response.status;
            await response.body?.cancel();
          } catch { providerStatus = null; }
        }
      }
      const outcome = await rpc("doug_render_agent_work", {
        p_key: key, p_id: id, p_lease: lease, p_run: agentRunId, p_operation: operation, p_detail: detail, p_provider_status: providerStatus,
      });
      return outcome ? json(outcome) : json({ error: "Expired lease or unauthorized" }, 409);
    }
    if (mode !== "pilot" && mode !== "scheduled" && mode !== "launcher") return json({ error: "Invalid mode" }, 400);
    const token = Deno.env.get("MANYCHAT_API_KEY")?.trim() || Deno.env.get("MANYCHAT_API_TOKEN")?.trim();
    const tick = await rpc("doug_worker_scheduled_tick", { p_key: key, p_mode: mode, p_dispatch: mode === "scheduled" && Boolean(token) });
    if (!tick) return json({ error: "Unauthorized" }, 401);
    const nudge = tick.nudge;
    const { status, run_id, ticket_id, reviews } = tick;
    if (!nudge) return json({ status, run_id, ticket_id, reviews, dispatch_configured: Boolean(token), sent: 0 });

    let state = "blocked";
    let receipt: string | null = null;
    if (token && pilot.has(nudge.contact_id) && Object.hasOwn(copy, nudge.kind) &&
        Date.parse(nudge.expires) > Date.now() + 30000) {
      try {
        const provider = await fetch("https://api.manychat.com/fb/sending/sendContent", {
          method: "POST", redirect: "error", signal: AbortSignal.timeout(7000),
          headers: { "Content-Type": "application/json", authorization: "Bearer " + token },
          body: JSON.stringify({ subscriber_id: Number(nudge.contact_id),
            data: { version: "v2", content: { type: "instagram", messages: [{ type: "text", text: copy[nudge.kind] }] } } }),
        });
        const body = await provider.json().catch(() => null);
        if (provider.ok && body?.status === "success") {
          state = "sent";
          receipt = typeof body.data?.message_id === "string" ? body.data.message_id : "manychat:accepted";
        } else if (provider.ok || provider.status >= 500 || provider.status === 429) state = "uncertain";
      } catch { state = "uncertain"; }
    }
    const logged = await rpc("doug_instagram_nudge_finish", {
      p_key: key, p_event: nudge.event_key, p_state: state, p_provider: receipt,
    });
    if (!logged) return json({ status: "delivery_state_unconfirmed", run_id }, 502);
    return json({ status, run_id, ticket_id, reviews, dispatch_configured: Boolean(token), sent: state === "sent" ? 1 : 0, delivery: state });
  } catch { return json({ error: "Worker Launcher unavailable" }, 503); }
});
