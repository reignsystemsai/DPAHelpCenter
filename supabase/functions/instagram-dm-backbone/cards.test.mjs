import assert from "node:assert/strict";
import test from "node:test";
import { cardsForState } from "./cards.mjs";

const base = "https://example.supabase.co/storage/v1/object/public/prephub-live-brand/instagram-dm";
const image = () => new Response(null, { headers: { "Content-Type": "image/png" } });

test("selects each state’s program card and all twelve scheduled live card dates", async () => {
  const dates = [
    "2026-12-29", "2027-01-26", "2027-02-23", "2027-03-30",
    "2027-04-27", "2027-05-25", "2027-06-29", "2027-07-27",
    "2027-08-31", "2027-09-28", "2027-10-26", "2027-11-30",
  ];
  for (const date of dates) {
    for (const [state, program] of [["FL", "Florida"], ["GA", "Georgia"]]) {
      const result = await cardsForState(state, {
        now: Date.parse(date + "T20:00:00Z"),
        storageBaseUrl: base,
        fetchAsset: async (_url, init) => {
          assert.equal(init.method, "HEAD");
          return image();
        },
      });
      assert.deepEqual(result, {
        program_image_url: `${base}/DPA_Card_${program}.png`,
        live_image_url: `${base}/DPA_Live_${state}_${date}.png`,
        live_card_date: date,
      });
    }
  }
});

test("advances when the current event begins in Eastern standard and daylight time", async () => {
  const options = { storageBaseUrl: base, fetchAsset: image };
  const beforeMarch = await cardsForState("FL", { ...options, now: Date.parse("2027-03-30T22:59:59Z") });
  const atMarch = await cardsForState("FL", { ...options, now: Date.parse("2027-03-30T23:00:00Z") });
  const atNovember = await cardsForState("GA", { ...options, now: Date.parse("2027-12-01T00:00:00Z") });
  assert.equal(beforeMarch.live_card_date, "2027-03-30");
  assert.equal(atMarch.live_card_date, "2027-04-27");
  assert.equal(atNovember.live_card_date, "2027-12-28");
});

test("omits missing, non-PNG, unknown-state and unconfigured images", async () => {
  const now = Date.parse("2026-12-20T00:00:00Z");
  const options = {
    now,
    storageBaseUrl: base,
    fetchAsset: (url) => url.endsWith("Florida.png")
      ? new Response(null, { headers: { "Content-Type": "text/html" } })
      : new Response(null, { status: 404 }),
  };
  const noImages = { program_image_url: null, live_image_url: null, live_card_date: "2026-12-29" };
  assert.deepEqual(await cardsForState("FL", options), noImages);
  assert.deepEqual(await cardsForState("inherited", options), noImages);
  assert.deepEqual(await cardsForState("GA", { now }), noImages);
  assert.deepEqual(await cardsForState("GA", { ...options, storageBaseUrl: "https://example.com/image" }), noImages);
});
