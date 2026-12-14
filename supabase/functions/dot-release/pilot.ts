import { rest } from "./store.ts";

let cachedContact: string | null = null;
let checkedAt = 0;

export async function pilotContact() {
  if (Date.now() - checkedAt < 30_000) return cachedContact;
  try {
    cachedContact = await rest<string | null>("rpc/instagram_dm_pilot_contact", "POST", {});
    checkedAt = Date.now();
  } catch {
    console.error("dot_pilot_config_unavailable");
  }
  return cachedContact;
}

export async function routePilot(contact: string, message: string, eventId: string, firstName: string) {
  const project = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!project || !key || contact !== await pilotContact()) throw Error("Pilot route unavailable");
  return fetch(project + "/functions/v1/instagram-dm-backbone/pilot-inbound", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ contact_id: contact, message, event_id: eventId, first_name: firstName }),
    signal: AbortSignal.timeout(15000),
  });
}
