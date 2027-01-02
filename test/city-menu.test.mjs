import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { tally } from "../manager/city-menu.mjs";
test("only cities people came from, biggest first, with who responded", () => {
  const p = (city, r) => ({ city, r }), t = tally([p("Miami"), p("Ocala", 1), p("miami", 1), p("St. Cloud"), p("Saint Cloud"), p("Saint Cloud", 1), p("")], x => x.r);
  assert.deepEqual(t.map(q => [q.n, q.came, q.did]), [["St. Cloud", 3, 1], ["Miami", 2, 1], ["Ocala", 1, 1], ["No city yet", 1, 0]]);
});
test("no page lists empty cities or a states menu", async () => { for (const f of ["motherboard", "program-tracks"]) assert.doesNotMatch(await readFile(new URL(`../manager/${f}.mjs`, import.meta.url), "utf8"), /All other Florida cities|'All states'\]/); });
