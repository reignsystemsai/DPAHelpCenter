import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
import { createDraft, digest, newReaderKey } from "../../supabase/functions/_shared/whatsapp-assistant.mjs";
const require = createRequire(import.meta.url);
const { activeList, address, timestamp, newActivity } = require("./chrome-reader/read-dom.js");

const family = { person: { id: "family", name: "Brother", list_group: "Family", language: "en" },
  message: { contact_id: "family", text: "The kids won their basketball game." },
  groupSheet: { tone: "encouraging" }, personalSheet: { style: "proud_uncle" } };

test("pairing credentials are random and stored as hashes", async () => {
  const first = newReaderKey();
  assert.match(first,/^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(first,newReaderKey());
  assert.match(await digest(first),/^[a-f0-9]{64}$/);
});
test("reader approves only direct addresses and parses the displayed timestamp", () => {
  assert.deepEqual(address("true_13055181000@c.us_ABC"),{chat:"13055181000@c.us",direction:"out"});
  assert.deepEqual(address("false_123456789@lid_ABC"),{chat:"123456789@lid",direction:"in"});
  assert.equal(address("true_120123456789@g.us_ABC"),null);
  assert.equal(timestamp("[7:18 PM, 12/11/2026]", "en-US"),new Date(2026,11,11,19,18).toISOString());
  assert.equal(timestamp("[19:18, 11/12/2026]", "pt-BR"),new Date(2026,11,11,19,18).toISOString());
  assert.equal(timestamp("[19:18, 31/02/2026]", "pt-BR"),null);
});
test("only one active approved List permits reading", () => {
  const doc = (...names) => ({querySelectorAll:()=>names.map((name)=>({getAttribute:()=>null,textContent:name}))});
  assert.equal(activeList(doc("Family")),"Family");
  assert.equal(activeList(doc("Notifications")),null);
  assert.equal(activeList(doc("Miscellaneous")),null);
  assert.equal(activeList(doc("Family","Business")),null);
});

test("uses this Family sheet and filters any mixed-contact input", async () => {
  assert.match((await createDraft(family)).text, /Hoopers/);
  const input = { ...family, thread: [{ contact_id: "someone-else", text: "PRIVATE" }] };
  const reply = await createDraft(input, "", async ({ thread }) => {
    assert.deepEqual(thread, []);
    return "That’s what I’m talking about. Proud of them.";
  });
  assert.match(reply.text, /Proud of them/);
  assert.equal(await createDraft({ ...family, message: { ...family.message, contact_id: "someone-else" } }), null);
});
test("keeps partner sheets apart and approves safe decision deferrals", async () => {
  const input = { person: { ...family.person, id: "partner", name: "Partner One", list_group: "Special 1", language: "es" },
    message: { contact_id: "partner", text: "Buenos días. ¿Puedes pagar $900?" }, personalSheet: {},
    others: [{ name: "Partner Two", sheet_json: { private_terms: ["Private name"] } }] };
  const result = await createDraft(input, "", async () => { throw Error("Partner should never call a model"); });
  assert.equal(result.text, "Te respondo en un rato.");
  assert.deepEqual(result.flags, ["money", "decision"]);
  assert.equal(await createDraft({ ...input, others: [] }), null);
  assert.equal(await createDraft({ ...input,
    others: [{ name: "Partner Two", sheet_json: { private_terms: ["respondo"] } }] }), null);
});
test("skips excluded groups and holds unknown contacts", async () => {
  for (const list_group of ["Notifications", "Miscellaneous", "Unknown", "Friends"]) {
    assert.equal(await createDraft({ ...family, person: { ...family.person, list_group } }), null);
  }
});

test("sidebar reads changed conversations and leaves unchanged or known group chats alone", () => {
  const now = new Date(2026, 11, 12, 15, 30).getTime();
  const start = now - 60000;
  const row = { key: "latest preview", when: "3:30 PM", badge: "", knownGroup: false };
  assert.equal(newActivity(row, undefined, start, now), true);
  assert.equal(newActivity(row, row.key, start, now), false);
  assert.equal(newActivity({ ...row, when: "Yesterday" }, undefined, start, now), false);
  assert.equal(newActivity({ ...row, when: "Yesterday" }, "old preview", start, now), true);
  assert.equal(newActivity({ ...row, when: "Yesterday", badge: "1 unread" }, undefined, start, now), true);
  assert.equal(newActivity({ ...row, knownGroup: true }, "old preview", start, now), false);
});
