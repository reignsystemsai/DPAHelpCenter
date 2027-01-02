import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
test("the Manager opens and closes things with one plus, loaded after every other style", async () => {
  const html = await readFile(new URL("../manager/index.html", import.meta.url), "utf8"), css = await readFile(new URL("../manager/plus.css", import.meta.url), "utf8");
  assert.ok(html.lastIndexOf('rel="stylesheet"') < html.indexOf("/manager/plus.css") + 1 && html.includes("/manager/plus.css")); assert.doesNotMatch(css, /rotate\(|⌄|›/);
});
