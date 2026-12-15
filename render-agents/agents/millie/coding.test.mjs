import test from "node:test";
import assert from "node:assert/strict";
import { parseRepo } from "../../cody-code.mjs";
import { runCodingInGitHub } from "../cody/github-runner.mjs";
import { millieCoding } from "./coding.mjs";

test("shared coding targets include lifestylesix and reject unrelated repositories", () => {
  assert.equal(parseRepo("CODE REPO: reignsystemsai/lifestylesix"), "reignsystemsai/lifestylesix");
  assert.equal(parseRepo("CODE REPO: other/lifestylesix"), null);
});

test("Millie dispatches the shared workflow only on a private runner", async t => {
  const job = { agentId: millieCoding.id, token: "fake", ticketId: "test",
    repo: "reignsystemsai/lifestylesix", base: "abc", task: "test" };
  const request = t.mock.method(globalThis, "fetch", async () => Response.json({ private: false }));
  await assert.rejects(runCodingInGitHub(job), /must stay private/);
  assert.equal(request.mock.callCount(), 1);
  request.mock.mockImplementation(async (_, options) => Response.json(
    options.method === "GET" ? { private: true, visibility: "private" } : {}
  ));
  await assert.rejects(runCodingInGitHub(job), /run ID/);
  const [url, options] = request.mock.calls[2].arguments;
  assert.match(url, /actions\/workflows\/cody-coding.yml\/dispatches$/);
  assert.deepEqual(JSON.parse(options.body).inputs, {
    ticket: "test", target: job.repo, base: "abc", task: "test",
  });
});

test("Millie's coding profile is frozen and has the expected identity", () => {
  assert.ok(Object.isFrozen(millieCoding));
  assert.equal(millieCoding.id, "millie");
  assert.equal(millieCoding.name, "Millie");
});
