async function lifestyleWhatsAppApi(request, env, url, ownerActor) {
  if (!env.WA_LIFESTYLE_BRIDGE_KEY) return json({ drafts: [], unknown: [], state: { status: "awaiting_setup" } });
  if (!["GET", "POST"].includes(request.method)) return json({ error: "Method not allowed." }, 405);
  if (request.method === "POST" && (request.headers.get("origin") !== url.origin ||
      !request.headers.get("content-type")?.startsWith("application/json"))) return json({ error: "Request denied." }, 403);
  let body = { action: "list" };
  if (request.method === "POST") {
    const bytes = await limitedBody(request, 5000);
    try { body = bytes && JSON.parse(new TextDecoder().decode(bytes)); } catch { body = null; }
    if (!body || !["send", "redo", "classify", "reader_pair", "bind_phone"].includes(body.action)) return json({ error: "Invalid Messages action." }, 400);
    if (body.action === "send") {
      body.owner_actor = ownerActor;
      body.tapped_at = new Date().toISOString();
    }
  }
  try {
    const response = await fetch("https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/make-draft", {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(18000),
      headers: { "content-type": "application/json", "x-wa-lifestyle-key": env.WA_LIFESTYLE_BRIDGE_KEY },
      body: JSON.stringify(body),
    });
    return json(await response.json(), response.status);
  } catch {
    return json({ error: "Messages are temporarily unavailable." }, 503);
  }
}
