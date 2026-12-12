import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import { createDraft, eventItems, verifyYCloud } from "../../supabase/functions/_shared/whatsapp-assistant.mjs";

const event = {
  id: "event-1", createTime: "2026-12-12T18:00:00Z", type: "whatsapp.inbound_message.received",
  whatsappInboundMessage: { wabaId: "waba-1", from: "+15555550101", to: "+15555550102", wamid: "wamid.sample",
    type: "text", text: { body: "The kids won their basketball game." } },
};
const config = { waba: "waba-1", number: "15555550102" };
const family = { person: { id: "family", name: "Brother", list_group: "Family", language: "en" },
  message: { contact_id: "family", text: event.whatsappInboundMessage.text.body },
  groupSheet: { tone: "encouraging" }, personalSheet: { style: "proud_uncle" } };

test("authenticates exact raw body and rejects stale timestamps or tampering", async () => {
  const raw = Buffer.from(JSON.stringify(event));
  const stamp = 1797098400;
  const signature = createHmac("sha256", "test-secret").update(stamp + ".").update(raw).digest("hex");
  const header = "t=" + stamp + ",s=" + signature;
  assert.equal(await verifyYCloud(raw, header, "test-secret", stamp * 1000), true);
  assert.equal(await verifyYCloud(raw, header, "test-secret", (stamp + 301) * 1000), false);
  assert.equal(await verifyYCloud(Buffer.concat([raw, Buffer.from(" ")]), header, "test-secret", stamp * 1000), false);
});
test("accepts only the configured number and WABA with no group delivery", () => {
  assert.equal(eventItems(event, config)[0].phone, "15555550101");
  assert.deepEqual(eventItems(event, { ...config, waba: "wrong" }), []);
  assert.deepEqual(eventItems({ ...event, whatsappInboundMessage: { ...event.whatsappInboundMessage, groupId: "group" } }, config), []);
  assert.deepEqual(eventItems({ ...event, type: "whatsapp.smb.history" }, config), []);
});
test("mirrors app echoes in the outbound direction", () => {
  const echo = { ...event, type: "whatsapp.smb.message.echoes", whatsappMessage: {
    ...event.whatsappInboundMessage, to: "+15555550101", from: "+15555550102",
  } };
  assert.equal(eventItems(echo, config)[0].kind, "out");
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
  const input = { person: { ...family.person, id: "partner", name: "Partner One", list_group: "Partner", language: "es" },
    message: { contact_id: "partner", text: "Buenos días. ¿Puedes pagar $900?" }, groupSheet: {},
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
