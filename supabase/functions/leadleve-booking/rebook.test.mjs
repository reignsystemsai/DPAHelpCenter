import test from "node:test"; import assert from "node:assert"; import { blockingBooking as b } from "./rebook.mjs";
const now = Date.parse("2026-12-22T18:00:00Z"), at = (h, x = {}) => ({ starts_at: new Date(now + h * 3600000).toISOString(), status: "booked", charged_cents: 0, first_connected_at: null, ...x });
test("a missed call can be booked again", () => assert.equal(b([at(-24)], now), null));
test("a coming call still counts", () => assert.ok(b([at(-24), at(5)], now)));
test("a caller running late still counts", () => assert.ok(b([at(-0.5)], now)));
test("an answered call still counts", () => assert.ok(b([at(-24, { first_connected_at: "2026-12-21T18:00:00Z" })], now)));
test("a paid call is never charged twice", () => assert.ok(b([at(-24, { charged_cents: 5000 })], now)));
test("nothing booked", () => assert.equal(b([], now), null));
