import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
globalThis.Deno ??= { env: { get: () => "test-key" } };
const { makeJourneySms, makeJourneyEmail, stages, stageFor } = await import("../supabase/functions/_shared/dpa-journey.ts");
const { READY_LETTERS } = await import("../manager/dpa-readiness-templates.mjs");
const lead = "11111111-2222-3333-4444-555555555555";
const db = assessment => ({
  async rpc(name) { return { data: { dpa_book_short_issue: "ABC234", prephub_autopilot_webinar_link: "room", prephub_issue_entry_link: "entry", prephub_issue_application_ref: "ref", prephub_mint_journey_link: "abcdefghijklmnopqrstuv" }[name] ?? null }; },
  from(table) { const c = { upsert: () => c, select: () => c, eq: () => c, maybeSingle: async () => ({ data: null }), single: async () => ({ data: table === "prephub_leads" ? { assessment } : { id: "video" } }) }; return c; },
});
const steps = [...Object.keys(stages).filter(s => s !== "ready"), "check_in_2027_01"];
test("every step sends its own letter with working links", async () => {
  for (const step of steps) {
    const e = await makeJourneyEmail(db({ state: "FL" }), { step, lead_id: lead, first_name: "Maria", workshop_id: "w" }, { business: "DPA", address: "x", unsubscribeUrl: "https://a.b/u", state: "FL" }, null);
    assert.deepEqual(e.ctas.map(([l]) => l), READY_LETTERS[stageFor(step)].buttons, step); assert.match(e.html, /\/book\/\?t=/);
  }
});
test("texts come from the company, with the calendar when they need it", async () => {
  for (const step of steps.filter(s => READY_LETTERS[stageFor(s)].text)) {
    const t = await makeJourneySms(db({ state: "FL" }), { step, lead_id: lead, first_name: "Maria" });
    assert.match(t, /^Hi Maria, /); if (READY_LETTERS[stageFor(step)].text.includes("{book}")) assert.ok(t.includes("dpahelpcenter.com/book?ABC234"));
  }
  await assert.rejects(makeJourneySms(db({}), { step: "made_up", lead_id: lead }));
});
test("the database and the words agree on every step and every text", () => {
  const sql = readFileSync(new URL("../supabase/migrations/20261227060000_ready_letters.sql", import.meta.url), "utf8"), texts = /select p_step in \(([^)]+)\)/.exec(sql)[1];
  for (const [step, stage] of Object.entries(stages)) { assert.ok(sql.includes(`'${step}'`), step); if (step !== 'application_submitted') assert.equal(texts.includes(`'${step}'`), Boolean(READY_LETTERS[stage].text), step); }
});

test("the welcome text carries a short application link and no calendar", async () => {
  const t = await makeJourneySms(db({ state: "FL" }), { step: "ready", lead_id: lead, first_name: "Maria" });
  assert.match(t, /welcome to DPA Help Center!/); assert.ok(t.includes("https://dpahelpcenter.com/j/#abcdefghijklmnopqrstuv")); assert.doesNotMatch(t, /35k|\/call\?/);
});
