import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import test from "node:test";
import { runInNewContext } from "node:vm";

const handlerSource = stripTypeScriptTypes(readFileSync(new URL("../supabase/functions/doug-business-alerts/index.ts", import.meta.url), "utf8"));
const owner = "+16892828783";
const business = "+16892681400";

function fixture({ enabled = true } = {}) {
  const values = {
    BUSINESS_ALERTS_READ_KEY: "read-fixture",
    BUSINESS_ALERTS_INGEST_KEY: "ingest-fixture",
    BUSINESS_ALERTS_SMS_ENABLED: String(enabled),
    SUPABASE_URL: "https://storage.example.invalid",
    SUPABASE_SERVICE_ROLE_KEY: "storage-fixture",
    TWILIO_ACCOUNT_SID: "AC" + "a".repeat(32),
    TWILIO_MESSAGING_SERVICE_SID: "MG" + "b".repeat(32),
    TWILIO_AUTH_TOKEN: "messaging-fixture",
  };
  const entries = new Map();
  const outgoing = [];
  let handler;
  let providerOutage = false;
  async function fetch(url, options) {
    const path = new URL(url);
    if (path.hostname === "api.twilio.com") {
      outgoing.push(options.body);
      if (providerOutage) return Response.json({}, { status: 503 });
      return Response.json({ sid: "SM" + "c".repeat(32), to: owner, from: business, status: "queued" });
    }
    if (path.pathname.endsWith("rpc/doug_approval_alert_allowed")) {
      const { p_event, p_token } = JSON.parse(options.body);
      return Response.json((p_event === decision.event_key && p_token === approvalToken)
        || (p_event === done.event_key && p_token === null));
    }
    if (path.pathname.endsWith("rpc/prephub_doug_alert_sms_enabled")) return Response.json(false);
    if (path.pathname.endsWith("rpc/prephub_audit_owner_sms_allowed")) return Response.json(true);
    if (path.pathname.endsWith("rpc/prephub_doug_daily_status")) {
      return Response.json({ day: "2026-12-12", completed: 3, blocked: 1, decisions: 2, leads: 4, partner: 0 });
    }
    assert.equal(path.pathname, "/rest/v1/doug_business_alerts");
    const key = path.searchParams.get("event_key")?.slice(3);
    if (options.method === "POST") {
      const entry = JSON.parse(options.body);
      if (entries.has(entry.event_key)) return Response.json([]);
      entries.set(entry.event_key, entry);
      return Response.json([entry]);
    }
    if (options.method === "PATCH") {
      Object.assign(entries.get(key), JSON.parse(options.body));
      return Response.json({});
    }
    return Response.json(key ? [entries.get(key)] : [...entries.values()]);
  }
  runInNewContext(handlerSource, {
    Deno: { env: { get: (name) => values[name] }, serve: (callback) => { handler = callback; } },
    Response, URLSearchParams, AbortSignal, btoa, fetch,
  });
  return {
    outgoing,
    setProviderOutage: () => { providerOutage = true; },
    post: async (body) => (await handler(new Request("https://alerts.example.invalid", {
      method: "POST", headers: { "x-business-alerts-key": values.BUSINESS_ALERTS_INGEST_KEY },
      body: JSON.stringify(body),
    }))).json(),
  };
}

const approvalId = "92626e22-c97d-4aae-90dc-19fd32fc7f26";
const approvalToken = "a".repeat(22);
const decision = { event_key: `doug-approval:${approvalId}:initial`, kind: "approval_needed", urgency: "critical",
  source: "Doug Approvals", summary: "Decision needed", next_step: "Review this approval in Lifestyle 6.",
  approval_link: "https://www.dpahelpcenter.com/a/#" + approvalToken };
const done = { ...decision, event_key: `doug-approval:${approvalId}:completion`, kind: "completed", approval_link: undefined };

test("routine events reach the feed without an owner SMS", async () => {
  const app = fixture();
  const row = await app.post({ ...decision, kind: "completed" });
  assert.equal(row.sms_status, "logged");
  assert.equal((await app.post({ ...decision, event_key: "approval:request:2", urgency: "routine" })).sms_status, "logged");
  assert.equal(app.outgoing.length, 0);
});

test("critical decisions deduplicate provider submission and daily digests stay in the inbox", async () => {
  const app = fixture();
  assert.equal((await app.post(decision)).sms_status, "sent");
  const duplicate = await app.post(decision);
  assert.equal(duplicate.sms_status, "sent");
  assert.equal(duplicate.event_key, decision.event_key);
  assert.equal((await app.post({ action: "daily_status" })).sms_status, "logged");
  assert.equal((await app.post({ action: "daily_status" })).log, "duplicate");
  assert.equal(app.outgoing.length, 1);
  assert.equal(app.outgoing[0].get("To"), owner);
  assert.equal(app.outgoing[0].get("From"), business);
  assert.equal(app.outgoing[0].get("Body"), "Decision needed\nTap to answer YES or NO:\n" + decision.approval_link);
});

test("the release flag blocks provider submissions and uncertain results are not retried", async () => {
  const off = fixture({ enabled: false });
  assert.equal((await off.post(decision)).sms_status, "blocked");
  assert.equal((await off.post({ action: "daily_status" })).sms_status, "logged");
  assert.equal(off.outgoing.length, 0);
  const on = fixture();
  on.setProviderOutage();
  assert.equal((await on.post(decision)).sms_status, "uncertain");
  assert.equal((await on.post(decision)).sms_status, "uncertain");
  assert.equal(on.outgoing.length, 1);
});

test("only the verified completion sends a final SMS, once", async () => {
  const app = fixture();
  assert.equal((await app.post({ ...done, event_key: "doug-approval:" + approvalId + ":status", kind: "blocked" })).sms_status, "logged");
  assert.equal((await app.post({ ...decision, approval_link: "https://www.dpahelpcenter.com/a/#" + "b".repeat(22) })).sms_status, "logged");
  assert.equal((await app.post(done)).sms_status, "sent");
  assert.equal((await app.post(done)).log, "duplicate");
  assert.equal(app.outgoing.length, 1);
  assert.equal(app.outgoing[0].get("Body"), "Done. Decision needed");
});
