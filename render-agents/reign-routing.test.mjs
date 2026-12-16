import assert from "node:assert/strict";
import { test } from "node:test";
import { namedCodingAgent, prepareRoute, privateRepoOrder, queueAgent, visibleAgent } from "./reign-routing.mjs";
import { runReignResearch } from "./reign-research.mjs";

test("Reign keeps the existing queue identity and coding defaults to Millie", () => {
  assert.equal(visibleAgent("cody"), "reign");
  assert.equal(queueAgent("reign"), "cody");
  const task = "REPO: reignsystemsai/DPAHelpCenter Update Helix";
  assert.deepEqual(prepareRoute({ agent_id: "reign", task, kind: "code" }), {
    agent_id: "millie", task: "CODE: " + task, kind: "code",
  });
  assert.equal(prepareRoute({ agent_id: "reign", task, kind: "quick_code" }).task, "CODE: QUICK " + task);
  assert.equal(prepareRoute({ agent_id: "millie", task, kind: "quick_code" }).agent_id, "millie");
  assert.equal(prepareRoute({ agent_id: "quill", task: "Read the homepage", kind: "research" }).agent_id, "reign");
});

test("Reign sends only the research goal to the private browser and returns findings", async () => {
  const env = { REIGN_BROWSER_URL: "http://browser:10000", BROWSER_KEY_CODY: "existing-key" };
  const result = await runReignResearch("RESEARCH: Read the DPA homepage", env, async (url, options) => {
    assert.equal(url.href, "http://browser:10000/v1/jobs");
    assert.equal(options.headers["x-browser-agent"], "reign");
    assert.equal(options.headers.authorization, "Bearer existing-key");
    assert.equal(options.redirect, "error");
    assert.deepEqual(JSON.parse(options.body), { goal: "Read the DPA homepage" });
    return Response.json({ status: "complete", result: "The homepage explains help with down payment and closing costs.", sources: ["https://dpahelpcenter.com/"] });
  });
  assert.equal(result.status, "completed");
  assert.match(result.artifact, /https:\/\/dpahelpcenter.com\//);
});

test("Reign records an owner-review pause without executing the action", async () => {
  const env = { REIGN_BROWSER_URL: "http://browser:10000", BROWSER_KEY_REIGN: "reign-key" };
  const result = await runReignResearch("RESEARCH: Review this page", env,
    async () => Response.json({ status: "owner_review", result: "The site asks for a sign-in." }));
  assert.equal(result.status, "blocked");
  assert.match(result.summary, /asks for a sign-in/);
  assert.equal(result.artifact, "");
});

test("Helix honors explicitly named coding agents", () => {
  const work = { agent_id: "millie", task: "REPO: reignsystemsai/DPAHelpCenter Update Helix", kind: "code" };
  const order = "Helix, Cody CODE job, REPO: reignsystemsai/DPAHelpCenter. Update Helix.";
  assert.equal(prepareRoute(work, namedCodingAgent(order)).agent_id, "reign");
  assert.equal(prepareRoute(work, namedCodingAgent("Millie: fix the tests")).agent_id, "millie");
  assert.equal(namedCodingAgent("Fix the tests for Millie's module"), null);
  assert.equal(namedCodingAgent("Cody: fix A;\nMillie: fix B"), null);
  assert.equal(privateRepoOrder("Helix, Cody CODE job: Create the private repo reignsystemsai/privy with a README."), "privy");
  assert.equal(privateRepoOrder("Helix, Millie CODE job: Create the private repo reignsystemsai/privy with a README."), null);
  assert.equal(privateRepoOrder("Reign, create the private repo other-org/privy with a README"), null);
  assert.equal(privateRepoOrder("Reign, create the public repo reignsystemsai/privy with a README"), null);
  assert.equal(prepareRoute({ ...work, task: "CODE: PROVISION PRIVATE REPO: privy" }, "reign"), null);
});
