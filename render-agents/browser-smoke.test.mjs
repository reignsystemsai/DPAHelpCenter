import assert from "node:assert/strict";
import test from "node:test";
import { allowSmokeRequest, testSession } from "./browser-smoke.mjs";

const id = "00000000-0000-4000-8000-000000000001";
const env = { DPA_PREPHUB_SMOKE_ENABLED: "1", DPA_PREPHUB_SMOKE_USER_ID: id,
  DPA_PREPHUB_SMOKE_PASSWORD: "test-secret", DPA_PREPHUB_PUBLISHABLE_KEY: "sb_publishable_fixture" };
const user = { id, email: "smoke-test+prephub@dpahelpcenter.com", role: "authenticated",
  app_metadata: { prephub_smoke: true } };
const session = { user, access_token: "test", refresh_token: "test", expires_in: 3600 };
const reply = data => ({ ok: true, json: async () => data });

test("authentication is opt-in and accepts only the marked dedicated user", async () => {
  await assert.rejects(testSession({}, async () => assert.fail("No request should be sent")), /DPA_PREPHUB_SMOKE_ENABLED/);
  await assert.rejects(testSession(env, async () => reply({ ...session, user: { ...user, app_metadata: {} } })), /marked/);
  await assert.rejects(testSession(env, async () => reply({ ...session, user: { ...user, email: "buyer@example.com" } })), /marked/);
  const verified = await testSession(env, async (url, options) => {
    assert.equal(new URL(url).hostname, "fklchtsxahepzfzgcqdp.supabase.co");
    assert.equal(JSON.parse(options.body).email, user.email);
    return reply(session);
  });
  assert.equal(verified.user.id, id);
});

test("the browser may read only the known site and synthetic lead scope", () => {
  const api = "https://fklchtsxahepzfzgcqdp.supabase.co/rest/v1/";
  const query = "prephub_leads?user_id=eq." + id + "&limit=1";
  assert.equal(allowSmokeRequest("https://www.dpahelpcenter.com/", "GET"), true);
  assert.equal(allowSmokeRequest("https://www.dpahelpcenter.com/manager/", "GET", id), false);
  assert.equal(allowSmokeRequest(api + query, "GET"), false);
  assert.equal(allowSmokeRequest(api + query, "GET", id), true);
  assert.equal(allowSmokeRequest(api + query + "&or=(first_name.not.is.null)", "GET", id), false);
  assert.equal(allowSmokeRequest(api + query, "PATCH", id), false);
  assert.equal(allowSmokeRequest(api + "lead_communications", "GET", id), false);
  assert.equal(allowSmokeRequest("https://manychat.com/", "GET", id), false);
});

test("Chromium stores a public screenshot and a sanitized proof for the authenticated fixture", {
  skip: !process.env.DPA_SMOKE_CHROMIUM_PATH,
}, async () => {
  const { chromium } = await import("playwright-core");
  const { mkdtemp, readFile, rm, stat } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { runBrowserSmoke } = await import("./browser-smoke.mjs");
  const dir = await mkdtemp(join(tmpdir(), "dpa-smoke-test-"));
  const launch = async options => {
    const browser = await chromium.launch(options);
    const newContext = browser.newContext.bind(browser);
    browser.newContext = async opts => {
      const ctx = await newContext(opts);
      const route = ctx.route.bind(ctx);
      ctx.route = (pattern, handler) => route(pattern, async req => {
        if (req.request().url() === "https://www.dpahelpcenter.com/") {
          return req.fulfill({ contentType: "text/html", body: "<title>DPA Help Center</title><h1>Public test homepage</h1>" });
        }
        if (req.request().url() === "https://www.dpahelpcenter.com/prephub/") {
          return req.fulfill({ contentType: "text/html", body: '<p id="prep-account-status"></p><p id="prep-account-name"></p><script>if (localStorage.getItem("dpa-prephub-auth-v2")) { document.querySelector("#prep-account-status").textContent = "Account connected"; document.querySelector("#prep-account-name").textContent = "PrepHub Smoke Fixture"; }</script>' });
        }
        return handler(req);
      });
      return ctx;
    };
    return browser;
  };
  try {
    const options = { launch, evidenceDir: dir, env: { ...env, DPA_SMOKE_CHROMIUM_PATH: process.env.DPA_SMOKE_CHROMIUM_PATH },
      fetcher: async () => reply(session) };
    for (const mode of ["public", "prephub"]) {
      const proof = await runBrowserSmoke(mode, options);
      assert.equal(proof.passed, true);
      assert.equal((await readFile(proof.screenshot)).subarray(1, 4).toString(), "PNG");
      assert.equal((await stat(proof.screenshot)).mode & 0o777, 0o600);
      assert.equal(proof.screenshotKind, mode === "public" ? "public viewport" : "synthetic verification card");
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
