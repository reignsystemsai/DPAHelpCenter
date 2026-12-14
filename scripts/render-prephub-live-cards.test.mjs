import assert from "node:assert/strict";
import test from "node:test";
import { isDayAfterLive, programCardHtml, programCards, refreshLiveCards, scheduleCsv, upcomingCards } from "./render-prephub-live-cards.mjs";

const now = Date.parse("2026-12-30T14:00:00Z");
const all = upcomingCards(now).map(card => card.filename);
const programNames = programCards().map(card => card.filename);

test("the day after the Eastern live event opens the monthly refresh", () => {
  assert.equal(isDayAfterLive(now), true);
  assert.equal(isDayAfterLive(Date.parse("2026-12-30T02:00:00Z")), false);
  assert.equal(isDayAfterLive(Date.parse("2027-03-31T14:00:00Z")), true);
  assert.equal(isDayAfterLive(Date.parse("2027-03-30T23:01:00Z")), false);
});

test("forecasts the next twelve pairs and calendar dates without carrying a past event forward", () => {
  const cards = upcomingCards(now);
  assert.equal(cards.length, 24);
  assert.equal(cards[0].filename, "DPA_Live_FL_2027-01-26.png");
  assert.equal(cards[0].activeFrom, "2026-12-30");
  assert.equal(cards.at(-1).filename, "DPA_Live_GA_2027-12-28.png");
  assert.equal(cards[4].activeFrom, "2027-02-24");
  assert.equal(new Date(cards[4].startsAt).toISOString(), "2027-03-30T23:00:00.000Z");
  assert.match(scheduleCsv(cards), /FL,2027-01-26,2027-01-27T00:00:00.000Z,2026-12-30,2027-01-26,DPA_Live_FL_2027-01-26.png/);
});

test("counts full future pairs and only renders missing objects below three pairs", async () => {
  const seen = [];
  let published;
  const fixture = {
    now,
    render: async card => {
      seen.push(card.filename);
      return new Uint8Array(1);
    },
    publish: async (rendered, csv) => { published = { rendered, csv }; },
    alert: async () => assert.fail("Unexpected alert"),
  };
  const enough = await refreshLiveCards({ ...fixture, inventory: async () => new Set([...programNames, ...all.slice(0, 6)]) });
  assert.deepEqual(enough, { status: "inventory_sufficient", pairs: 3 });
  assert.deepEqual(seen, []);

  const incomplete = new Set([...programNames, all[0], all[1], all[2], all[4], all[6], all[8]]);
  const generated = await refreshLiveCards({ ...fixture, inventory: async () => incomplete });
  assert.deepEqual(generated, { status: "published", uploaded: 18, pairs: 12 });
  assert.deepEqual(seen, all.filter(name => !incomplete.has(name)));
  assert.equal(published.rendered.length, 18);
  assert.equal(published.csv.trim().split("\n").length, 25);
});

test("bootstraps missing program images without replacing a sufficient live schedule", async () => {
  const rendered = [];
  const result = await refreshLiveCards({
    now,
    bootstrap: true,
    inventory: async () => new Set(all.slice(0, 6)),
    render: async card => {
      rendered.push(card.filename);
      return new Uint8Array(1);
    },
    publish: async (_uploads, schedule) => assert.equal(schedule, null),
    alert: async () => assert.fail("Unexpected alert"),
  });
  assert.deepEqual(result, { status: "published", uploaded: 2, pairs: 3 });
  assert.deepEqual(rendered, programNames);
  assert.match(programCardHtml("{{STATE}} {{AMT}} {{PROG}} {{BULLETS}}", programCards()[0]),
    /^FLORIDA \$35 Florida Hometown Heroes .*responders &amp; more<\/li>$/);
});

test("renders each failed file at most twice, sends one batched alert and publishes nothing", async () => {
  const attempts = new Map();
  const alerts = [];
  const result = await refreshLiveCards({
    now,
    inventory: async () => new Set(),
    render: async card => {
      attempts.set(card.filename, (attempts.get(card.filename) ?? 0) + 1);
      if (card.date === "2027-01-26") throw new Error("Renderer failed");
      return new Uint8Array(1);
    },
    publish: async () => assert.fail("A failed batch cannot publish"),
    alert: async event => { alerts.push(event); },
  });
  assert.deepEqual(result, { status: "render_failed", failed: all.slice(0, 2) });
  assert.deepEqual(all.slice(0, 3).map(name => attempts.get(name)), [2, 2, 1]);
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].event_key, "prephub-live-card-render:2027-01-26");
});
