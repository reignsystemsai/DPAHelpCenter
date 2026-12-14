const api = "https://fklchtsxahepzfzgcqdp.supabase.co/rest/v1/rpc/prephub_sms_root_preview";
const publicKey = "sb_publishable_TUIi5-8ISzGLtdFKxO-k6g_HCHz7nOk";
export async function onRequest(context) {
  const url = new URL(context.request.url);
  const code = url.pathname.match(/^\/([A-Z2-9]{5})\/?$/)?.[1];
  if (!code || !["GET","HEAD"].includes(context.request.method)) return context.next();
  const original = await context.next();
  if (original.status !== 404) return original;
  try {
    const preview = await fetch(api, {
      method:"POST",
      headers:{"Content-Type":"application/json",apikey:publicKey},
      body:JSON.stringify({p_code:code}),
      signal:AbortSignal.timeout(3000),
    });
    if (!preview.ok) throw Error("Preview unavailable");
    const kind = await preview.json();
    if (!["a","p","l"].includes(kind)) return original;
    return context.env.ASSETS.fetch(new Request(new URL("/s/"+kind+"/",url),{
      method:context.request.method,
    }));
  } catch {
    return new Response("Link temporarily unavailable. Please try again.",{status:503});
  }
}
