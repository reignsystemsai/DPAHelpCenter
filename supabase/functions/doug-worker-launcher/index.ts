import { createClient } from "npm:@supabase/supabase-js@2.112.3";

const db = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "", {
  auth: { persistSession: false },
});
const lanes = new Set(["mason", "nova", "iris", "dex", "ledger", "gate"]);
const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

function equal(a: string, b: string) {
  let mismatch = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    mismatch |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return mismatch === 0;
}

async function lifestyleRequest(input: Record<string, unknown>) {
  switch (input.action) {
    case "submit": {
      const lane = input.lane ?? "gate";
      if (typeof lane !== "string" || !lanes.has(lane) ||
          typeof input.event_id !== "string" || !/^[A-Za-z0-9:_-]{1,100}$/.test(input.event_id) ||
          typeof input.request !== "string" || input.request.trim().length < 1 || input.request.length > 2000) {
        return reply({ error: "Invalid task submission" }, 400);
      }
      const { data, error } = await db.rpc("doug_worker_ticket_verified_intake", {
        p_source: "lifestyle", p_event: input.event_id, p_request: input.request, p_lane: lane,
      });
      if (error?.code === "23505") return reply({ error: "This event already refers to a different task" }, 409);
      if (error) return reply({ error: "Could not submit task" }, 503);
      return reply({ id: data });
    }
    case "list": {
      const { data, error } = await db.rpc("doug_worker_ticket_verified_list");
      return error ? reply({ error: "Could not list tickets" }, 503) : reply({ tickets: data });
    }
    default: return reply({ error: "Unknown Lifestyle action" }, 400);
  }
}

Deno.serve(async (request) => {
  if (request.method !== "POST") return reply({ error: "Use POST" }, 405);
  if (Number(request.headers.get("content-length")) > 4096) return reply({ error: "Request too large" }, 413);
  try {
    const lane = request.headers.get("x-worker-lane") ?? "";
    const secret = request.headers.get("x-worker-secret") ?? "";
    const bridge = request.headers.get("x-worker-launcher-lifestyle-key");
    if (bridge !== null) {
      const bridgeKey = Deno.env.get("DOUG_WORKER_LAUNCHER_LIFESTYLE_KEY") ?? "";
      if (bridgeKey.length < 32 || !equal(bridge, bridgeKey)) return reply({ error: "Unauthorized" }, 401);
    } else {
      if (!lanes.has(lane)) return reply({ error: "Unauthorized" }, 401);
      const key = JSON.parse(Deno.env.get("DOUG_WORKER_LAUNCHER_KEYS") ?? "{}")[lane];
      if (typeof key !== "string" || key.length < 32 || !equal(secret, key)) {
        return reply({ error: "Unauthorized" }, 401);
      }
    }
    const body = await request.text();
    if (body.length > 4096) return reply({ error: "Request too large" }, 413);
    const input = JSON.parse(body);
    if (!input || typeof input !== "object" || Array.isArray(input)) return reply({ error: "Expected an object" }, 400);
    if (bridge !== null) return await lifestyleRequest(input);
    switch (input.action) {
      case "claim": {
        const { data, error } = await db.rpc("doug_worker_ticket_claim", { p_lane: lane });
        if (error) return reply({ error: "Could not claim ticket" }, 503);
        return reply({ ticket: data });
      }
      case "report": {
        const { data, error } = await db.rpc("doug_worker_ticket_report", {
          p_lane: lane, p_id: input.id, p_lease: input.lease, p_outcome: input.outcome,
          p_detail: input.detail, p_evidence: input.evidence ?? null,
        });
        if (error) {
          const invalid = ["22P02", "22023", "23514"].includes(error.code);
          return reply({ error: invalid ? "Invalid worker report" : "Could not record report" }, invalid ? 400 : 503);
        }
        return data ? reply({ recorded: true }) : reply({ error: "Active ticket lease required" }, 409);
      }
      default: return reply({ error: "Unknown action" }, 400);
    }
  } catch (error) {
    return error instanceof SyntaxError ? reply({ error: "Invalid JSON" }, 400) :
      reply({ error: "Worker Launcher unavailable" }, 503);
  }
});
