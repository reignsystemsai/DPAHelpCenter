import assert from "node:assert/strict";
import { test } from "node:test";
import { createRenderWatch, isProtected } from "./render-watch.mjs";

const helix = { id: "srv-dcf0e9l6e07s73b4e9i0", name: "helix", ownerId: "tea-d8snmpdckfvc73cdvuo0",
  serviceDetails: { plan: "starter" }, suspenders: ["user"], suspended: "suspended" };
const millie = { id: "wfl-dcg10s0473hc73e64rqg", name: "millie" };

test("Reign can resume Helix only for a claimed incident with the matching plan", async () => {
  const posts = [], actions = [];
  let plan = "starter";
  const watch = createRenderWatch({ agent: "reign", apiKey: "existing-reign-key",
    queue: async input => {
      actions.push(input);
      if (input.action === "render_watch_claim") return { status: "claimed", resource_id: helix.id, incident_id: "incident", lease: "lease", plan };
      return { status: "ok" };
    },
    fetcher: async (url, options) => {
      assert.equal(options.headers.authorization, "Bearer existing-reign-key");
      if (options.method === "POST") {
        posts.push(url.pathname);
        return new Response(null, { status: 202 });
      }
      if (url.pathname === "/v1/workflows") return Response.json([{ workflow: millie }]);
      if (url.pathname === "/v1/workflowversions") return Response.json([{ workflowVersion: { workflowId: millie.id, id: "wfv-fixture", status: "ready" } }]);
      if (url.pathname === "/v1/services") return Response.json([{ service: helix }]);
      if (url.pathname.endsWith("/events")) return Response.json([
        { event: { id: "event", type: "deploy_ended" } },
        { event: { id: "updated", type: "build_started", details: { trigger: { envUpdated: true } } } },
      ]);
      return Response.json(helix);
    },
  });
  await watch();
  assert.deepEqual(posts, [`/v1/services/${helix.id}/resume`]);
  assert.ok(actions.some(x => x.outcome === "resume_requested"));
  assert.ok(actions.some(x => x.events?.[0]?.type === "deploy_ended"));
  assert.ok(actions.some(x => x.events?.[1]?.type === "environment_variables_changed"));
  assert.ok(actions.some(x => x.events?.[0]?.type === "workflow_version_ready"));
  assert.ok(actions.some(x => x.kind === "workflow" && x.resources[0].id === millie.id));
  plan = "different";
  await watch();
  assert.equal(posts.length, 1);
  assert.ok(actions.some(x => x.outcome === "blocked"));
});

test("unapproved recovery performs only GET requests and unrelated services are outside protection", async () => {
  const methods = [];
  const watch = createRenderWatch({ agent: "helix", apiKey: "existing-helix-key", queue: async () => ({ status: "idle" }),
    fetcher: async (url, options) => {
      methods.push(options.method);
      return Response.json(url.pathname === "/v1/services" ? [{ service: helix }] : []);
    },
  });
  await watch();
  assert.ok(methods.length >= 2);
  assert.ok(methods.every(method => method === "GET"));
  assert.equal(isProtected({ id: "srv-demo", name: "lifestyle6-level10" }), true);
  assert.equal(isProtected({ id: "srv-demo", name: "dpa-prephub-manager-preview" }), true);
  assert.equal(isProtected({ id: "srv-demo", name: "unrelated-project" }), false);
});
