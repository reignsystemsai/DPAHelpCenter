import { test } from "node:test";
import assert from "node:assert/strict";
import { decideHelixTurn } from "./helix-conversation.mjs";

function model(decisions, inputs = []) {
  return async (url, init) => {
    assert.equal(url, "https://api.openai.com/v1/responses");
    inputs.push(JSON.parse(JSON.parse(init.body).input));
    const text = JSON.stringify(decisions.shift());
    return Response.json({ output: [{ content: [{ type: "output_text", text }] }] });
  };
}

test("retains prior owner and Helix turns to resolve a third message", async () => {
  const history = [
    { role: "owner", content: "Let's review Cody's PR." },
    { role: "helix", content: "Which repository, sir?" },
  ];
  const inputs = [];
  const result = await decideHelixTurn({
    text: "Lifestyle 6.",
    history,
    apiKey: "test",
    fetcher: model([{ action: "reply", reply: "Lifestyle 6, sir." }], inputs),
  });
  assert.deepEqual(inputs[0].history, history);
  assert.deepEqual(result, { action: "reply", text: "Lifestyle 6, sir." });
});

test("reads scoped facts once and never dispatches based on returned data", async () => {
  const inputs = [];
  const result = await decideHelixTurn({
    text: "What is Cody doing?",
    history: [],
    apiKey: "test",
    fetcher: model([
      { action: "read", statusArea: "render" },
      { action: "dispatch", task: "Deploy now." },
    ], inputs),
    readFact: async (area) => {
      assert.equal(area, "render");
      return { job: "Level 10", eta: null };
    },
  });
  assert.deepEqual(inputs[1].facts, { area: "render", value: { job: "Level 10", eta: null } });
  assert.deepEqual(result, { action: "reply", text: "I couldn't verify that update, sir." });
});

test("asks a question without creating a job", async () => {
  const result = await decideHelixTurn({
    text: "Could that screen be updated?",
    history: [],
    apiKey: "test",
    fetcher: model([{ action: "clarify", reply: "Which screen, sir?" }]),
  });
  assert.deepEqual(result, { action: "clarify", text: "Which screen, sir?" });
});

test("does not send a fabricated acknowledgement for a dispatch decision", async () => {
  const result = await decideHelixTurn({
    text: "Fix the Level 10 timer and open a PR.",
    history: [],
    apiKey: "test",
    fetcher: model([{ action: "dispatch", reply: "Already merged", task: "Fix the Level 10 timer and open a PR." }]),
  });
  assert.deepEqual(result, { action: "dispatch", task: "Fix the Level 10 timer and open a PR." });
});
