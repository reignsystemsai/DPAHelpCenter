// @ts-nocheck
// Answers one question for our own servers: where does this buyer live now? It opens their loan application, takes the street address, and returns nothing else.
// Not reachable from any browser or app: the caller must hold the server's own secret. Every lookup goes in the application's audit list.
import { createClient } from "npm:@supabase/supabase-js@2.112.3";
const env = (k: string) => (Deno.env.get(k) || "").trim(), db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
const un = (v: string) => Uint8Array.from(atob(v), (c) => c.charCodeAt(0)), same = (a: string, b: string) => { if (!a || a.length !== b?.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };
Deno.serve(async (req: Request) => {
  const reply = (x: unknown, status = 200) => Response.json(x, { status, headers: { "Cache-Control": "no-store" } });
  try {
    const { data: secret } = await db.rpc("prephub_autopilot_secret"); if (req.method !== "POST" || !same(req.headers.get("x-worker-secret") || "", secret)) return reply({ error: "No." }, 403);
    const { lead } = await req.json(); if (!/^[0-9a-f-]{36}$/.test(lead || "")) return reply({ address: null });
    const { data: row } = await db.from("prephub_applications").select("user_id,encrypted_payload").eq("lead_id", lead).maybeSingle(); if (!row?.encrypted_payload) return reply({ address: null });
    const raw = env("PREPHUB_APPLICATION_ENCRYPTION_KEY") || (await db.rpc("prephub_application_encryption_key")).data, key = await crypto.subtle.importKey("raw", un(raw), "AES-GCM", false, ["decrypt"]), [v, iv, body] = row.encrypted_payload.split(":"); if (v !== "v1") return reply({ address: null });
    const scope = new TextEncoder().encode(`${lead}:${row.user_id}`), plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: un(iv), additionalData: scope }, key, un(body));
    const list = (JSON.parse(new TextDecoder().decode(plain))?.draft?.borrowers?.[0]?.addresses || []).filter((a: any) => a?.street && a?.city && a.type !== "Mailing"), a = list.find((x: any) => /current|present/i.test(x.type || "")) || list[0]; if (!a) return reply({ address: null });
    const log = await db.from("prephub_application_audit").insert({ lead_id: lead, actor_id: row.user_id, event: "address_used" }); if (log.error) return reply({ address: null }); // no record, no answer
    return reply({ address: `${a.street}, ${a.city}, ${a.state || "FL"} ${a.postal || ""}`.trim().slice(0, 200) });
  } catch (e) { console.error("ft-address", e instanceof Error ? e.name : "failed"); return reply({ address: null }); } // never log what was inside
});
