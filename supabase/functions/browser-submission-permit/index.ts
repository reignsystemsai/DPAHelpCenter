const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const headers = { "Cache-Control": "private, no-store" };

Deno.serve(async (request: Request) => {
  const reply = (body: unknown, status = 200) => Response.json(body, { status, headers });
  if (request.method !== "POST") return reply({ error: "Method not allowed" }, 405);
  try {
    const raw = await request.text();
    if (raw.length > 1600) return reply({ error: "Invalid request" }, 400);
    const { jobId, stepId, lease, action, result } = JSON.parse(raw);
    if (![jobId, stepId, lease].every(value => typeof value === "string" && uuid.test(value)) ||
        !["claim", "record"].includes(action)) return reply({ error: "Invalid request" }, 400);

    const url = Deno.env.get("SUPABASE_URL");
    const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !key) return reply({ error: "Submission permit unavailable" }, 503);
    const response = await fetch(url + "/rest/v1/rpc/doug_browser_submission_permit", {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(6_000),
      headers: { "Content-Type": "application/json", apikey: key, authorization: "Bearer " + key },
      body: JSON.stringify({ p_job: jobId, p_step: stepId, p_lease: lease, p_action: action, p_result: result ?? null }),
    });
    if (!response.ok) return reply({ error: "Submission permit unavailable" }, 503);
    return reply(await response.json());
  } catch {
    return reply({ error: "Submission permit unavailable" }, 503);
  }
});
