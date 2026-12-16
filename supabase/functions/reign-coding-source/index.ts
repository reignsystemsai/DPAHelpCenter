const bucket = "reign-coding-source";
const maxBytes = 8 * 1024 * 1024;
const uuid = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";
const transferId = new RegExp("^" + uuid + "-" + uuid + "$", "i");

Deno.serve(async request => {
  const reply = (data: Record<string, unknown>, status = 200) =>
    Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
  if (request.method !== "POST" && request.method !== "DELETE") return reply({ error: "Method not allowed" }, 405);
  const workerKey = request.headers.get("x-worker-launcher-key") ?? "";
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!/^[A-Za-z0-9_-]{43}$/.test(workerKey) || !transferId.test(id)) return reply({ error: "Unauthorized" }, 401);
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return reply({ error: "Storage unavailable" }, 503);
  const auth = { apikey: key, authorization: "Bearer " + key };
  const storage = url + "/storage/v1/object/";
  try {
    const scope = await fetch(url + "/rest/v1/rpc/doug_render_key_valid", {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(3500),
      headers: { ...auth, "content-type": "application/json" },
      body: JSON.stringify({ p_key: workerKey }),
    });
    if (!scope.ok || await scope.json() !== true) return reply({ error: "Unauthorized" }, 401);
    if (request.method === "DELETE") {
      const removed = await fetch(storage + bucket, {
        method: "DELETE", redirect: "error", signal: AbortSignal.timeout(8000),
        headers: { ...auth, "content-type": "application/json" },
        body: JSON.stringify({ prefixes: [id] }),
      });
      return removed.ok ? reply({ removed: true }) : reply({ error: "Storage delete failed" }, 502);
    }
    const length = Number(request.headers.get("content-length"));
    if (length > maxBytes || !request.body) return reply({ error: "Invalid source snapshot" }, 413);
    const chunks = [];
    let size = 0;
    const reader = request.body.getReader();
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        return reply({ error: "Source snapshot too large" }, 413);
      }
      chunks.push(value);
    }
    if (!size) return reply({ error: "Empty source snapshot" }, 400);
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    const uploaded = await fetch(storage + bucket + "/" + id, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(15000),
      headers: { ...auth, "content-type": "application/octet-stream" },
      body: bytes,
    });
    if (!uploaded.ok) return reply({ error: "Storage upload failed" }, 502);
    const signed = await fetch(storage + "sign/" + bucket + "/" + id, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(8000),
      headers: { ...auth, "content-type": "application/json" },
      body: JSON.stringify({ expiresIn: 1800 }),
    });
    const data = await signed.json();
    if (!signed.ok || typeof data.signedURL !== "string" || !data.signedURL.startsWith("/object/sign/" + bucket + "/")) {
      return reply({ error: "Source signing failed" }, 502);
    }
    return reply({ source_url: url + "/storage/v1" + data.signedURL }, 201);
  } catch {
    return reply({ error: "Coding source transfer failed" }, 503);
  }
});
