// Business email, delivered straight from Forward Email. There is no key to store: only Forward Email's own mail servers
// are let in, and only mail delivered to one of the business addresses is saved. Everything stays readable by the owner only.
import { readMail } from "./mail.mjs";
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "cache-control": "private, no-store" } });
const hosts = ["mx1.forwardemail.net", "mx2.forwardemail.net"];

async function lookup(name: string, type: string): Promise<string[]> {
  const r = await fetch("https://cloudflare-dns.com/dns-query?name=" + encodeURIComponent(name) + "&type=" + type, {
    headers: { accept: "application/dns-json" }, redirect: "error", signal: AbortSignal.timeout(5000),
  });
  if (!r.ok) { await r.body?.cancel(); throw Error("lookup"); }
  return ((await r.json()).Answer ?? []).map((a: { data: string }) => a.data.toLowerCase().replace(/\.$/, ""));
}
const known = new Set<string>();
async function fromMailHost(ip: string) {
  if (!/^[0-9a-f.:]{3,45}$/i.test(ip)) return false;
  if (known.has(ip)) return true;
  const type = ip.includes(":") ? "AAAA" : "A";
  const good = (await Promise.all(hosts.map((h) => lookup(h, type)))).flat().includes(ip.toLowerCase());
  if (good) known.add(ip);
  return good;
}

Deno.serve(async (request) => {
  if (request.method !== "POST") return json({ error: "method" }, 405);
  try {
    // Set by the network edge, so a caller cannot choose it.
    const ip = request.headers.get("cf-connecting-ip") ?? "";
    // 429 asks the mail host to try again later, so nothing is lost if a check is only temporarily unavailable.
    if (!await fromMailHost(ip)) { console.warn("mail-ingest refused", ip || "no address"); return json({ error: "not_allowed" }, 429); }
    const raw = await request.text();
    if (raw.length > 20_000_000) return json({ skipped: "size" });
    const mail = await readMail(JSON.parse(raw));
    if ("skip" in mail) { console.log("mail-ingest skipped", mail.skip); return json({ skipped: mail.skip }); }
    const role = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const saved = await fetch(Deno.env.get("SUPABASE_URL") + "/rest/v1/rpc/mail_receive", {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(15000),
      headers: { authorization: "Bearer " + role, apikey: role, "content-type": "application/json" }, body: JSON.stringify(mail),
    });
    if (!saved.ok) { console.error("mail_receive", saved.status, (await saved.text()).slice(0, 200)); return json({ error: "storage" }, 429); }
    console.log("mail-ingest saved", mail.p_box);
    return json({ saved: await saved.json() });
  } catch (error) {
    console.error("mail-ingest", error instanceof Error ? error.message : "failed");
    return json({ error: "failed" }, 429);
  }
});
