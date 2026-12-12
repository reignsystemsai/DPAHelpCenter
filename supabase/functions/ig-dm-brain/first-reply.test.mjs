import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { manychatTestHandler } from "./manychat-test.ts";
import { manychatAgentHandler } from "./agent-manychat.ts";

const playbook = readFileSync(new URL("./dot-playbook.md", import.meta.url), "utf8");
const token = "ab".repeat(32);
const digest = Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token))).toString("hex");

test("the production callback authenticates and serves only the two pilot contacts", async (t) => {
  const priorDeno = globalThis.Deno;
  globalThis.Deno = {
    env: { get: (key) => key === "DOT_IG_ROUTE_MODE" ? "live" : undefined },
  };
  t.after(() => {
    if (priorDeno === undefined) delete globalThis.Deno;
    else globalThis.Deno = priorDeno;
  });
  t.mock.method(globalThis, "fetch", async () => assert.fail("Disabled pilot follow-ups must not call providers."));
  const handler = manychatAgentHandler(digest, playbook);
  const send = (contact_id, secret = token) => handler(new Request("https://test.invalid/callback", {
    method: "POST",
    headers: { "x-ig-dm-secret": secret },
    body: JSON.stringify({ contact_id, event: "proactive" }),
  }));
  assert.equal((await send("391446899", "0".repeat(64))).status, 401);
  assert.equal((await send("999999999")).status, 403);
  for (const contact of ["391446899", "1410084545"]) {
    const reply = await send(contact);
    assert.equal(reply.status, 200);
    assert.deepEqual((await reply.json()).content.messages, []);
  }
});

const examples = [
  { inbound: "hi", draft: "Hi, Rico! 😊\n\nAre you looking to buy in Florida or Georgia?", startsWith: "Hi, Rico!", isQuestion: false },
  { inbound: "hello", draft: "Hey Rico! 😊 This is Doug.\n\nAre you looking to buy in Florida or Georgia?", startsWith: "Hey Rico!", isQuestion: false },
  { inbound: "how do I qualify", draft: "Great question, Rico! 😊\n\nFirst, are you looking to buy in Florida or Georgia?", startsWith: "Great question, Rico!", isQuestion: true },
  { inbound: "how much can I get", draft: "It depends on your state, Rico.\n\nAre you buying in Florida or Georgia?", startsWith: "It depends on your state", isQuestion: true },
  { inbound: "I'm interested", draft: "Glad you're interested, Rico! 😊\n\nAre you looking in Florida or Georgia?", startsWith: "Glad you're interested", isQuestion: false },
];

for (const example of examples) {
  test(`Dot generates its first reply from "${example.inbound}"`, async (t) => {
    const priorDeno = globalThis.Deno;
    const env = { SUPABASE_URL: "https://test.invalid", SUPABASE_SERVICE_ROLE_KEY: "fixture", OPENAI_API_KEY: "fixture" };
    globalThis.Deno = { env: { get: (key) => env[key] } };
    t.after(() => {
      if (priorDeno === undefined) delete globalThis.Deno;
      else globalThis.Deno = priorDeno;
    });

    let modelCalls = 0;
    let claimCalls = 0;
    let failOnce = example.inbound === "I'm interested";
    t.mock.method(globalThis, "fetch", async (url, init) => {
      if (url === "https://test.invalid/rest/v1/prephub_dot_ig_test_opener?select=contact_id&contact_id=eq.1410084545") {
        return Response.json([]);
      }
      if (url === "https://test.invalid/rest/v1/rpc/prephub_advance_dot_test_opener") {
        claimCalls++;
        assert.ok(modelCalls > 0, "A draft is generated before claiming the state question.");
        return Response.json({ action: "ask_state" });
      }
      assert.equal(url, "https://api.openai.com/v1/responses");
      modelCalls++;
      const payload = JSON.parse(init.body);
      const input = JSON.parse(payload.input);
      assert.equal(input.message_text, example.inbound);
      assert.equal(input.first_name, "Rico");
      assert.equal(input.conversation_stage, "opener");
      assert.match(payload.instructions, /write each reply to the person.s actual message/i);
      assert.match(payload.instructions, /first reply.*respond directly.*Florida or Georgia/i);
      if (failOnce) {
        failOnce = false;
        return new Response(null, { status: 503 });
      }
      return Response.json({
        status: "completed",
        output: [{
          type: "message",
          content: [{
            type: "output_text",
            text: JSON.stringify({
              reply_text: example.draft, next_stage: "opener", handoff: false,
              extracted_fields: {}, button_actions: ["assessment"],
            }),
          }],
        }],
      });
    });

    const handler = manychatTestHandler(digest, playbook);
    function send() {
      return handler(new Request("https://test.invalid/callback", {
        method: "POST",
        headers: { "x-ig-dm-secret": token },
        body: JSON.stringify({ contact_id: "1410084545", first_name: "Rico", message_text: example.inbound }),
      }));
    }

    if (failOnce) {
      assert.equal((await send()).status, 502);
      assert.equal(claimCalls, 0, "A failed model draft leaves the first reply available for retry.");
    }
    const response = await send();
    assert.equal(response.status, 200);
    const { content } = await response.json();
    assert.deepEqual(content.messages, [{ type: "text", text: example.draft }]);
    assert.deepEqual(content.actions, [{ action: "add_tag", tag_name: "Dot State Timer - 294" }]);
    assert.equal(claimCalls, 1);
    assert.ok(content.messages[0].text.startsWith(example.startsWith));
    assert.match(content.messages[0].text, /Florida or Georgia\?$/);
    if (!example.isQuestion) assert.doesNotMatch(content.messages[0].text, /great question/i);
    assert.ok(examples.filter((candidate) => candidate.draft === content.messages[0].text).length === 1);
  });
}
