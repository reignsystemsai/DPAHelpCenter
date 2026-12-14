import {stableHash} from "./safety.ts";
import {state, type Thread} from "./types.ts";
const env = (key: string) => Deno.env.get(key) ?? "";
export const rest = async <T>(path: string, method = "GET", data?: unknown, prefer = "return=representation"): Promise<T> => {
  const key = env("SUPABASE_SERVICE_ROLE_KEY");
  const response = await fetch(env("SUPABASE_URL") + "/rest/v1/" + path, {method, headers: {
    apikey:key, authorization:"Bearer " + key, "content-type":"application/json", prefer,
  }, body:data === undefined ? undefined : JSON.stringify(data),signal:AbortSignal.timeout(4500)});
  if (!response.ok) throw Error("storage_" + response.status);
  return response.status === 204 || prefer.includes("return=minimal") ? undefined as T : await response.json() as T;
};
const table = "prephub_dot_ig_agent_thread";
export const get = async (id: string) => (await rest<Thread[]>(table + "?contact_id=eq." + encodeURIComponent(id)))[0];
export const change = async (row: Thread, patch: Partial<Thread>) => (await rest<Thread[]>(
  table + "?contact_id=eq." + encodeURIComponent(row.contact_id) + "&revision=eq." + row.revision,
  "PATCH",{...patch,revision:row.revision+1}))[0];
export async function ensure(id: string) {
  const existing = await get(id);
  if (existing) return existing;
  await rest(table + "?on_conflict=contact_id","POST",{contact_id:id},"resolution=ignore-duplicates,return=minimal");
  return await get(id);
}
export async function* candidates() {
  for (let after = "";;) {
    const rows = await rest<Thread[]>(table + "?select=*&order=contact_id.asc&limit=50&handoff=is.false&last_inbound_at=not.is.null" +
      (after ? "&contact_id=gt." + encodeURIComponent(after) : ""));
    yield* rows;
    if (rows.length < 50) return;
    after = rows.at(-1)!.contact_id;
  }
}
export const alert = (row: Thread, key: string, reason: string) => reportFailure(row.contact_id,key,reason);
export async function reportFailure(contact: string, key: string, reason: string) {
  const eventKey="dot-v3:" + contact + ":" + key;
  try {
  await rest("doug_business_alerts?on_conflict=event_key","POST",{
    event_key:eventKey.length<=160 ? eventKey : "dot-v3:" + contact + ":" + await stableHash(key),kind:"failed",source:"Dot",
    summary:reason,next_step:"Review the Instagram thread in ManyChat.",sms_status:"logged",
  },"resolution=ignore-duplicates,return=minimal");
  } catch { console.error("dot_v3_business_alert_failed"); }
}
export const patchState = (row: Thread, values: Partial<ReturnType<typeof state>>) =>
  ({...row.fields,v3:{...state(row),...values}});

