// Sign in to LeadLeve with a cell phone: type the number, get a 6-digit code by text, type the code.
// Only numbers on the approved list ever get a text. Everyone else sees the same answer, so the page never says who has access.
import { spaceText } from "../../../manager/text-spacing.mjs";
import { SMS_SENDER_PHONE } from "../prephub-sms/policy.mjs";
const SITES = ["https://leadleve.com", "https://www.leadleve.com"];
const cors = (o: string | null) => ({ "Access-Control-Allow-Origin": o && SITES.includes(o) ? o : SITES[0], "Access-Control-Allow-Headers": "content-type", "Access-Control-Allow-Methods": "POST,OPTIONS", Vary: "Origin", "Cache-Control": "no-store" });
const env = (k: string) => (Deno.env.get(k) ?? "").trim();
const hex = async (s: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))).map((b) => b.toString(16).padStart(2, "0")).join("");
async function rpc(name: string, body: unknown) {
  const role = env("SUPABASE_SERVICE_ROLE_KEY");
  const r = await fetch(env("SUPABASE_URL") + "/rest/v1/rpc/" + name, { method: "POST", redirect: "error", signal: AbortSignal.timeout(10000),
    headers: { authorization: "Bearer " + role, apikey: role, "content-type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) throw Error(name + " " + r.status);
  return r.json();
}
async function sendText(to: string, body: string) {
  const config = await rpc("prephub_sms_config", {});
  const account = config?.account || env("TWILIO_ACCOUNT_SID"), service = env("TWILIO_MESSAGING_SERVICE_SID") || config?.service;
  const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${account}/Messages.json`, { method: "POST", signal: AbortSignal.timeout(8000),
    headers: { Authorization: "Basic " + btoa(account + ":" + env("TWILIO_AUTH_TOKEN")) },
    body: new URLSearchParams({ To: "+1" + to, From: SMS_SENDER_PHONE, MessagingServiceSid: service, Body: spaceText(body) }) });
  if (!r.ok) { console.error("Phone login text refused", r.status, (await r.json().catch(() => ({}))).code); return false; }
  await r.body?.cancel();
  return true;
}
Deno.serve(async (req) => {
  const h = cors(req.headers.get("origin")), out = (b: unknown, status = 200) => Response.json(b, { status, headers: h });
  if (req.method === "OPTIONS") return new Response("ok", { headers: h });
  if (req.method !== "POST") return out({ error: "method" }, 405);
  try {
    const b = await req.json().catch(() => ({}));
    if (typeof b.invite === "string" && /^[0-9a-f-]{36}$/.test(b.invite)) {
      const m = await rpc("leve_phone_invite", { p_ticket: b.invite });
      return m?.phone ? out({ invited: await sendText(m.phone, m.text) }) : out({ error: "Not found." }, 404);
    }
    const phone = String(b.phone ?? "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
    if (!/^[2-9]\d{9}$/.test(phone)) return out({ error: "Enter your 10-digit cell number." }, 400);
    const ip = (req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for") || "").split(",")[0].trim().slice(0, 60);
    if (b.code === undefined) {
      const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, "0");
      const go = await rpc("leve_phone_start", { p_phone: phone, p_hash: await hex(phone + ":" + code), p_ip: ip });
      if (go === "limit") return out({ error: "Too many codes. Try again in an hour." }, 429);
      if (go === "send" && !await sendText(phone, `LeadLeve: Your sign-in code is ${code}.\n\nIt works for 10 minutes. Don't share it with anyone.`)) return out({ error: "The text did not go through. Try again." }, 502);
      return out({ ok: true });
    }
    const code = String(b.code).replace(/\D/g, "");
    const token = Array.from(crypto.getRandomValues(new Uint8Array(32))).map((x) => x.toString(16).padStart(2, "0")).join("");
    const path = code.length === 6 ? await rpc("leve_phone_verify", { p_phone: phone, p_hash: await hex(phone + ":" + code), p_token: await hex(token) }) : null;
    return path ? out({ token, path }) : out({ error: "That code did not work. Check it, or send a new one." }, 401);
  } catch (e) { console.error("leve-phone-login", e instanceof Error ? e.message : "failed"); return out({ error: "That did not work. Try again." }, 500); }
});
