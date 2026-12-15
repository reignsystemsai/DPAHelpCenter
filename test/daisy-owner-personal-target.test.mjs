import { test } from "node:test";
import assert from "node:assert/strict";
import { ownerPersonalContactTarget as parse } from "../supabase/functions/_shared/owner-personal-target.mjs";

test("accepts the same name in the Helix resolution and owner request", () => {
  assert.deepEqual(parse("Call Test Person at (202) 555-0123 now. Helix, call my personal contact Test Person"), {
    name: "Test Person", phone: "+12025550123",
  });
});

test("rejects an unresolved name, wrong name, ambiguous or descriptive request", () => {
  assert.equal(parse("Helix, call my personal contact Test Person"), null);
  assert.equal(parse("Call Other at +12025550123 now. Helix, call my personal contact Test Person"), null);
  assert.equal(parse("Call Test Person at +12025550123 now. Helix, call my personal contact Test Person or Other"), null);
  assert.equal(parse("Call Test Person at +12025550123 now. Helix, why did you call my personal contact Test Person?"), null);
  assert.equal(parse("Call Test Person at 555-0123 now. Helix, call my personal contact Test Person"), null);
});

const owner = { role: "owner", user_id: "test-owner" };
const requestId = "12345678-1234-1234-1234-123456789abc";
const command = "Call Test Person at +12025550123 now. Say: Te extraño, mami. Muchos besos. Text the summary to +12025550125.";
const { dispatchHelixPersonalContact: dispatch } = await import("../supabase/functions/_shared/owner-personal-target.mjs");
const db = (data) => ({ from: () => ({ select() { return this; }, eq() { return this; },
  async maybeSingle() { return { data }; } }) });

test("prepares a direct call and uses the authorized execute path with the same request ID", async () => {
  const prepared = { id: requestId };
  const result = await dispatch(db(null), owner, command, requestId, {
    prepare: async (client, member, args, request, id) => {
      assert.equal(member, owner);
      assert.equal(args.owner_request, command);
      assert.equal(args.phone, "+12025550123");
      assert.equal(args.recipient_name, "Test Person");
      assert.equal(args.content.opening, "Hi! This is Daisy, Doug's digital assistant.");
      assert.equal(args.content.script_text, "Hi! This is Daisy, Doug's digital assistant.\nTe extraño, mami. Muchos besos.");
      assert.equal(request, command);
      assert.equal(id, requestId);
      return { action: prepared };
    },
    execute: async (client, member, action, request) => {
      assert.equal(member, owner);
      assert.equal(action, prepared);
      assert.equal(request, command);
      return { ok: true, action };
    },
  });
  assert.equal(result.action, prepared);
});

test("never calls prepare or execute for replay, unauthorized member or ordinary call", async () => {
  const unused = async () => assert.fail("unexpected dispatch");
  const deps = { prepare: unused, execute: unused };
  assert.equal(await dispatch(db(null), owner, "Call Test Person at +12025550123 now. Use saved script 63.", requestId, deps), null);
  await assert.rejects(dispatch(db(null), { role: "staff" }, command, requestId, deps), /authenticated owner/);
  assert.equal((await dispatch(db({ provider_id: "already-dialed" }), owner, command, requestId, deps)).action.provider_id, "already-dialed");
});

test("asks for a missing message and never prepares or places the call", async () => {
  const unused = async () => assert.fail("unexpected dispatch");
  let texts = 0;
  for (const request of [
    "Call Test Person at +12025550123 now.",
    "Call Test Person at +12025550123 now. Say: Text the summary to +12025550125.",
    "Call Test Person at +12025550123 now. Say: and Text the summary.",
    "Call Test Person at +12025550123 now. Helix, call my personal contact Test Person",
    "Helix, call my personal contact Test Person",
  ]) {
    const result = await dispatch(db(null), owner, request, requestId, {
      prepare: unused, execute: unused, clarify: async () => { texts++; },
    });
    assert.equal(result.answer, "What's the message?");
  }
  assert.equal(texts, 5);
});

test("keeps the exact message after Helix strips the summary destination", async () => {
  const routed = "Call Test Person at +12025550123 now. Say: Are you free? and Text the summary.";
  const result = await dispatch(db(null), owner, routed, requestId, {
    prepare: async (_client, _member, args) => {
      assert.equal(args.content.script_text, "Hi! This is Daisy, Doug's digital assistant.\nAre you free?");
      return { action: { id: requestId } };
    },
    execute: async (_client, _member, action) => ({ ok: true, action }),
  });
  assert.equal(result.action.id, requestId);
});
