import assert from "node:assert/strict";
import { test } from "node:test";
import { createStallWatchHandler } from "../supabase/functions/stall-watch/handler.mjs";

const key = "k".repeat(43);
const now = Date.parse("2026-12-14T20:00:00Z");
const input = {
  event: "stall_open", site: "ChatGPT", type: "draft", label: "draft",
  title: "Stall Watch test", detail: "Draft is unsent.",
  url: "https://chatgpt.com/c/test-session", at: new Date(now).toISOString(),
  escalate: false, minutes: 1,
};

function request(body = input, auth = key, extraHeaders = {}) {
  return new Request("https://edge.example/functions/v1/stall-watch", {
    method: "POST",
    headers: { authorization: "Bearer " + auth, "content-type": "application/json", ...extraHeaders },
    body: JSON.stringify(body),
  });
}

function setup({ sms = "claimed", timedOut = false, digestAuth = false, providerStatus = 200 } = {}) {
  const calls = [];
  const getEnv = (name) => (name === "STALL_WATCH_KEY" && !digestAuth ? key : name === "HELUX_API_KEY" ? "owner-key" : "");
  const rpc = async (name, body) => {
    calls.push({ name, body });
    if (name === "stall_watch_key_allowed") return /^[a-f0-9]{64}$/.test(body.p_digest);
    if (name === "stall_watch_sms_finish") return true;
    if (body.p_event.event === "stall_cleared") return { status: "cleared", id: "record" };
    return { status: "open", id: "record", sms: body.p_event.escalate ? sms : "not_requested" };
  };
  const fetcher = async (url, options) => {
    calls.push({ name: "sms", url, options });
    if (timedOut) throw new Error("timeout");
    return Response.json({ ok: true, sid: "SM-test" }, { status: providerStatus });
  };
  return { handler: createStallWatchHandler({ rpc, getEnv, fetcher, now: () => now }), calls };
}

test("rejects incorrect bearer credentials before applying an event", async () => {
  const { handler, calls } = setup();
  const response = await handler(request(input, "n".repeat(43)));
  assert.equal(response.status, 401);
  assert.deepEqual(calls, []);
});

test("allows the isolated SHA-256 verifier when no Edge secret is configured", async () => {
  const { handler, calls } = setup({ digestAuth: true });
  const response = await handler(request());
  assert.equal(response.status, 200);
  assert.equal(calls[0].name, "stall_watch_key_allowed");
  assert.notEqual(calls[0].body.p_digest, key);
  assert.equal(calls[1].name, "stall_watch_apply");
});

test("ordinary open and clear do not invoke SMS", async () => {
  const { handler, calls } = setup();
  assert.equal((await (await handler(request())).json()).sms, "not_requested");
  const clear = { ...input, event: "stall_cleared" };
  assert.equal((await (await handler(request(clear))).json()).status, "cleared");
  assert.deepEqual(calls.map(({ name }) => name), ["stall_watch_apply", "stall_watch_apply"]);
});

test("enforces time threshold and supported site URL before writing", async () => {
  const { handler, calls } = setup();
  assert.equal((await handler(request({ ...input, escalate: true, minutes: 9 }))).status, 400);
  assert.equal((await handler(request({ ...input, url: "https://chatgpt.com.example.org/c/a" }))).status, 400);
  assert.equal((await handler(request({ ...input, at: now + 600000 }))).status, 400);
  assert.deepEqual(calls, []);
});

test("an escalation claim sends one exact owner text and saves the provider SID", async () => {
  const { handler, calls } = setup();
  const response = await handler(request({ ...input, escalate: true, minutes: 10 }));
  assert.equal((await response.json()).sms, "sent");
  assert.deepEqual(calls.map(({ name }) => name), ["stall_watch_apply", "sms", "stall_watch_sms_finish"]);
  assert.equal(calls[1].url, "https://helux-ai-workforce.onrender.com/api/v1/manager/owner-sms");
  assert.equal(calls[1].options.headers["x-helux-key"], "owner-key");
  assert.deepEqual(JSON.parse(calls[1].options.body), {
    to: "+16892828783", body: "Stall: ChatGPT draft for 10+ min: Stall Watch test",
  });
  assert.deepEqual(calls[2].body, { p_id: "record", p_outcome: "sent", p_sid: "SM-test" });
});

test("duplicate or daily-capped escalations do not call the provider", async () => {
  for (const sms of ["already_claimed", "daily_cap", "unavailable"]) {
    const { handler, calls } = setup({ sms });
    const response = await handler(request({ ...input, escalate: true, minutes: 12 }));
    assert.equal((await response.json()).sms, sms);
    assert.deepEqual(calls.map(({ name }) => name), ["stall_watch_apply"]);
  }
});

test("provider timeout is uncertain and is never retried", async () => {
  const { handler, calls } = setup({ timedOut: true });
  const response = await handler(request({ ...input, escalate: true, minutes: 12 }));
  assert.equal(response.status, 502);
  assert.equal((await response.json()).sms, "uncertain");
  assert.deepEqual(calls.map(({ name }) => name), ["stall_watch_apply", "sms", "stall_watch_sms_finish"]);
  assert.deepEqual(calls[2].body, { p_id: "record", p_outcome: "uncertain", p_sid: null });
});

test("a definitive provider rejection is recorded without retry", async () => {
  const { handler, calls } = setup({ providerStatus: 401 });
  const response = await handler(request({ ...input, escalate: true, minutes: 12 }));
  assert.equal(response.status, 502);
  assert.equal((await response.json()).sms, "failed");
  assert.deepEqual(calls.map(({ name }) => name), ["stall_watch_apply", "sms", "stall_watch_sms_finish"]);
});

test("only allowed browser sources receive a successful preflight", async () => {
  const { handler } = setup();
  const make = (origin) => new Request("https://edge.example/functions/v1/stall-watch", {
    method: "OPTIONS", headers: { origin },
  });
  const allowed = await handler(make("chrome-extension://" + "a".repeat(32)));
  assert.equal(allowed.status, 204);
  assert.equal(allowed.headers.get("access-control-allow-origin"), "chrome-extension://" + "a".repeat(32));
  assert.equal((await handler(make("https://unrelated.example"))).status, 403);
});
