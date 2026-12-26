// Daisy on text, test version. It has no way to send a text: it only runs made-up conversations and saves them for review.
// A run starts only from a one-time ticket created inside the database.
import { answer, ask, mayReply } from "./brain.mjs";
import { LEAD, PEOPLE } from "./sandbox.mjs";
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "cache-control": "private, no-store" } });
const rpc = async (name: string, body: unknown) => {
  const role = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const r = await fetch(Deno.env.get("SUPABASE_URL") + "/rest/v1/rpc/" + name, { method: "POST", redirect: "error", signal: AbortSignal.timeout(10000),
    headers: { authorization: "Bearer " + role, apikey: role, "content-type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) throw Error(name + " " + r.status);
  return r.json();
};
// deno-lint-ignore no-explicit-any
async function talk(p: any, key: string, model: string) {
  // deno-lint-ignore no-explicit-any
  const thread: any[] = [{ who: "person", text: p.open }]; let over = "ran_long";
  if (mayReply(p.facts) !== "yes") return { id: p.id, thread, over: mayReply(p.facts) };
  try {
    for (let i = 0; i < 7; i++) {
      const d = await answer({ key, model, person: p.facts, thread });
      if (d.action !== "silent") thread.push({ who: "daisy", text: d.reply, link: d.link, action: d.action, step: d.step, note: d.team_note, ...(d.blocked ? { blocked: d.blocked } : {}) });
      if (["silent", "end", "stop", "handoff"].includes(d.action)) { over = d.action; break; }
      const said = (await ask({ key, model, instructions: LEAD(p), input: JSON.stringify(thread.map((t) => ({ from: t.who === "person" ? "you" : "DPA Help Center", text: t.text + (t.link && t.link !== "none" ? " [link]" : "") }))) })).trim();
      if (!said || /^DONE\b/.test(said)) { over = "person_done"; break; }
      thread.push({ who: "person", text: said.slice(0, 400) });
    }
  } catch (e) { return { id: p.id, thread, over: "error", error: e instanceof Error ? e.message : "failed" }; }
  return { id: p.id, thread, over };
}
Deno.serve(async (request) => {
  if (request.method !== "POST") return json({ error: "method" }, 405);
  try {
    const { ticket } = await request.json();
    if (typeof ticket !== "string" || !/^[0-9a-f-]{36}$/.test(ticket)) return json({ error: "unauthorized" }, 401);
    if (await rpc("daisy_text_test_claim", { p_id: ticket }) !== true) return json({ error: "unauthorized" }, 401);
    const key = Deno.env.get("OPENAI_API_KEY"), model = Deno.env.get("DAISY_TEXT_MODEL") || Deno.env.get("DAISY_AGENT_MODEL") || "gpt-6.1-sol";
    if (!key) return json({ error: "no_model" }, 503);
    EdgeRuntime.waitUntil((async () => {
      await Promise.all(PEOPLE.map(async (p) => rpc("daisy_text_test_save", { p_id: ticket, p_result: await talk(p, key, model) }).catch((e) => console.error("daisy-texts save", e.message))));
    })());
    return json({ status: "running", people: PEOPLE.length }, 202);
  } catch (e) { console.error("daisy-texts", e instanceof Error ? e.message : "failed"); return json({ error: "failed" }, 500); }
});
