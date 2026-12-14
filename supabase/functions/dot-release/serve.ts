import {nextLive} from "./live.ts";
import {authorized} from "./safety.ts";

const sweepVerifier = Deno.env.get("DOT_SWEEP_SHA256") ?? "c8ec40c9ca44b765e67eeebc75f74774db5d1733b047d62afe4b387ef73cc83f";
const frozen = () => Response.json({ status: "retired" }, { status: 410 });

export async function route(request: Request) {
  if (request.method !== "POST") return new Response(null, { status: 405 });
  if (!new URL(request.url).pathname.endsWith("/sweep")) return frozen();
  if (!await authorized(request.headers.get("x-worker-secret") ?? "", sweepVerifier)) {
    return new Response(null, { status: 401 });
  }
  const raw = await request.text();
  if (new TextEncoder().encode(raw).length > 8192) return new Response(null, { status: 413 });
  let input;
  try { input = JSON.parse(raw); } catch { return new Response(null, { status: 400 }); }
  if (input?.mode === "release_probe") return Response.json({ active: false, reply_routing: "retired" });
  if (input?.mode==="monthly_live_check") {
    const [page,registration]=await Promise.all([
      fetch("https://www.dpahelpcenter.com/webinar/prephub-live/",{signal:AbortSignal.timeout(5000)}),
      fetch((Deno.env.get("SUPABASE_URL")??"")+"/functions/v1/prephub-live-registration",{
        method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action:"public_details"}),
        signal:AbortSignal.timeout(5000)}),
    ]);
    const event=nextLive(new Date()).at;
    const ready=page.ok && registration.ok && /id=["']live-registration["']/.test(await page.text()) &&
      Number((await registration.json()).event)===event;
    return Response.json({ready,event},{status:ready?200:503});
  }
  return frozen();
}

Deno.serve(route);
