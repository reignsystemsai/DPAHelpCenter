import test from "node:test"; import assert from "node:assert/strict"; import { readFileSync } from "node:fs";
const s = readFileSync(new URL("../manager/road.mjs", import.meta.url), "utf8");
test("a finished 1003 stays in the UWM section after it is downloaded", () => {
  const w = s.slice(s.indexOf("const waiting ="), s.indexOf("return { set: v"));
  assert.ok(!/ready\.filter\(d => !d\.got/.test(w)); assert.match(w, /step >= 3 && r\[1\]\.step <= 5/); assert.match(w, /'1003s'/); assert.match(w, /already downloaded/);
});
